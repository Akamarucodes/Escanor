use std::collections::HashMap;
use std::sync::{mpsc, Mutex};

/// Pending yes/no answers for tool calls that need the user's approval, keyed by tool call id.
#[derive(Default)]
pub struct Approvals {
    pending: Mutex<HashMap<String, mpsc::Sender<bool>>>,
}

impl Approvals {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers a pending approval under `id` and returns the receiver the caller waits on.
    pub fn request(&self, id: &str) -> mpsc::Receiver<bool> {
        let (tx, rx) = mpsc::channel();
        self.pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id.to_string(), tx);
        rx
    }

    /// Delivers the user's answer. Returns false if nobody is waiting under `id` (unknown, already answered, or gone).
    pub fn resolve(&self, id: &str, allow: bool) -> bool {
        let sender = self.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
        match sender {
            Some(tx) => tx.send(allow).is_ok(),
            None => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    const WAIT: Duration = Duration::from_millis(500);

    #[test]
    fn delivers_an_allow_answer_to_the_waiting_request() {
        let a = Approvals::new();
        let rx = a.request("call_1");
        assert!(a.resolve("call_1", true));
        assert_eq!(rx.recv_timeout(WAIT), Ok(true));
    }

    #[test]
    fn delivers_a_deny_answer_to_the_waiting_request() {
        let a = Approvals::new();
        let rx = a.request("call_1");
        assert!(a.resolve("call_1", false));
        assert_eq!(rx.recv_timeout(WAIT), Ok(false));
    }

    #[test]
    fn ignores_unknown_and_already_answered_ids() {
        let a = Approvals::new();
        let _rx = a.request("c");
        assert!(a.resolve("c", true));
        assert!(!a.resolve("c", true));
        assert!(!a.resolve("other", true));
    }

    #[test]
    fn keeps_two_pending_requests_independent() {
        let a = Approvals::new();
        let rx_x = a.request("x");
        let rx_y = a.request("y");
        assert!(a.resolve("y", false));
        assert!(a.resolve("x", true));
        assert_eq!(rx_x.recv_timeout(WAIT), Ok(true));
        assert_eq!(rx_y.recv_timeout(WAIT), Ok(false));
    }

    #[test]
    fn reports_false_when_the_waiter_is_gone() {
        let a = Approvals::new();
        let rx_gone = a.request("gone");
        drop(rx_gone);
        let _rx_ok = a.request("ok");
        assert!(a.resolve("ok", true));
        assert!(!a.resolve("gone", true));
    }
}
