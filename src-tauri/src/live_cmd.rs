// Live voice, transport part (P123 batch b): the WebSocket to Google's Live API and the commands the page will call.
// live.rs (batch a) builds and reads the messages; this file opens the connection, sends setup, waits for setupComplete,
// then pumps audio out and events in until the conversation ends. The key stays here in Rust: it is read from the key
// file, put into the address, and removed from every text that leaves this file (errors, close reasons).
// The pump and the opening are generic over the stream, so the tests run them against a local WebSocket server.
// Tests are written before the code (red first).

use crate::chat::{GEMINI_ACCOUNT, KEYCHAIN_SERVICE};
use crate::keystore;
use crate::live::{self, LiveEvent};
use futures_util::future::{select, Either};
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use std::collections::VecDeque;
use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

/// How long the connection itself may take to open.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// How long Google may take to answer the setup message with setupComplete.
pub const SETUP_TIMEOUT: Duration = Duration::from_secs(15);

/// How long one outgoing message may take to leave before the connection counts as lost (a stalled socket must not hang Stop).
pub const SEND_TIMEOUT: Duration = Duration::from_secs(10);

/// How many outgoing pieces may wait for the socket (about 25 s of microphone at 100 ms a piece).
pub const QUEUE_LEN: usize = 256;

const NOT_RUNNING: &str = "Live voice is not running.";
const NO_ANSWER: &str = "Google did not answer the live setup in time. Check the internet connection and try again.";
const LOST: &str = "The live connection was lost.";

/// What the page receives for each thing that happens in the conversation.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LiveView {
    /// The session is open; `output_rate` is the sample rate of the audio that will arrive.
    Ready { model: String, output_rate: u32 },
    /// A piece of Escanor's voice: base64 of 16-bit mono PCM.
    Audio { data: String },
    /// What the user said, as text.
    InputText { text: String },
    /// What Escanor said, as text.
    OutputText { text: String },
    /// The user spoke over Escanor: drop everything not yet played.
    Interrupted,
    TurnComplete,
    /// Google will close this session soon.
    GoAway,
    /// Something went wrong but the conversation goes on.
    Error { message: String },
    /// The conversation is over; `message` says why in a sentence.
    Closed { message: String },
}

impl LiveView {
    /// The event as the page gets it: `{"kind":"audio","data":"..."}`, `{"kind":"interrupted"}` and so on.
    #[allow(dead_code)] // the Channel serialises the view itself; this is what the tests read
    pub fn to_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".to_string())
    }

    /// The page-facing form of a service event; setupComplete is handled by `open`, so it has none.
    pub fn from_event(event: LiveEvent) -> Option<LiveView> {
        Some(match event {
            LiveEvent::SetupComplete => return None,
            LiveEvent::Audio(data) => LiveView::Audio { data },
            LiveEvent::InputText(text) => LiveView::InputText { text },
            LiveEvent::OutputText(text) => LiveView::OutputText { text },
            LiveEvent::Interrupted => LiveView::Interrupted,
            LiveEvent::TurnComplete => LiveView::TurnComplete,
            LiveEvent::GoAway => LiveView::GoAway,
            LiveEvent::Error(message) => LiveView::Error { message },
        })
    }
}

/// What the page asks the pump to do.
#[derive(Debug, Clone, PartialEq)]
pub enum Outgoing {
    /// One finished JSON message for the service (audio piece or end of audio).
    Text(String),
    /// End the conversation.
    Stop,
}

/// The one running conversation, if there is one.
pub struct LiveSessions {
    inner: Mutex<Option<Active>>,
    next: AtomicU64,
}

struct Active {
    id: u64,
    tx: mpsc::Sender<Outgoing>,
}

impl LiveSessions {
    pub fn new() -> LiveSessions {
        LiveSessions { inner: Mutex::new(None), next: AtomicU64::new(1) }
    }

    fn slot(&self) -> std::sync::MutexGuard<'_, Option<Active>> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts a new conversation slot. A conversation that was running is replaced: its receiver closes and its pump ends.
    pub fn begin(&self) -> (u64, mpsc::Receiver<Outgoing>) {
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = mpsc::channel(QUEUE_LEN);
        *self.slot() = Some(Active { id, tx });
        (id, rx)
    }

    /// Hands a message to the running conversation.
    pub fn send(&self, message: Outgoing) -> Result<(), String> {
        let slot = self.slot();
        let Some(active) = slot.as_ref() else { return Err(NOT_RUNNING.to_string()) };
        active.tx.try_send(message).map_err(|e| match e {
            mpsc::error::TrySendError::Full(_) => "The live connection is too slow to take more audio.".to_string(),
            mpsc::error::TrySendError::Closed(_) => NOT_RUNNING.to_string(),
        })
    }

    /// Frees the slot, but only if it still belongs to conversation `id` (a newer one is left alone).
    pub fn finish(&self, id: u64) {
        let mut slot = self.slot();
        if slot.as_ref().is_some_and(|a| a.id == id) {
            *slot = None;
        }
    }

    /// Asks the running conversation to end. False when none is running. The slot is freed either way: if the queue is so
    /// full that Stop cannot join it, closing the queue ends the pump as soon as it has taken out what is already waiting
    /// (a send that cannot leave the socket does not hold that up: `send_watching_page`).
    pub fn stop(&self) -> bool {
        let Some(active) = self.slot().take() else { return false };
        let _ = active.tx.try_send(Outgoing::Stop);
        true
    }
}

/// The text of a frame that carries a JSON message (Google may send it as text or as bytes).
fn frame_text(message: &Message) -> Option<String> {
    match message {
        Message::Text(t) => Some(t.as_str().to_string()),
        Message::Binary(b) => String::from_utf8(b.to_vec()).ok(),
        _ => None,
    }
}

/// The sentence for a close frame (or for a close without one), with the key removed.
fn close_text(frame: Option<CloseFrame>, key: &str) -> String {
    match frame {
        Some(f) => live::close_explanation(u16::from(f.code), f.reason.as_str(), key),
        None => live::close_explanation(1000, "", key),
    }
}

/// Sends setup on a fresh connection and waits for setupComplete.
pub async fn handshake<S>(ws: &mut WebSocketStream<S>, setup: String, key: &str, wait: Duration) -> Result<(), String>
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    ws.send(Message::text(setup)).await.map_err(|e| format!("{LOST} ({})", live::redact(&e.to_string(), key)))?;
    let until_ready = async {
        loop {
            match ws.next().await {
                None => return Err("The live connection closed before it was ready.".to_string()),
                Some(Err(e)) => return Err(live::redact(&e.to_string(), key)),
                Some(Ok(Message::Close(frame))) => return Err(close_text(frame, key)),
                Some(Ok(message)) => {
                    let Some(text) = frame_text(&message) else { continue };
                    // the key is taken out before the message is read, because reading cuts a long error short
                    for event in live::parse_server_message(&live::redact(&text, key)) {
                        match event {
                            LiveEvent::SetupComplete => return Ok(()),
                            LiveEvent::Error(m) => return Err(live::redact(&m, key)),
                            _ => {}
                        }
                    }
                }
            }
        }
    };
    tokio::time::timeout(wait, until_ready).await.unwrap_or_else(|_| Err(NO_ANSWER.to_string()))
}

