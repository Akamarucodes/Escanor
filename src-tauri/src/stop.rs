//! The Stop button (P93): a flag that one chat run shares with everything it waits on, the waits that give up when
//! it is set, and the list of runs that are going so that Stop can reach them.

use std::collections::HashMap;
use std::future::Future;
use std::pin::{Pin, pin};
use std::process::{Child, Command, ExitStatus};
use std::sync::{Arc, Mutex, MutexGuard};
use std::task::{Context, Poll, Waker};
use std::time::{Duration, Instant};

/// What a model call or a tool that was ended by the Stop button reports.
pub const STOPPED: &str = "stopped by you";

/// How often a blocking wait looks at the flag.
pub const POLL: Duration = Duration::from_millis(50);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Default)]
struct FlagState {
    stopped: bool,
    wakers: Vec<Waker>,
}

/// Set once by Stop and never cleared. Every clone sees the same flag.
#[derive(Clone, Default)]
pub struct StopFlag {
    state: Arc<Mutex<FlagState>>,
}

impl StopFlag {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn stop(&self) {
        let wakers = {
            let mut state = lock(&self.state);
            state.stopped = true;
            std::mem::take(&mut state.wakers)
        };
        for waker in wakers {
            waker.wake();
        }
    }

    pub fn is_stopped(&self) -> bool {
        lock(&self.state).stopped
    }

    /// Ready once the flag is set; wakes the task that waits for it.
    fn poll_stopped(&self, cx: &mut Context<'_>) -> Poll<()> {
        let mut state = lock(&self.state);
        if state.stopped {
            return Poll::Ready(());
        }
        if !state.wakers.iter().any(|w| w.will_wake(cx.waker())) {
            state.wakers.push(cx.waker().clone());
        }
        Poll::Pending
    }
}

/// Runs `work` until it finishes (Some) or Stop is pressed (None). A stopped `work` is dropped, which closes whatever
/// it holds open, such as the connection a model answer is arriving on.
pub async fn until_stopped<F: Future>(stop: &StopFlag, work: F) -> Option<F::Output> {
    let mut work: Pin<&mut F> = pin!(work);
    std::future::poll_fn(|cx| {
        if stop.poll_stopped(cx).is_ready() {
            return Poll::Ready(None);
        }
        work.as_mut().poll(cx).map(Some)
    })
    .await
}

/// How a watched process ended.
#[derive(Debug)]
pub enum Ended {
    Exited(ExitStatus),
    TimedOut,
    Stopped,
}

/// Waits for `child`, which leads its own process group, until it exits, `timeout` passes (None: there is no limit, only Stop ends it) or
/// Stop is pressed. In the last two cases the whole group is killed, so a process the child started goes with it. `tick` runs on every look.
pub fn watch_child(child: &mut Child, timeout: Option<Duration>, stop: &StopFlag, tick: &mut dyn FnMut()) -> Result<Ended, String> {
    let timeout = timeout.unwrap_or(Duration::ZERO); // red stub: no limit is not handled yet
    let started = Instant::now();
    let ended = loop {
        tick();
        match child.try_wait() {
            Ok(Some(status)) => return Ok(Ended::Exited(status)),
            Ok(None) => {}
            Err(e) => {
                kill_group(child);
                return Err(e.to_string());
            }
        }
        if stop.is_stopped() {
            break Ended::Stopped;
        }
        if started.elapsed() > timeout {
            break Ended::TimedOut;
        }
        std::thread::sleep(POLL);
    };
    kill_group(child);
    Ok(ended)
}

/// Kills the process group `child` leads, then `child` itself, and collects it.
fn kill_group(child: &mut Child) {
    let _ = Command::new("kill").args(["-KILL", "--", &format!("-{}", child.id())]).status();
    let _ = child.kill();
    let _ = child.wait();
}

/// The chat runs that are going.
#[derive(Default)]
pub struct Runs {
    state: Mutex<(u64, HashMap<u64, StopFlag>)>,
}

/// One run's place in `Runs`: it is there from `begin` until this is dropped.
pub struct RunGuard {
    runs: Arc<Runs>,
    id: u64,
    flag: StopFlag,
}

