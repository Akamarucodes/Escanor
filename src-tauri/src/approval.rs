use std::collections::HashMap;
use std::sync::{mpsc, Mutex};

/// What the user decided for one tool call: no, yes this once, yes for the rest of this chat, or yes for good (a folder to analyse).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    Deny,
    Once,
    Chat,
    Always,
}

impl From<bool> for Decision {
    fn from(allow: bool) -> Self {
        if allow {
            Decision::Once
        } else {
            Decision::Deny
        }
    }
}

impl Decision {
    /// The decision for the answer the page sends: `allow` and, when Allow was pressed, the scope that button stands for
    /// ("chat" for Allow for this chat, "always" for Always allow). A scope that is not known is a denial, never a yes.
    pub fn from_answer(allow: bool, scope: Option<&str>) -> Decision {
        if !allow {
            return Decision::Deny;
        }
        match scope {
            None | Some("once") => Decision::Once,
            Some("chat") => Decision::Chat,
            Some("always") => Decision::Always,
            Some(_) => Decision::Deny,
        }
    }
}

/// Pending answers for tool calls that need the user's approval, keyed by tool call id.
#[derive(Default)]
pub struct Approvals {
    pending: Mutex<HashMap<String, mpsc::Sender<Decision>>>,
}

impl Approvals {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers a pending approval under `id` and returns the receiver the caller waits on.
    pub fn request(&self, id: &str) -> mpsc::Receiver<Decision> {
        let (tx, rx) = mpsc::channel();
        self.pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id.to_string(), tx);
        rx
    }

    /// Delivers the user's answer. Returns false if nobody is waiting under `id` (unknown, already answered, or gone).
    pub fn resolve(&self, id: &str, decision: impl Into<Decision>) -> bool {
        let sender = self.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
        match sender {
            Some(tx) => tx.send(decision.into()).is_ok(),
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
        assert_eq!(rx.recv_timeout(WAIT), Ok(Decision::Once));
    }

    #[test]
    fn delivers_a_deny_answer_to_the_waiting_request() {
        let a = Approvals::new();
        let rx = a.request("call_1");
        assert!(a.resolve("call_1", false));
        assert_eq!(rx.recv_timeout(WAIT), Ok(Decision::Deny));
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
        assert_eq!(rx_x.recv_timeout(WAIT), Ok(Decision::Once));
        assert_eq!(rx_y.recv_timeout(WAIT), Ok(Decision::Deny));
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

    #[test]
    fn delivers_a_chat_answer_to_the_waiting_request() {
        let a = Approvals::new();
        let rx = a.request("call_1");
        assert!(a.resolve("call_1", Decision::Chat));
        assert_eq!(rx.recv_timeout(WAIT), Ok(Decision::Chat));
    }

    #[test]
    fn delivers_an_always_answer_to_the_waiting_request() {
        let a = Approvals::new();
        let rx = a.request("call_1");
        assert!(a.resolve("call_1", Decision::Always));
        assert_eq!(rx.recv_timeout(WAIT), Ok(Decision::Always));
    }

    #[test]
    fn a_plain_yes_or_no_is_once_or_deny() {
        assert_eq!(Decision::from(true), Decision::Once);
        assert_eq!(Decision::from(false), Decision::Deny);
    }

    #[test]
    fn the_answer_of_the_page_becomes_a_decision() {
        assert_eq!(Decision::from_answer(true, None), Decision::Once);
        assert_eq!(Decision::from_answer(true, Some("once")), Decision::Once);
        assert_eq!(Decision::from_answer(true, Some("chat")), Decision::Chat);
        assert_eq!(Decision::from_answer(true, Some("always")), Decision::Always);
        assert_eq!(Decision::from_answer(false, None), Decision::Deny);
        assert_eq!(Decision::from_answer(false, Some("always")), Decision::Deny);
        assert_eq!(Decision::from_answer(false, Some("chat")), Decision::Deny);
    }

    #[test]
    fn a_scope_that_is_not_known_is_never_a_yes() {
        for scope in ["forever", "Chat", "Always", "ALWAYS", "", " chat", "chat ", " always", "always ", "all", "for good"] {
            assert_eq!(Decision::from_answer(true, Some(scope)), Decision::Deny, "scope {scope:?}");
        }
    }
}
