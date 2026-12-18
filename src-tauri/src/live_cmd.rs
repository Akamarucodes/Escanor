// Live voice, transport part (P123 batch b): the WebSocket to Google's Live API and the commands the page will call.
// live.rs (batch a) builds and reads the messages; this file opens the connection, sends setup, waits for setupComplete,
// then pumps audio out and events in until the conversation ends. The key stays here in Rust: it is read from the key
// file, put into the address, and removed from every text that leaves this file (errors, close reasons).
// The pump and the opening are generic over the stream, so the tests run them against a local WebSocket server.
// Tests are written before the code (red first).

use crate::live::{self, LiveEvent};
use std::future::Future;
use std::sync::atomic::AtomicU64;
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::mpsc;
use tokio_tungstenite::WebSocketStream;

/// How long the connection itself may take to open.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// How long Google may take to answer the setup message with setupComplete.
pub const SETUP_TIMEOUT: Duration = Duration::from_secs(15);

/// How many outgoing pieces may wait for the socket (about 25 s of microphone at 100 ms a piece).
pub const QUEUE_LEN: usize = 256;

/// What the page receives for each thing that happens in the conversation.
#[derive(Debug, Clone, PartialEq)]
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
    pub fn to_json(&self) -> String {
        unimplemented!()
    }

    /// The page-facing form of a service event; setupComplete is handled by `open`, so it has none.
    pub fn from_event(_event: LiveEvent) -> Option<LiveView> {
        unimplemented!()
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
    #[allow(dead_code)] // used by the implementation
    inner: Mutex<Option<Active>>,
    #[allow(dead_code)] // used by the implementation
    next: AtomicU64,
}

#[allow(dead_code)] // used by the implementation
struct Active {
    id: u64,
    tx: mpsc::Sender<Outgoing>,
}

impl LiveSessions {
    pub fn new() -> LiveSessions {
        LiveSessions { inner: Mutex::new(None), next: AtomicU64::new(1) }
    }

    /// Starts a new conversation slot. A conversation that was running is replaced: its receiver closes and its pump ends.
    pub fn begin(&self) -> (u64, mpsc::Receiver<Outgoing>) {
        unimplemented!()
    }

    /// Hands a message to the running conversation.
    pub fn send(&self, _message: Outgoing) -> Result<(), String> {
        unimplemented!()
    }

    /// Frees the slot, but only if it still belongs to conversation `id` (a newer one is left alone).
    pub fn finish(&self, _id: u64) {
        unimplemented!()
    }

    /// Asks the running conversation to end. False when none is running.
    pub fn stop(&self) -> bool {
        unimplemented!()
    }
}

/// Sends setup on a fresh connection and waits for setupComplete.
pub async fn handshake<S>(_ws: &mut WebSocketStream<S>, _setup: String, _key: &str, _wait: Duration) -> Result<(), String>
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    unimplemented!()
}

/// Connects (through `connect`, which gets the full address) and runs the handshake with each model in turn until one is
/// accepted. A connection that cannot be made is not retried with another model. Returns the open stream and the model used.
pub async fn open<S, C, Fut>(_connect: C, _key: &str, _models: &[&str], _prompt: &str, _wait: Duration) -> Result<(WebSocketStream<S>, String), String>
where
    S: AsyncRead + AsyncWrite + Unpin,
    C: Fn(String) -> Fut,
    Fut: Future<Output = Result<WebSocketStream<S>, String>>,
{
    unimplemented!()
}

/// Runs one open conversation: passes what the page sends to the service and what the service sends to `emit`,
/// until the conversation ends for any reason; the last thing emitted is always `Closed`.
pub async fn pump<S>(_ws: WebSocketStream<S>, _rx: mpsc::Receiver<Outgoing>, _key: &str, _emit: &mut dyn FnMut(LiveView))
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    unimplemented!()
}

/// The page sends a piece of the microphone (base64 of 16 kHz 16-bit PCM).
pub fn send_audio(_sessions: &LiveSessions, _pcm_base64: &str) -> Result<(), String> {
    unimplemented!()
}

/// The page says the microphone has stopped.
pub fn send_audio_end(_sessions: &LiveSessions) -> Result<(), String> {
    unimplemented!()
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
    fn open_gives_up_when_google_does_not_answer_the_setup() {
        run(async {
            let url = serve(1, |_, mut ws| async move {
                let _ = next_json(&mut ws).await;
                tokio::time::sleep(Duration::from_secs(3)).await;
            })
            .await;
            let started = std::time::Instant::now();
            let err = open(|_| local_connect(url.clone()), KEY, &[DEFAULT_MODEL], LIVE_PROMPT, Duration::from_millis(150)).await.err().expect("must fail");
            assert!(err.contains("did not answer"), "{err}");
            assert!(started.elapsed() < Duration::from_secs(2), "it waited too long: {:?}", started.elapsed());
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
}