impl RunGuard {
    pub fn flag(&self) -> StopFlag {
        self.flag.clone()
    }
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        lock(&self.runs.state).1.remove(&self.id);
    }
}

impl Runs {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers a new run with its own flag, so an earlier Stop never reaches it.
    pub fn begin(self: &Arc<Self>) -> RunGuard {
        let flag = StopFlag::new();
        let mut state = lock(&self.state);
        state.0 += 1;
        let id = state.0;
        state.1.insert(id, flag.clone());
        RunGuard { runs: self.clone(), id, flag }
    }

    /// Stops every run that is going. False when there was none.
    pub fn stop_all(&self) -> bool {
        let flags: Vec<StopFlag> = lock(&self.state).1.values().cloned().collect();
        for flag in &flags {
            flag.stop();
        }
        !flags.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::process::CommandExt;
    use std::process::Stdio;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc;

    const LONG: Duration = Duration::from_secs(30);

    /// Ready after `after`, woken by a thread of its own. Sets `dropped` when it is dropped.
    struct Nap {
        done: Arc<AtomicBool>,
        dropped: Arc<AtomicBool>,
        after: Duration,
        started: bool,
    }

    impl Nap {
        fn new(after: Duration) -> (Nap, Arc<AtomicBool>) {
            let dropped = Arc::new(AtomicBool::new(false));
            (Nap { done: Arc::default(), dropped: dropped.clone(), after, started: false }, dropped)
        }
    }

    impl Future for Nap {
        type Output = &'static str;
        fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<&'static str> {
            if self.done.load(Ordering::SeqCst) {
                return Poll::Ready("slept");
            }
            if !self.started {
                self.started = true;
                let (done, after, waker) = (self.done.clone(), self.after, cx.waker().clone());
                std::thread::spawn(move || {
                    std::thread::sleep(after);
                    done.store(true, Ordering::SeqCst);
                    waker.wake();
                });
            }
            Poll::Pending
        }
    }

    impl Drop for Nap {
        fn drop(&mut self) {
            self.dropped.store(true, Ordering::SeqCst);
        }
    }

    fn stop_later(flag: &StopFlag, after: Duration) {
        let flag = flag.clone();
        std::thread::spawn(move || {
            std::thread::sleep(after);
            flag.stop();
        });
    }

    #[test]
    fn a_flag_starts_clear_and_every_clone_sees_the_stop() {
        let flag = StopFlag::new();
        let other = flag.clone();
        assert!(!flag.is_stopped() && !other.is_stopped());
        other.stop();
        assert!(flag.is_stopped() && other.is_stopped());
    }

    #[test]
    fn work_that_finishes_is_returned() {
        let (nap, _) = Nap::new(Duration::from_millis(20));
        let out = tauri::async_runtime::block_on(until_stopped(&StopFlag::new(), nap));
        assert_eq!(out, Some("slept"));
    }

    #[test]
    fn stop_ends_the_wait_and_drops_the_work() {
        let flag = StopFlag::new();
        let (nap, dropped) = Nap::new(Duration::from_secs(5));
        stop_later(&flag, Duration::from_millis(100));
        let started = Instant::now();
        let out = tauri::async_runtime::block_on(until_stopped(&flag, nap));
        assert_eq!(out, None);
        assert!(started.elapsed() < Duration::from_secs(3), "took {:?}", started.elapsed());
        assert!(dropped.load(Ordering::SeqCst), "the stopped work must be dropped");
    }

    #[test]
    fn work_never_starts_after_a_stop() {
        let flag = StopFlag::new();
        flag.stop();
        let ran = Arc::new(AtomicBool::new(false));
        let seen = ran.clone();
        let out = tauri::async_runtime::block_on(until_stopped(&flag, async move { seen.store(true, Ordering::SeqCst) }));
        assert!(out.is_none());
        assert!(!ran.load(Ordering::SeqCst));
    }

    fn sleeper(script: &str) -> Child {
        Command::new("/bin/sh")
            .args(["-c", script])
            .process_group(0)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("sh must start")
    }