/// Connects (through `connect`, which gets the full address) and runs the handshake with each model in turn until one is
/// accepted. A connection that cannot be made, or a setup nobody answers, is not retried with another model.
/// Returns the open stream and the model used.
pub async fn open<S, C, Fut>(connect: C, key: &str, models: &[&str], prompt: &str, wait: Duration) -> Result<(WebSocketStream<S>, String), String>
where
    S: AsyncRead + AsyncWrite + Unpin,
    C: Fn(String) -> Fut,
    Fut: Future<Output = Result<WebSocketStream<S>, String>>,
{
    let url = live::live_url(key)?;
    let mut last = "No live model could be opened.".to_string();
    for model in models {
        let mut ws = connect(url.clone()).await.map_err(|e| live::redact(&e, key))?;
        match handshake(&mut ws, live::setup_message(model, prompt), key, wait).await {
            Ok(()) => return Ok((ws, model.to_string())),
            Err(e) if e == NO_ANSWER => return Err(e),
            Err(e) => last = e,
        }
    }
    Err(last)
}

enum Step {
    FromService(Option<Result<Message, tokio_tungstenite::tungstenite::Error>>),
    FromPage(Option<Outgoing>),
}

/// Runs one open conversation: passes what the page sends to the service and what the service sends to `emit`,
/// until the conversation ends for any reason; the last thing emitted is always `Closed`.
pub async fn pump<S>(ws: WebSocketStream<S>, rx: mpsc::Receiver<Outgoing>, key: &str, emit: &mut (dyn FnMut(LiveView) + Send))
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    pump_with(ws, rx, key, emit, SEND_TIMEOUT).await
}

/// How one outgoing message ended.
enum Sent {
    Done,
    Lost,
    Stopped,
}

/// Sends one message, giving up after `send_timeout`. While it is on its way the page can still hand the pump things, and
/// a Stop (or a closed queue) must not wait behind a send that cannot leave the socket. So the queue is read meanwhile:
/// a Stop or a closed queue ends the wait at once, and messages taken out are kept in `waiting`, in order, to go out next.
/// At most QUEUE_LEN are kept; beyond that the queue is left alone, fills up, and tells the page it is too slow.
async fn send_watching_page<S>(
    ws: &mut WebSocketStream<S>,
    rx: &mut mpsc::Receiver<Outgoing>,
    waiting: &mut VecDeque<String>,
    text: String,
    send_timeout: Duration,
) -> Sent
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    let mut sending = std::pin::pin!(tokio::time::timeout(send_timeout, ws.send(Message::text(text))));
    loop {
        let from_page = {
            let from_page = async {
                if waiting.len() >= QUEUE_LEN {
                    std::future::pending::<Option<Outgoing>>().await
                } else {
                    rx.recv().await
                }
            };
            let from_page = std::pin::pin!(from_page);
            match select(sending.as_mut(), from_page).await {
                Either::Left((Ok(Ok(())), _)) => return Sent::Done,
                Either::Left(_) => return Sent::Lost,
                Either::Right((command, _)) => command,
            }
        };
        match from_page {
            Some(Outgoing::Text(next)) => waiting.push_back(next),
            Some(Outgoing::Stop) | None => return Sent::Stopped,
        }
    }
}

/// `pump` with the time one outgoing message may take to leave given by the caller (tests use a short one).
pub async fn pump_with<S>(mut ws: WebSocketStream<S>, mut rx: mpsc::Receiver<Outgoing>, key: &str, emit: &mut (dyn FnMut(LiveView) + Send), send_timeout: Duration)
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    let mut waiting: VecDeque<String> = VecDeque::new();
    // `select` takes its first future whenever that one is ready, so the two take turns at being first: a service that
    // never pauses must not keep Stop, or the microphone, waiting.
    let mut page_first = false;
    let ending = loop {
        let step = {
            let from_service = ws.next();
            /* what `send_watching_page` already took out of the queue goes first (it never waits, so a cancelled poll loses nothing) */
            let from_page = async {
                match waiting.pop_front() {
                    Some(text) => Some(Outgoing::Text(text)),
                    None => rx.recv().await,
                }
            };
            let from_service = std::pin::pin!(from_service);
            let from_page = std::pin::pin!(from_page);
            if page_first {
                match select(from_page, from_service).await {
                    Either::Left((command, _)) => Step::FromPage(command),
                    Either::Right((frame, _)) => Step::FromService(frame),
                }
            } else {
                match select(from_service, from_page).await {
                    Either::Left((frame, _)) => Step::FromService(frame),
                    Either::Right((command, _)) => Step::FromPage(command),
                }
            }
        };
        page_first = !page_first;
        match step {
            Step::FromService(None) => break LOST.to_string(),
            Step::FromService(Some(Err(e))) => break format!("The live connection was lost ({}).", live::redact(&e.to_string(), key)),
            Step::FromService(Some(Ok(Message::Close(frame)))) => break close_text(frame, key),
            Step::FromService(Some(Ok(message))) => {
                let Some(text) = frame_text(&message) else { continue };
                for event in live::parse_server_message(&live::redact(&text, key)) {
                    match LiveView::from_event(event) {
                        Some(LiveView::Error { message }) => emit(LiveView::Error { message: live::redact(&message, key) }),
                        Some(view) => emit(view),
                        None => {}
                    }
                }
            }
            Step::FromPage(Some(Outgoing::Text(text))) => match send_watching_page(&mut ws, &mut rx, &mut waiting, text, send_timeout).await {
                Sent::Done => {}
                Sent::Lost => break LOST.to_string(),
                /* no goodbye frame: the socket behind a send that has not left is the one that cannot take it (it would wait 2 s more) */
                Sent::Stopped => break live::close_explanation(1000, "", key),
            },
            Step::FromPage(Some(Outgoing::Stop)) | Step::FromPage(None) => {
                let goodbye = Message::Close(Some(CloseFrame { code: CloseCode::Normal, reason: "".into() }));
                let _ = tokio::time::timeout(Duration::from_secs(2), ws.send(goodbye)).await;
                break live::close_explanation(1000, "", key);
            }
        }
    };
    emit(LiveView::Closed { message: ending });
}

/// The page sends a piece of the microphone (base64 of 16 kHz 16-bit PCM).
pub fn send_audio(sessions: &LiveSessions, pcm_base64: &str) -> Result<(), String> {
    let message = live::audio_message(pcm_base64)?;
    sessions.send(Outgoing::Text(message))
}

/// The page says the microphone has stopped.
pub fn send_audio_end(sessions: &LiveSessions) -> Result<(), String> {
    sessions.send(Outgoing::Text(live::audio_end_message()))
}

/// The real connection to Google. The key is in the address, so `open` removes it from any error this returns.
async fn connect_google(url: String) -> Result<WebSocketStream<MaybeTlsStream<TcpStream>>, String> {
    match tokio::time::timeout(CONNECT_TIMEOUT, tokio_tungstenite::connect_async(url)).await {
        Ok(Ok((ws, _))) => Ok(ws),
        Ok(Err(e)) => Err(e.to_string()),
        Err(_) => Err("Could not reach Google in time. Check the internet connection and try again.".to_string()),
    }
}