    #[test]
    fn a_process_that_ends_by_itself_reports_its_status() {
        let mut child = sleeper("exit 3");
        let ended = watch_child(&mut child, Some(LONG), &StopFlag::new(), &mut || {}).unwrap();
        let Ended::Exited(status) = ended else { panic!("{ended:?}") };
        assert_eq!(status.code(), Some(3));
    }

    #[test]
    fn a_process_that_takes_too_long_is_killed() {
        let mut child = sleeper("sleep 5");
        let started = Instant::now();
        let ended = watch_child(&mut child, Some(Duration::from_millis(200)), &StopFlag::new(), &mut || {}).unwrap();
        assert!(matches!(ended, Ended::TimedOut), "{ended:?}");
        assert!(started.elapsed() < Duration::from_secs(3), "took {:?}", started.elapsed());
    }

    #[test]
    fn a_run_with_no_limit_is_never_timed_out() {
        // One second is far longer than the 200 ms that ends a run with a limit in the test above.
        let mut child = sleeper("sleep 1");
        let started = Instant::now();
        let ended = watch_child(&mut child, None, &StopFlag::new(), &mut || {}).unwrap();
        let Ended::Exited(status) = ended else { panic!("{ended:?}") };
        assert!(status.success());
        assert!(started.elapsed() >= Duration::from_millis(900), "ended after {:?}", started.elapsed());
    }

    #[test]
    fn a_run_with_no_limit_can_still_be_stopped() {
        let mut child = sleeper("sleep 30 & wait");
        let flag = StopFlag::new();
        stop_later(&flag, Duration::from_millis(300));
        let started = Instant::now();
        let ended = watch_child(&mut child, None, &flag, &mut || {}).unwrap();
        assert!(matches!(ended, Ended::Stopped), "{ended:?}");
        assert!(started.elapsed() < Duration::from_secs(5), "took {:?}", started.elapsed());
    }

    #[test]
    fn stop_kills_the_process_and_what_it_started() {
        use std::io::Read;
        // The inner sleep keeps the output pipe open; reading it to the end only returns once that sleep is gone too.
        let mut child = sleeper("sleep 5 & wait");
        let mut out = child.stdout.take().unwrap();
        let flag = StopFlag::new();
        stop_later(&flag, Duration::from_millis(200));
        let started = Instant::now();
        let ended = watch_child(&mut child, Some(LONG), &flag, &mut || {}).unwrap();
        assert!(matches!(ended, Ended::Stopped), "{ended:?}");
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut rest = Vec::new();
            let _ = out.read_to_end(&mut rest);
            let _ = tx.send(());
        });
        rx.recv_timeout(Duration::from_secs(2)).expect("the process the child started is still running");
        assert!(started.elapsed() < Duration::from_secs(3), "took {:?}", started.elapsed());
    }

    #[test]
    fn the_tick_runs_while_waiting() {
        let mut child = sleeper("sleep 0.3");
        let mut ticks = 0;
        watch_child(&mut child, Some(LONG), &StopFlag::new(), &mut || ticks += 1).unwrap();
        assert!(ticks > 2, "{ticks}");
    }

    #[test]
    fn stop_all_reaches_the_run_that_is_going() {
        let runs = Arc::new(Runs::new());
        let run = runs.begin();
        assert!(!run.flag().is_stopped());
        assert!(runs.stop_all());
        assert!(run.flag().is_stopped());
    }

    #[test]
    fn stop_all_says_when_nothing_was_running() {
        let runs = Arc::new(Runs::new());
        assert!(!runs.stop_all());
        drop(runs.begin());
        assert!(!runs.stop_all(), "a run that has ended is gone");
    }

    #[test]
    fn a_new_run_is_not_touched_by_an_earlier_stop() {
        let runs = Arc::new(Runs::new());
        let first = runs.begin();
        assert!(runs.stop_all());
        let second = runs.begin();
        assert!(!second.flag().is_stopped());
        drop(first);
        assert!(runs.stop_all(), "dropping the first run must not remove the second");
        assert!(second.flag().is_stopped());
    }
}