/// Opens a live conversation with the saved Gemini key. Events arrive on `on_event`; returns the model that was accepted.
/// The key is read here and never sent to the page.
#[tauri::command]
pub async fn live_start(sessions: tauri::State<'_, std::sync::Arc<LiveSessions>>, on_event: tauri::ipc::Channel<LiveView>) -> Result<String, String> {
    let key = keystore::load_secret_cached(KEYCHAIN_SERVICE, GEMINI_ACCOUNT)
        .map_err(|_| "No Gemini API key is saved. Live voice uses the Gemini key: add it in Settings first.".to_string())?;
    let sessions = sessions.inner().clone();
    let (ws, model) = open(connect_google, &key, &[live::DEFAULT_MODEL, live::FALLBACK_MODEL], live::LIVE_PROMPT, SETUP_TIMEOUT).await?;
    let (id, rx) = sessions.begin();
    let _ = on_event.send(LiveView::Ready { model: model.clone(), output_rate: live::OUTPUT_RATE });
    tauri::async_runtime::spawn(async move {
        let mut emit = |view: LiveView| {
            let _ = on_event.send(view);
        };
        pump(ws, rx, &key, &mut emit).await;
        sessions.finish(id);
    });
    Ok(model)
}

/// One piece of the microphone from the page.
#[tauri::command]
pub fn live_audio(sessions: tauri::State<'_, std::sync::Arc<LiveSessions>>, pcm_base64: String) -> Result<(), String> {
    send_audio(sessions.inner(), &pcm_base64)
}

/// The microphone has stopped.
#[tauri::command]
pub fn live_audio_end(sessions: tauri::State<'_, std::sync::Arc<LiveSessions>>) -> Result<(), String> {
    send_audio_end(sessions.inner())
}

/// Ends the live conversation. True when one was running.
#[tauri::command]
pub fn live_stop(sessions: tauri::State<'_, std::sync::Arc<LiveSessions>>) -> bool {
    sessions.inner().stop()
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::{SinkExt, StreamExt};
    use tokio_tungstenite::tungstenite::Message;
    use crate::live::{DEFAULT_MODEL, FALLBACK_MODEL, LIVE_PROMPT};
    use serde_json::{json, Value};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::net::{TcpListener, TcpStream};
    use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
    use tokio_tungstenite::tungstenite::protocol::CloseFrame;
    use tokio_tungstenite::MaybeTlsStream;

    const KEY: &str = "AIzaSyTestKey_0123456789abcdefghijklmnop";
    type Client = WebSocketStream<MaybeTlsStream<TcpStream>>;
    type Server = WebSocketStream<TcpStream>;

    fn run<F: Future>(f: F) -> F::Output {
        tauri::async_runtime::block_on(f)
    }

    async fn local_connect(url: String) -> Result<Client, String> {
        tokio_tungstenite::connect_async(url).await.map(|(ws, _)| ws).map_err(|e| e.to_string())
    }

    /// A local WebSocket server that runs `script` once for each connection it gets, and the ws:// address to reach it.
    async fn serve<F, Fut>(connections: usize, script: F) -> String
    where
        F: Fn(usize, Server) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = ()> + Send + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let script = Arc::new(script);
        tauri::async_runtime::spawn(async move {
            for n in 0..connections {
                let (tcp, _) = listener.accept().await.unwrap();
                let ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let script = script.clone();
                tauri::async_runtime::spawn(async move { script(n, ws).await });
            }
        });
        format!("ws://{addr}")
    }

    async fn next_json(ws: &mut Server) -> Value {
        loop {
            match ws.next().await.expect("the client closed early").expect("socket error") {
                Message::Text(t) => return serde_json::from_str(t.as_str()).unwrap(),
                Message::Binary(b) => return serde_json::from_slice(&b).unwrap(),
                _ => continue,
            }
        }
    }

    async fn say(ws: &mut Server, v: Value) {
        ws.send(Message::text(v.to_string())).await.unwrap();
    }

    fn close(code: u16, reason: &str) -> Message {
        Message::Close(Some(CloseFrame { code: CloseCode::from(code), reason: reason.to_string().into() }))
    }

    fn ok_setup() -> Value {
        json!({ "setupComplete": {} })
    }

    // ----- what the page receives -----

    #[test]
    fn view_json_has_a_kind_and_only_the_fields_the_page_needs() {
        let cases: Vec<(LiveView, Value)> = vec![
            (LiveView::Ready { model: "m".into(), output_rate: 24000 }, json!({"kind":"ready","model":"m","output_rate":24000})),
            (LiveView::Audio { data: "AAA=".into() }, json!({"kind":"audio","data":"AAA="})),
            (LiveView::InputText { text: "hi".into() }, json!({"kind":"input_text","text":"hi"})),
            (LiveView::OutputText { text: "hello".into() }, json!({"kind":"output_text","text":"hello"})),
            (LiveView::Interrupted, json!({"kind":"interrupted"})),
            (LiveView::TurnComplete, json!({"kind":"turn_complete"})),
            (LiveView::GoAway, json!({"kind":"go_away"})),
            (LiveView::Error { message: "e".into() }, json!({"kind":"error","message":"e"})),
            (LiveView::Closed { message: "c".into() }, json!({"kind":"closed","message":"c"})),
        ];
        for (view, want) in cases {
            let got: Value = serde_json::from_str(&view.to_json()).unwrap();
            assert_eq!(got, want, "{view:?}");
        }
    }

    #[test]
    fn every_service_event_has_a_page_form_except_setup_complete() {
        assert_eq!(LiveView::from_event(LiveEvent::SetupComplete), None);
        assert_eq!(LiveView::from_event(LiveEvent::Audio("QQ==".into())), Some(LiveView::Audio { data: "QQ==".into() }));
        assert_eq!(LiveView::from_event(LiveEvent::InputText("a".into())), Some(LiveView::InputText { text: "a".into() }));
        assert_eq!(LiveView::from_event(LiveEvent::OutputText("b".into())), Some(LiveView::OutputText { text: "b".into() }));
        assert_eq!(LiveView::from_event(LiveEvent::Interrupted), Some(LiveView::Interrupted));
        assert_eq!(LiveView::from_event(LiveEvent::TurnComplete), Some(LiveView::TurnComplete));
        assert_eq!(LiveView::from_event(LiveEvent::GoAway), Some(LiveView::GoAway));
        assert_eq!(LiveView::from_event(LiveEvent::Error("x".into())), Some(LiveView::Error { message: "x".into() }));
    }

    // ----- the one running conversation -----

    #[test]
    fn a_message_sent_to_the_running_conversation_reaches_its_pump() {
        let sessions = LiveSessions::new();
        let (_id, mut rx) = sessions.begin();
        sessions.send(Outgoing::Text("one".into())).unwrap();
        sessions.send(Outgoing::Text("two".into())).unwrap();
        assert_eq!(rx.try_recv().unwrap(), Outgoing::Text("one".into()));
        assert_eq!(rx.try_recv().unwrap(), Outgoing::Text("two".into()));
    }

    #[test]
    fn sending_with_no_conversation_says_it_is_not_running() {
        let sessions = LiveSessions::new();
        let err = sessions.send(Outgoing::Text("x".into())).unwrap_err();
        assert!(err.contains("not running"), "{err}");
    }

    #[test]
    fn a_new_conversation_replaces_the_old_one_and_closes_its_receiver() {
        let sessions = LiveSessions::new();
        let (first, mut old_rx) = sessions.begin();
        let (second, mut new_rx) = sessions.begin();
        assert_ne!(first, second);
        assert!(matches!(old_rx.try_recv(), Err(mpsc::error::TryRecvError::Disconnected)));
        sessions.send(Outgoing::Text("x".into())).unwrap();
        assert_eq!(new_rx.try_recv().unwrap(), Outgoing::Text("x".into()));
    }

    #[test]
    fn finish_frees_the_slot_only_for_the_conversation_that_owns_it() {
        let sessions = LiveSessions::new();
        let (old, _old_rx) = sessions.begin();
        let (new, _new_rx) = sessions.begin();
        sessions.finish(old);
        assert!(sessions.send(Outgoing::Text("still here".into())).is_ok(), "an old conversation ending must not close the new one");
        sessions.finish(new);
        assert!(sessions.send(Outgoing::Text("gone".into())).is_err());
    }

    #[test]
    fn stop_tells_the_pump_to_end_and_frees_the_slot() {
        let sessions = LiveSessions::new();
        let (_id, mut rx) = sessions.begin();
        assert!(sessions.stop());
        assert_eq!(rx.try_recv().unwrap(), Outgoing::Stop);
        assert!(!sessions.stop(), "nothing is running any more");
        assert!(sessions.send(Outgoing::Text("x".into())).is_err());
    }

    #[test]
    fn stop_with_nothing_running_is_false() {
        assert!(!LiveSessions::new().stop());
    }

    #[test]
    fn a_full_queue_is_reported_instead_of_waiting() {
        let sessions = LiveSessions::new();
        let (_id, _rx) = sessions.begin();
        for _ in 0..QUEUE_LEN {
            sessions.send(Outgoing::Text("p".into())).unwrap();
        }
        let err = sessions.send(Outgoing::Text("p".into())).unwrap_err();
        assert!(err.contains("too slow"), "{err}");
    }

    #[test]
    fn stop_still_gets_through_a_full_queue() {
        let sessions = LiveSessions::new();
        let (_id, _rx) = sessions.begin();
        for _ in 0..QUEUE_LEN {
            sessions.send(Outgoing::Text("p".into())).unwrap();
        }
        assert!(sessions.stop(), "the slot is freed even when the queue cannot take another message");
        assert!(sessions.send(Outgoing::Text("x".into())).is_err());
    }

    // ----- audio from the page -----

    #[test]
    fn audio_from_the_page_becomes_a_realtime_input_message() {
        let sessions = LiveSessions::new();
        let (_id, mut rx) = sessions.begin();
        send_audio(&sessions, "AAA=").unwrap();
        let Outgoing::Text(text) = rx.try_recv().unwrap() else { panic!("expected text") };
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["realtimeInput"]["audio"]["data"], "AAA=");
        assert_eq!(v["realtimeInput"]["audio"]["mimeType"], "audio/pcm;rate=16000");
    }

    #[test]
    fn bad_audio_is_refused_before_it_is_queued() {
        let sessions = LiveSessions::new();
        let (_id, mut rx) = sessions.begin();
        assert!(send_audio(&sessions, "").is_err());
        assert!(send_audio(&sessions, "AAAA").is_err(), "three bytes are not whole 16-bit samples");
        assert!(rx.try_recv().is_err());
    }

    #[test]
    fn audio_with_no_conversation_says_it_is_not_running() {
        let err = send_audio(&LiveSessions::new(), "AAA=").unwrap_err();
        assert!(err.contains("not running"), "{err}");
    }

    #[test]
    fn the_end_of_audio_message_is_audio_stream_end() {
        let sessions = LiveSessions::new();
        let (_id, mut rx) = sessions.begin();
        send_audio_end(&sessions).unwrap();
        let Outgoing::Text(text) = rx.try_recv().unwrap() else { panic!("expected text") };
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["realtimeInput"]["audioStreamEnd"], true);
    }

    // ----- opening the connection -----

    #[test]
    fn open_sends_setup_first_and_returns_once_setup_is_complete() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                let first = next_json(&mut ws).await;
                assert_eq!(first, serde_json::from_str::<Value>(&live::setup_message(DEFAULT_MODEL, LIVE_PROMPT)).unwrap());
                say(&mut ws, ok_setup()).await;
                let _ = ws.next().await;
            })
            .await;
            let (_ws, model) = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL, FALLBACK_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
            assert_eq!(model, DEFAULT_MODEL);
        });
    }

    #[test]
    fn open_asks_the_connector_for_the_address_with_the_key() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                let _ = next_json(&mut ws).await;
                say(&mut ws, ok_setup()).await;
                let _ = ws.next().await;
            })
            .await;
            let seen = Arc::new(Mutex::new(String::new()));
            let seen2 = seen.clone();
            let target = url.clone();
            open(
                move |address| {
                    *seen2.lock().unwrap() = address;
                    local_connect(target.clone())
                },
                KEY,
                &[DEFAULT_MODEL],
                LIVE_PROMPT,
                Duration::from_secs(5),
            )
            .await
            .unwrap();
            assert_eq!(*seen.lock().unwrap(), live::live_url(KEY).unwrap());
        });
    }

    #[test]
    fn open_accepts_setup_complete_sent_as_a_binary_frame() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                let _ = next_json(&mut ws).await;
                ws.send(Message::Binary(ok_setup().to_string().into_bytes().into())).await.unwrap();
                let _ = ws.next().await;
            })
            .await;
            let opened = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await;
            assert!(opened.is_ok(), "{:?}", opened.err());
        });
    }

    #[test]
    fn open_tries_the_next_model_when_the_first_is_refused() {
        run(async {
            let models_seen = Arc::new(Mutex::new(Vec::<String>::new()));
            let seen = models_seen.clone();
            let url = serve(2, move |n, mut ws| {
                let seen = seen.clone();
                async move {
                    let setup = next_json(&mut ws).await;
                    seen.lock().unwrap().push(setup["setup"]["model"].as_str().unwrap().to_string());
                    if n == 0 {
                        ws.send(close(1007, "model not found")).await.unwrap();
                    } else {
                        say(&mut ws, ok_setup()).await;
                        let _ = ws.next().await;
                    }
                }
            })
            .await;
            let (_ws, model) = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL, FALLBACK_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
            assert_eq!(model, FALLBACK_MODEL);
            assert_eq!(*models_seen.lock().unwrap(), vec![format!("models/{DEFAULT_MODEL}"), format!("models/{FALLBACK_MODEL}")]);
        });
    }

    #[test]
    fn open_reports_the_last_refusal_in_plain_words_without_the_key() {
        run(async {
            let url = serve(2, |_, mut ws| async move {
                let _ = next_json(&mut ws).await;
                ws.send(close(1008, &format!("API key {KEY} not valid"))).await.unwrap();
            })
            .await;
            let err = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL, FALLBACK_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.err().expect("must fail");
            assert!(err.contains("Google refused the connection"), "{err}");
            assert!(!err.contains(KEY), "{err}");
        });
    }

    #[test]
    fn open_turns_an_error_message_before_setup_into_the_failure() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                let _ = next_json(&mut ws).await;
                say(&mut ws, json!({"error": {"code": 403, "message": "API key not valid"}})).await;
                let _ = ws.next().await;
            })
            .await;
            let err = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.err().expect("must fail");
            assert!(err.contains("API key not valid"), "{err}");
        });
    }

    #[test]
    fn open_gives_up_when_google_does_not_answer_the_setup_and_does_not_try_another_model() {
        run(async {
            let connections = Arc::new(AtomicUsize::new(0));
            let counted = connections.clone();
            let url = serve(2, move |_, mut ws| {
                let counted = counted.clone();
                async move {
                    counted.fetch_add(1, Ordering::SeqCst);
                    let _ = next_json(&mut ws).await;
                    tokio::time::sleep(Duration::from_secs(3)).await;
                }
            })
            .await;
            let started = std::time::Instant::now();
            let err = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL, FALLBACK_MODEL], LIVE_PROMPT, Duration::from_millis(150)).await.err().expect("must fail");
            assert!(err.contains("did not answer"), "{err}");
            assert!(started.elapsed() < Duration::from_secs(2), "it waited too long: {:?}", started.elapsed());
            tokio::time::sleep(Duration::from_millis(100)).await;
            assert_eq!(connections.load(Ordering::SeqCst), 1, "a second model must not be tried after a silent setup");
        });
    }

    #[test]
    fn a_connection_that_cannot_be_made_is_not_retried_and_hides_the_key() {
        run(async {
            let calls = Arc::new(AtomicUsize::new(0));
            let counted = calls.clone();
            let err = open(
                move |address: String| {
                    counted.fetch_add(1, Ordering::SeqCst);
                    async move { Err::<Client, String>(format!("failed to connect to {address}")) }
                },
                KEY,
                &[DEFAULT_MODEL, FALLBACK_MODEL],
                LIVE_PROMPT,
                Duration::from_secs(5),
            )
            .await
            .err()
            .expect("must fail");
            assert_eq!(calls.load(Ordering::SeqCst), 1);
            assert!(!err.contains(KEY), "{err}");
        });
    }

    /// Runs a whole conversation against a local server that answers setup and then runs `script`: the client opens,
    /// the `outgoing` messages are queued, and the pump runs until it ends. Returns every view the pump emitted.
    async fn conversation<F, Fut>(outgoing: Vec<Outgoing>, script: F) -> Vec<LiveView>
    where
        F: Fn(Server) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = ()> + Send + 'static,
    {
        let script = Arc::new(script);
        let url = serve(1, move |_, mut ws| {
            let script = script.clone();
            async move {
                let _ = next_json(&mut ws).await;
                say(&mut ws, ok_setup()).await;
                script(ws).await;
            }
        })
        .await;
        let (ws, _) = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
        let (tx, rx) = mpsc::channel(QUEUE_LEN);
        for o in outgoing {
            tx.send(o).await.unwrap();
        }
        let mut views = Vec::new();
        pump(ws, rx, KEY, &mut |v| views.push(v)).await;
        drop(tx);
        views
    }

    fn audio_frame(data: &str) -> Value {
        json!({"serverContent": {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": data}}]}}})
    }

    fn ended() -> LiveView {
        LiveView::Closed { message: "The live conversation ended.".into() }
    }

    // ----- the running conversation -----

    #[test]
    fn the_pump_passes_events_on_in_the_order_they_arrived() {
        let views = run(conversation(vec![], |mut ws| async move {
            let mut first = audio_frame("QUJD");
            first["serverContent"]["inputTranscription"] = json!({"text": "hello"});
            say(&mut ws, first).await;
            say(&mut ws, json!({"serverContent": {"outputTranscription": {"text": "hi there"}}})).await;
            say(&mut ws, json!({"serverContent": {"turnComplete": true}})).await;
            ws.send(close(1000, "")).await.unwrap();
        }));
        assert_eq!(
            views,
            vec![
                LiveView::Audio { data: "QUJD".into() },
                LiveView::InputText { text: "hello".into() },
                LiveView::OutputText { text: "hi there".into() },
                LiveView::TurnComplete,
                ended(),
            ]
        );
    }

    #[test]
    fn the_pump_reads_events_sent_as_binary_frames() {
        let views = run(conversation(vec![], |mut ws| async move {
            ws.send(Message::Binary(audio_frame("QUJD").to_string().into_bytes().into())).await.unwrap();
            ws.send(close(1000, "")).await.unwrap();
        }));
        assert_eq!(views, vec![LiveView::Audio { data: "QUJD".into() }, ended()]);
    }

    #[test]
    fn an_interruption_is_passed_on_right_after_the_audio_before_it() {
        let views = run(conversation(vec![], |mut ws| async move {
            say(&mut ws, audio_frame("QUJD")).await;
            say(&mut ws, json!({"serverContent": {"interrupted": true}})).await;
            ws.send(close(1000, "")).await.unwrap();
        }));
        assert_eq!(views, vec![LiveView::Audio { data: "QUJD".into() }, LiveView::Interrupted, ended()]);
    }

    #[test]
    fn a_frame_that_is_not_json_is_reported_and_the_conversation_goes_on() {
        let views = run(conversation(vec![], |mut ws| async move {
            ws.send(Message::text("this is not json")).await.unwrap();
            say(&mut ws, audio_frame("QUJD")).await;
            ws.send(close(1000, "")).await.unwrap();
        }));
        assert!(matches!(&views[0], LiveView::Error { .. }), "{views:?}");
        assert_eq!(views[1], LiveView::Audio { data: "QUJD".into() });
        assert_eq!(views.last(), Some(&ended()));
    }

    #[test]
    fn what_the_page_sends_reaches_the_service_in_order() {
        let got = Arc::new(Mutex::new(Vec::<Value>::new()));
        let sink = got.clone();
        let audio = live::audio_message("AAA=").unwrap();
        let end = live::audio_end_message();
        let views = run(conversation(vec![Outgoing::Text(audio.clone()), Outgoing::Text(end.clone())], move |mut ws| {
            let sink = sink.clone();
            async move {
                for _ in 0..2 {
                    let v = next_json(&mut ws).await;
                    sink.lock().unwrap().push(v);
                }
                ws.send(close(1000, "")).await.unwrap();
            }
        }));
        let got = got.lock().unwrap().clone();
        assert_eq!(got, vec![serde_json::from_str::<Value>(&audio).unwrap(), serde_json::from_str::<Value>(&end).unwrap()]);
        assert_eq!(views, vec![ended()]);
    }

    #[test]
    fn stop_sends_a_close_frame_and_reports_that_the_conversation_ended() {
        let saw_close = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let flag = saw_close.clone();
        let views = run(async {
            let views = conversation(vec![Outgoing::Stop], move |mut ws| {
                let flag = flag.clone();
                async move {
                    while let Some(Ok(m)) = ws.next().await {
                        if matches!(m, Message::Close(_)) {
                            flag.store(true, Ordering::SeqCst);
                            break;
                        }
                    }
                }
            })
            .await;
            for _ in 0..40 {
                if saw_close.load(Ordering::SeqCst) {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            views
        });
        assert!(saw_close.load(Ordering::SeqCst), "the service never got a close frame");
        assert_eq!(views, vec![ended()]);
    }

    /// A conversation whose service stops reading right after setup, so a big enough outgoing message can never leave the socket.
    async fn stalled_conversation(send_timeout: Duration, outgoing: Vec<Outgoing>) -> (Vec<LiveView>, Duration) {
        let (tx, rx) = mpsc::channel(QUEUE_LEN);
        for o in outgoing {
            tx.send(o).await.unwrap();
        }
        let result = stalled_pump(send_timeout, rx).await;
        drop(tx);
        result
    }

    /// The same, for a queue the caller made (for instance with `LiveSessions`, so `begin` and `stop` are the real ones).
    async fn stalled_pump(send_timeout: Duration, rx: mpsc::Receiver<Outgoing>) -> (Vec<LiveView>, Duration) {
        let url = serve(1, |_, mut ws| async move {
            let _ = next_json(&mut ws).await;
            say(&mut ws, ok_setup()).await;
            tokio::time::sleep(Duration::from_secs(20)).await; /* never reads again */
        })
        .await;
        let (ws, _) = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
        let mut views = Vec::new();
        let started = std::time::Instant::now();
        let finished = tokio::time::timeout(Duration::from_secs(8), pump_with(ws, rx, KEY, &mut |v| views.push(v), send_timeout)).await;
        assert!(finished.is_ok(), "the pump was still stuck after 8 s: a stalled send was not given up");
        (views, started.elapsed())
    }

    /// A message too big to ever leave a socket whose other end does not read.
    fn huge() -> Outgoing {
        Outgoing::Text("a".repeat(48 * 1024 * 1024))
    }

    #[test]
    fn a_send_that_cannot_leave_the_socket_ends_the_conversation_as_lost_after_the_send_limit() {
        run(async {
            let huge = Outgoing::Text("a".repeat(48 * 1024 * 1024));
            let (views, took) = stalled_conversation(Duration::from_millis(200), vec![huge]).await;
            assert_eq!(views, vec![LiveView::Closed { message: "The live connection was lost.".into() }]);
            assert!(took >= Duration::from_millis(200), "it gave up before the limit: {took:?}");
            assert!(took < Duration::from_secs(4), "it waited far longer than the limit: {took:?}");
        });
    }

    #[test]
    fn a_stalled_send_is_given_up_on_without_showing_the_key_or_asking_the_service() {
        run(async {
            let huge = Outgoing::Text(format!("{}{}", KEY, "b".repeat(48 * 1024 * 1024)));
            let (views, _) = stalled_conversation(Duration::from_millis(100), vec![huge]).await;
            assert_eq!(views.len(), 1, "{views:?}");
            assert!(!format!("{views:?}").contains(KEY), "the key must not be shown");
        });
    }

    // ----- a send that fails at once (p146) -----

    /// A connection that fails every write at once and never has anything to read, so only the failed send can end the conversation as lost.
    struct BrokenWrites;

    impl tokio::io::AsyncRead for BrokenWrites {
        fn poll_read(self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>, _: &mut tokio::io::ReadBuf<'_>) -> std::task::Poll<std::io::Result<()>> {
            std::task::Poll::Pending
        }
    }

    impl tokio::io::AsyncWrite for BrokenWrites {
        fn poll_write(self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>, _: &[u8]) -> std::task::Poll<std::io::Result<usize>> {
            std::task::Poll::Ready(Err(std::io::ErrorKind::BrokenPipe.into()))
        }
        fn poll_flush(self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>) -> std::task::Poll<std::io::Result<()>> {
            std::task::Poll::Ready(Err(std::io::ErrorKind::BrokenPipe.into()))
        }
        fn poll_shutdown(self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>) -> std::task::Poll<std::io::Result<()>> {
            std::task::Poll::Ready(Ok(()))
        }
    }

    #[test]
    fn a_send_that_fails_at_once_ends_the_conversation_as_lost() {
        run(async {
            let ws = WebSocketStream::from_raw_socket(BrokenWrites, tokio_tungstenite::tungstenite::protocol::Role::Client, None).await;
            let (tx, rx) = mpsc::channel(QUEUE_LEN);
            tx.send(Outgoing::Text("x".to_string())).await.unwrap();
            /* if the failed send were taken for a success, this Stop would end the conversation as a normal one */
            tx.send(Outgoing::Stop).await.unwrap();
            let mut views = Vec::new();
            let finished = tokio::time::timeout(Duration::from_secs(2), pump_with(ws, rx, KEY, &mut |v| views.push(v), Duration::from_secs(5))).await;
            assert!(finished.is_ok(), "a send that failed at once must not wait for the send limit");
            assert_eq!(views, vec![LiveView::Closed { message: "The live connection was lost.".into() }]);
        });
    }

    // ----- Stop while a send is stalled (p134) -----

    #[test]
    fn a_stop_queued_behind_a_stalled_send_ends_the_conversation_at_once_as_a_normal_stop() {
        run(async {
            let (views, took) = stalled_conversation(Duration::from_secs(3), vec![huge(), Outgoing::Stop]).await;
            assert_eq!(views, vec![ended()], "Stop must end the conversation as a normal stop, not as a lost connection");
            assert!(took < Duration::from_secs(1), "Stop waited {took:?}: for the send limit, or for a goodbye frame behind the stalled send");
        });
    }

    #[test]
    fn a_stop_that_cannot_join_a_full_queue_still_ends_a_stalled_conversation_at_once() {
        run(async {
            let sessions = LiveSessions::new();
            let (_id, rx) = sessions.begin();
            sessions.send(huge()).unwrap();
            for _ in 1..QUEUE_LEN {
                sessions.send(Outgoing::Text("x".to_string())).unwrap();
            }
            assert!(sessions.send(Outgoing::Text("x".to_string())).is_err(), "the queue must be full for this test");
            assert!(sessions.stop(), "a conversation was running");
            let (views, took) = stalled_pump(Duration::from_secs(3), rx).await;
            assert_eq!(views, vec![ended()], "a closed queue behind a stalled send must end it as a normal stop");
            assert!(took < Duration::from_secs(1), "the closed queue was noticed only after {took:?}");
        });
    }

    #[test]
    fn a_conversation_replaced_while_its_send_is_stalled_ends_at_once() {
        run(async {
            let sessions = LiveSessions::new();
            let (_old, rx) = sessions.begin();
            sessions.send(huge()).unwrap();
            let (_new, _new_rx) = sessions.begin(); /* replaces the first: its queue closes */
            let (views, took) = stalled_pump(Duration::from_secs(3), rx).await;
            assert_eq!(views, vec![ended()], "a closed queue behind a stalled send must end it as a normal stop");
            assert!(took < Duration::from_secs(1), "the closed queue was noticed only after {took:?}");
        });
    }

    #[test]
    fn a_stalled_send_with_messages_behind_it_still_ends_as_lost_only_after_the_send_limit() {
        run(async {
            let mut outgoing = vec![huge()];
            outgoing.extend((0..3).map(|_| Outgoing::Text("x".to_string())));
            let (views, took) = stalled_conversation(Duration::from_millis(300), outgoing).await;
            assert_eq!(views, vec![LiveView::Closed { message: "The live connection was lost.".into() }]);
            assert!(took >= Duration::from_millis(300), "it gave up before the limit: {took:?}");
            assert!(took < Duration::from_secs(4), "it waited far longer than the limit: {took:?}");
        });
    }

    #[test]
    fn messages_taken_out_while_a_send_is_on_its_way_still_leave_in_order_after_it() {
        run(async {
            let got = Arc::new(Mutex::new(Vec::<String>::new()));
            let sink = got.clone();
            let url = serve(1, move |_, mut ws| {
                let sink = sink.clone();
                async move {
                    let _ = next_json(&mut ws).await;
                    say(&mut ws, ok_setup()).await;
                    tokio::time::sleep(Duration::from_millis(500)).await; /* the big message is on its way meanwhile */
                    for _ in 0..3 {
                        match ws.next().await {
                            Some(Ok(Message::Text(t))) if t.as_str().len() > 100 => sink.lock().unwrap().push(format!("big, {} bytes", t.as_str().len())),
                            Some(Ok(Message::Text(t))) => sink.lock().unwrap().push(t.as_str().to_string()),
                            other => panic!("unexpected: {other:?}"),
                        }
                    }
                    ws.send(close(1000, "")).await.unwrap();
                }
            })
            .await;
            let (ws, _) = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
            let (tx, rx) = mpsc::channel(QUEUE_LEN);
            let big = 15 * 1024 * 1024; /* more than the socket buffers hold, less than one frame may be */
            tx.send(Outgoing::Text("b".repeat(big))).await.unwrap();
            tx.send(Outgoing::Text("first".to_string())).await.unwrap();
            tx.send(Outgoing::Text("second".to_string())).await.unwrap();
            let mut views = Vec::new();
            let finished = tokio::time::timeout(Duration::from_secs(8), pump_with(ws, rx, KEY, &mut |v| views.push(v), Duration::from_secs(5))).await;
            assert!(finished.is_ok(), "the pump did not end");
            drop(tx);
            assert_eq!(*got.lock().unwrap(), vec![format!("big, {big} bytes"), "first".to_string(), "second".to_string()]);
            assert_eq!(views, vec![ended()]);
        });
    }

    #[test]
    fn a_stop_behind_a_message_that_leaves_in_time_still_gets_it_out_and_then_a_close_frame() {
        run(async {
            let seen = Arc::new(Mutex::new(Vec::<&'static str>::new()));
            let sink = seen.clone();
            let outgoing = vec![Outgoing::Text(live::audio_end_message()), Outgoing::Stop];
            let views = conversation(outgoing, move |mut ws| {
                let sink = sink.clone();
                async move {
                    while let Some(Ok(m)) = ws.next().await {
                        match m {
                            Message::Text(_) => sink.lock().unwrap().push("message"),
                            Message::Close(_) => {
                                sink.lock().unwrap().push("close");
                                break;
                            }
                            _ => {}
                        }
                    }
                }
            })
            .await;
            for _ in 0..40 {
                if seen.lock().unwrap().len() >= 2 {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            assert_eq!(*seen.lock().unwrap(), vec!["message", "close"]);
            assert_eq!(views, vec![ended()]);
        });
    }

    #[test]
    fn while_a_send_is_stalled_the_pump_keeps_at_most_one_more_queue_of_messages() {
        run(async {
            let sessions = LiveSessions::new();
            let (_id, rx) = sessions.begin();
            sessions.send(huge()).unwrap();
            let mut accepted = 1;
            let pump = stalled_pump(Duration::from_secs(3), rx);
            let page = async {
                tokio::time::sleep(Duration::from_millis(300)).await; /* the pump is stuck in the send by now */
                for _ in 0..3 * QUEUE_LEN {
                    if sessions.send(Outgoing::Text("x".to_string())).is_err() {
                        break;
                    }
                    accepted += 1;
                    tokio::task::yield_now().await; /* lets the pump take the message out */
                }
            };
            let _ = futures_util::future::join(pump, page).await;
            assert!(accepted > 1 + QUEUE_LEN, "the pump took nothing out while it waited for the send: {accepted} accepted");
            assert!(accepted <= 1 + 2 * QUEUE_LEN, "the pump keeps more than a queue of messages for itself: {accepted} accepted");
        });
    }

    #[test]
    fn messages_that_do_leave_in_time_are_not_cut_short_by_the_send_limit() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                let _ = next_json(&mut ws).await;
                say(&mut ws, ok_setup()).await;
                let first = next_json(&mut ws).await;
                assert_eq!(first, json!({"realtimeInput": {"audioStreamEnd": true}}));
                say(&mut ws, audio_frame("QUJD")).await;
                ws.close(None).await.ok();
            })
            .await;
            let (ws, _) = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
            let (tx, rx) = mpsc::channel(QUEUE_LEN);
            tx.send(Outgoing::Text(json!({"realtimeInput": {"audioStreamEnd": true}}).to_string())).await.unwrap();
            let mut views = Vec::new();
            pump_with(ws, rx, KEY, &mut |v| views.push(v), Duration::from_secs(5)).await;
            drop(tx);
            assert!(matches!(views.first(), Some(LiveView::Audio { .. })), "{views:?}");
            assert!(matches!(views.last(), Some(LiveView::Closed { .. })), "{views:?}");
        });
    }

    #[test]
    fn pump_is_pump_with_and_the_ten_second_send_limit() {
        let source = include_str!("live_cmd.rs");
        let start = source.find("pub async fn pump<S>").expect("pump must exist");
        let end = source[start..].find("pub async fn pump_with").map(|i| start + i).expect("pump_with must follow pump");
        let body = &source[start..end];
        assert!(body.contains("pump_with(ws, rx, key, emit, SEND_TIMEOUT)"), "pump must hand its work to pump_with with SEND_TIMEOUT");
        assert_eq!(SEND_TIMEOUT, Duration::from_secs(10));
    }

    #[test]
    fn the_pump_ends_when_nobody_can_send_to_it_any_more() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                let _ = next_json(&mut ws).await;
                say(&mut ws, ok_setup()).await;
                while ws.next().await.is_some() {}
            })
            .await;
            let (ws, _) = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
            let (tx, rx) = mpsc::channel::<Outgoing>(4);
            drop(tx);
            let mut views = Vec::new();
            pump(ws, rx, KEY, &mut |v| views.push(v)).await;
            assert_eq!(views, vec![ended()]);
        });
    }

    #[test]
    fn a_close_from_google_is_explained_and_never_shows_the_key() {
        let views = run(conversation(vec![], |mut ws| async move {
            ws.send(close(1008, &format!("API key {KEY} is not valid"))).await.unwrap();
        }));
        let LiveView::Closed { message } = views.last().unwrap() else { panic!("{views:?}") };
        assert!(message.contains("Google refused the connection"), "{message}");
        assert!(!message.contains(KEY), "{message}");
    }

    #[test]
    fn an_error_message_from_the_service_never_shows_the_key() {
        let views = run(conversation(vec![], |mut ws| async move {
            say(&mut ws, json!({"error": {"code": 400, "message": format!("request with key {KEY} was refused")}})).await;
            ws.send(close(1000, "")).await.unwrap();
        }));
        let LiveView::Error { message } = &views[0] else { panic!("{views:?}") };
        assert!(message.contains("was refused"), "{message}");
        assert!(!message.contains(KEY), "{message}");
    }

    #[test]
    fn a_connection_that_just_drops_is_reported_as_lost() {
        let views = run(conversation(vec![], |ws| async move {
            drop(ws);
        }));
        let LiveView::Closed { message } = views.last().unwrap() else { panic!("{views:?}") };
        assert!(message.contains("lost"), "{message}");
    }

    // ----- how the pieces are wired into the app (the commands need a running app, so these read the source) -----

    #[test]
    fn the_app_manages_the_sessions_and_registers_the_four_live_commands() {
        let lib = include_str!("lib.rs");
        assert!(lib.contains("mod live_cmd;"), "lib.rs must declare live_cmd");
        assert!(lib.contains("app.manage(std::sync::Arc::new(live_cmd::LiveSessions::new()));"), "the sessions must be managed state");
        for command in ["live_cmd::live_start", "live_cmd::live_audio", "live_cmd::live_audio_end", "live_cmd::live_stop"] {
            assert!(lib.contains(command), "{command} must be in generate_handler!");
        }
    }

    #[test]
    fn nothing_in_live_rs_is_marked_as_unused_any_more() {
        let live_rs = include_str!("live.rs");
        assert!(!live_rs.contains("#![allow(dead_code)]"), "live_cmd.rs uses live.rs now, so the allow line must go");
    }

    #[test]
    fn live_start_uses_the_gemini_key_the_live_prompt_and_both_models() {
        let whole = include_str!("live_cmd.rs");
        let source = &whole[..whole.find("#[cfg(test)]").expect("test module")];
        let start = source.find("pub async fn live_start").expect("live_start must exist");
        let end = source[start..].find("pub fn live_audio(").map(|i| start + i).expect("live_audio must follow live_start");
        let command = &source[start..end];
        assert!(command.contains("load_secret_cached(KEYCHAIN_SERVICE, GEMINI_ACCOUNT)"), "{command}");
        assert!(command.contains("live::LIVE_PROMPT"), "{command}");
        assert!(command.contains("live::DEFAULT_MODEL") && command.contains("live::FALLBACK_MODEL"), "{command}");
        assert!(command.contains("sessions.finish("), "a conversation that ends must free its slot: {command}");
    }

    // ----- p158: the key in a cut message, and Stop while the service never pauses -----

    /// An error message that puts the key across the 300 characters an error is cut to.
    fn echo_at_the_cut() -> Value {
        json!({ "error": { "message": format!("{}{KEY}", "x".repeat(280)) } })
    }

    #[test]
    fn a_key_echoed_where_an_error_is_cut_does_not_reach_the_page() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                next_json(&mut ws).await;
                say(&mut ws, ok_setup()).await;
                say(&mut ws, echo_at_the_cut()).await;
                ws.send(close(1000, "")).await.unwrap();
                while ws.next().await.is_some() {}
            })
            .await;
            let (ws, _) = open(move |_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap();
            let (_tx, rx) = mpsc::channel(4);
            let mut seen = Vec::new();
            pump(ws, rx, KEY, &mut |view| seen.push(view)).await;
            let message = seen.iter().find_map(|v| match v {
                LiveView::Error { message } => Some(message.clone()),
                _ => None,
            });
            let message = message.expect("the page is told about the error");
            assert!(!message.contains(&KEY[..10]), "part of the key reached the page: {message}");
            assert!(message.contains("[key]"), "{message}");
        });
    }

    #[test]
    fn a_key_echoed_where_a_refused_setup_is_cut_does_not_reach_the_page() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                next_json(&mut ws).await;
                say(&mut ws, echo_at_the_cut()).await;
                while ws.next().await.is_some() {}
            })
            .await;
            let err = open(move |_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_secs(5)).await.unwrap_err();
            assert!(!err.contains(&KEY[..10]), "part of the key reached the page: {err}");
        });
    }

    /// A service that never pauses: every read finds more to hand over, on every machine, until the stored bytes run out.
    struct NeverPauses {
        bytes: Vec<u8>,
        at: usize,
    }

    impl tokio::io::AsyncRead for NeverPauses {
        fn poll_read(mut self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>, buf: &mut tokio::io::ReadBuf<'_>) -> std::task::Poll<std::io::Result<()>> {
            let n = buf.remaining().min(self.bytes.len() - self.at);
            let from = self.at;
            buf.put_slice(&self.bytes[from..from + n]);
            self.at += n;
            std::task::Poll::Ready(Ok(()))
        }
    }

    impl tokio::io::AsyncWrite for NeverPauses {
        fn poll_write(self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>, buf: &[u8]) -> std::task::Poll<std::io::Result<usize>> {
            std::task::Poll::Ready(Ok(buf.len()))
        }
        fn poll_flush(self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>) -> std::task::Poll<std::io::Result<()>> {
            std::task::Poll::Ready(Ok(()))
        }
        fn poll_shutdown(self: std::pin::Pin<&mut Self>, _: &mut std::task::Context<'_>) -> std::task::Poll<std::io::Result<()>> {
            std::task::Poll::Ready(Ok(()))
        }
    }

    // A real socket pauses now and then, and how often differs between machines, so it cannot show this for certain.
    #[test]
    fn stop_ends_a_conversation_whose_service_never_pauses() {
        run(async {
            const MESSAGES: usize = 10_000;
            let text = json!({ "serverContent": { "turnComplete": true } }).to_string();
            // one unmasked text frame per message (the text is shorter than 126 bytes), then a normal close
            let mut frame = vec![0x81, text.len() as u8];
            frame.extend_from_slice(text.as_bytes());
            let mut bytes = frame.repeat(MESSAGES);
            bytes.extend_from_slice(&[0x88, 0x02, 0x03, 0xE8]);
            let role = tokio_tungstenite::tungstenite::protocol::Role::Client;
            let ws = WebSocketStream::from_raw_socket(NeverPauses { bytes, at: 0 }, role, None).await;

            let sessions = LiveSessions::new();
            let (_id, rx) = sessions.begin();
            let mut heard = 0;
            pump(ws, rx, KEY, &mut |view| {
                if view == LiveView::TurnComplete {
                    heard += 1;
                    if heard == 100 {
                        assert!(sessions.stop());
                    }
                }
            })
            .await;
            assert!((100..=102).contains(&heard), "{heard} messages were handled although Stop was pressed after 100");
        });
    }
}
