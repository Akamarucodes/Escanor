use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;

type R<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// A picture the user attached, as the page shrank it. Kept with the message it came with (P204).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredImage {
    pub name: String,
    #[serde(rename = "dataUrl")]
    pub data_url: String,
}

/// The page puts at most this many pictures on one message and shrinks each to at most this many characters (src/attach.js).
pub const MAX_MESSAGE_PICTURES: usize = 2;
pub const MAX_PICTURE_CHARS: usize = 700_000;
const PICTURE_STARTS: [&str; 4] = ["data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,", "data:image/gif;base64,"];

/// Whether this is a picture as the page makes one: the data itself (never an address to fetch), of a picture type, not too big.
fn is_picture(url: &str) -> bool {
    url.len() <= MAX_PICTURE_CHARS && PICTURE_STARTS.iter().any(|start| url.starts_with(start))
}

/// One chat message, in the same shape src/main.js uses: r is "u" (user) or "b" (bot).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredMessage {
    pub r: String,
    pub t: String,
    pub steps: Vec<String>,
    pub ev: Option<serde_json::Value>,
    /// Only on a message of the user. Absent in the JSON when there is none, so the page sees the same shape as before.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub imgs: Vec<StoredImage>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredChat {
    pub id: i64,
    pub title: String,
    pub msgs: Vec<StoredMessage>,
    /// When a message was last written in the chat, in milliseconds (P234); absent for a chat not written in since times were kept.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AppState {
    pub chats: Vec<StoredChat>,
    pub open: Vec<i64>,
    pub active: Option<i64>,
}

/// A finished REA analysis kept for the Skills map: the evidence card exactly as the chat showed it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredAnalysis {
    pub id: i64,
    pub name: String,
    pub folder: String,
    pub card: serde_json::Value,
    pub created_ms: i64,
}

/// One tool call that reached the user's Allow/Deny prompt. The log is append-only: nothing in the app edits or removes entries.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredAction {
    pub id: i64,
    pub tool: String,
    pub detail: String,
    pub outcome: String,
    pub error: Option<String>,
    pub created_ms: i64,
    /// How the call was decided: "asked" (an Allow card was shown and answered), "grant" (an Allow for this chat covered it, no card) or "always" (a folder allowed for good covered it, no card).
    pub decision: String,
}

pub const ACTION_DECISIONS: [&str; 3] = ["asked", "grant", "always"];
const ACTION_OUTCOMES: [&str; 3] = ["denied", "ran", "failed"];
pub const MAX_ACTION_DETAIL_CHARS: usize = 500;
pub const MAX_ACTION_ERROR_CHARS: usize = 300;

/// One thing Escanor was told to remember about the user. Facts go into the system prompt, so they stay short.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StoredFact {
    pub id: i64,
    pub text: String,
    pub created_ms: i64,
}

pub const MAX_FACT_CHARS: usize = 300;

/// A folder the user allowed for good ("Always allow"): the tool and the folder's canonical path. Only that exact folder, never one inside or around it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AlwaysGrant {
    pub id: i64,
    pub tool: String,
    pub folder: String,
    pub created_ms: i64,
}

/// The tools a folder can be allowed for good: analysing a folder.
pub const ALWAYS_TOOLS: [&str; 1] = ["analyze_javascript_application"];
pub const MAX_ALWAYS_FOLDER_CHARS: usize = 1000;

/// Every tool, in the order Settings > Permissions lists them. Any of them can be set to Blocked.
pub const BLOCKABLE_TOOLS: [&str; 7] = [
    crate::agent::TOOL_NAME,
    crate::agent::WRITE_FILE,
    crate::agent::READ_FILE,
    crate::agent::READ_EVIDENCE,
    crate::agent::RUN_TESTS,
    crate::agent::REMEMBER,
    crate::agent::FORGET,
];

/// One row of Settings > Permissions: a tool and whether it is Blocked (refused before any card is shown).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ToolPermission {
    pub tool: String,
    pub blocked: bool,
}

/// What Settings > Permissions shows: the folders allowed for good and the state of every tool.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Permissions {
    pub grants: Vec<AlwaysGrant>,
    pub tools: Vec<ToolPermission>,
}

/// The database layout this app knows. Stored in the file's `user_version`. A file with a higher number is refused.
pub const SCHEMA_VERSION: i64 = 6;

/// The time now in milliseconds since 1970, as SQLite works it out.
const NOW_MS: &str = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";

pub struct Store {
    conn: Connection,
}

impl Store {
    #[cfg(test)] // the tests use an in-memory database; the app opens a file
    pub fn open_in_memory() -> R<Store> {
        Store::init(Connection::open_in_memory().map_err(err)?)
    }

    pub fn open_file(path: &Path) -> R<Store> {
        Store::init(Connection::open(path).map_err(err)?)
    }

    fn init(conn: Connection) -> R<Store> {
        let found: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(err)?;
        if found > SCHEMA_VERSION {
            return Err(format!(
                "this database was made by a newer version of Escanor (schema {found}, this app knows {SCHEMA_VERSION}); update the app instead of opening it with this one"
            ));
        }
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA secure_delete = ON;
             CREATE TABLE IF NOT EXISTS chats (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 title TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS messages (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 chat_id INTEGER NOT NULL REFERENCES chats(id),
                 role TEXT NOT NULL,
                 text TEXT NOT NULL,
                 steps TEXT NOT NULL,
                 ev TEXT
             );
             CREATE TABLE IF NOT EXISTS meta (
                 key TEXT PRIMARY KEY,
                 value TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS analyses (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 name TEXT NOT NULL,
                 folder TEXT NOT NULL,
                 card TEXT NOT NULL,
                 created_ms INTEGER NOT NULL
             );",
        )
        .map_err(err)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS facts (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 text TEXT NOT NULL UNIQUE,
                 created_ms INTEGER NOT NULL
             );",
        )
        .map_err(err)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS actions (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 tool TEXT NOT NULL,
                 detail TEXT NOT NULL,
                 outcome TEXT NOT NULL,
                 error TEXT,
                 created_ms INTEGER NOT NULL
             );",
        )
        .map_err(err)?;
        // Every table above is created only if missing, so one pass brings any older file up to version 1.
        // A later change to a table goes in as a numbered step before this stamp, never as an edit to the statements above.
        // Step 2 (p98): the log records how each call was decided. Older rows were all answered on a card, so they read "asked".
        // The column is looked for first, so a file that has it but still says version 1 (a stop between the two statements) opens.
        let has_decision: i64 = conn
            .query_row("SELECT count(*) FROM pragma_table_info('actions') WHERE name = 'decision'", [], |r| r.get(0))
            .map_err(err)?;
        if has_decision == 0 {
            conn.execute_batch("ALTER TABLE actions ADD COLUMN decision TEXT NOT NULL DEFAULT 'asked';").map_err(err)?;
        }
        // Step 5 (p204): the pictures of a message are kept with it. Older rows have none: their pictures were never saved.
        let has_imgs: i64 = conn
            .query_row("SELECT count(*) FROM pragma_table_info('messages') WHERE name = 'imgs'", [], |r| r.get(0))
            .map_err(err)?;
        if has_imgs == 0 {
            conn.execute_batch("ALTER TABLE messages ADD COLUMN imgs TEXT;").map_err(err)?;
        }
        // Step 3 (p100): folders the user allowed for good. The table is created only if missing, so a file that has it but still says version 2 opens.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS always_grants (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 tool TEXT NOT NULL,
                 folder TEXT NOT NULL,
                 created_ms INTEGER NOT NULL,
                 UNIQUE (tool, folder)
             );",
        )
        .map_err(err)?;
        // Step 4 (p101): tools the user set to Blocked in Settings > Permissions. Only blocked tools have a row, so a tool without one asks as before.
        // The table is created only if missing, so a file that has it but still says version 3 opens.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS tool_modes (
                 tool TEXT PRIMARY KEY,
                 mode TEXT NOT NULL
             );",
        )
        .map_err(err)?;
        // Step 6 (p234): a chat keeps when it was last written in. Older chats have no time: none was saved.
        // The database itself stamps it when a message is stored, so the message and the time are one write, for replace_last too.
        let has_used: i64 = conn
            .query_row("SELECT count(*) FROM pragma_table_info('chats') WHERE name = 'used_ms'", [], |r| r.get(0))
            .map_err(err)?;
        if has_used == 0 {
            conn.execute_batch("ALTER TABLE chats ADD COLUMN used_ms INTEGER;").map_err(err)?;
        }
        conn.execute_batch(&format!(
            "CREATE TRIGGER IF NOT EXISTS messages_used AFTER INSERT ON messages BEGIN
                 UPDATE chats SET used_ms = {NOW_MS} WHERE id = NEW.chat_id;
             END;"
        ))
        .map_err(err)?;
        conn.execute_batch(&format!("PRAGMA user_version = {SCHEMA_VERSION};")).map_err(err)?;
        Ok(Store { conn })
    }

    pub fn create_chat(&self, title: &str) -> R<i64> {
        self.conn
            .execute(&format!("INSERT INTO chats (title, used_ms) VALUES (?1, {NOW_MS})"), params![title])
            .map_err(err)?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn rename_chat(&self, id: i64, title: &str) -> R<()> {
        self.conn
            .execute("UPDATE chats SET title = ?1 WHERE id = ?2", params![title, id])
            .map_err(err)?;
        Ok(())
    }

    pub fn add_message(&self, chat_id: i64, msg: &StoredMessage) -> R<()> {
        let steps = serde_json::to_string(&msg.steps).map_err(err)?;
        let ev = match &msg.ev {
            Some(v) => Some(serde_json::to_string(v).map_err(err)?),
            None => None,
        };
        let pictures: Vec<&StoredImage> = msg.imgs.iter().filter(|p| msg.r == "u" && is_picture(&p.data_url)).take(MAX_MESSAGE_PICTURES).collect();
        let imgs = if pictures.is_empty() { None } else { Some(serde_json::to_string(&pictures).map_err(err)?) };
        self.conn
            .execute(
                "INSERT INTO messages (chat_id, role, text, steps, ev, imgs) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![chat_id, msg.r, msg.t, steps, ev, imgs],
            )
            .map_err(err)?;
        Ok(())
    }

    /// Puts `msg` in the place of the end of a chat, for Retry and Edit (P181).
    /// A reply takes the place of everything after the chat's last question; a question takes the place of that question and
    /// everything after it. Nothing changes when the stored chat does not end with `question` (an earlier save failed, say),
    /// when it does not hold `count` messages, the number the page knows of (P195: the question's text alone cannot show that
    /// the save of a repeated question failed), or when a reply would take the place of more than one (Live can leave several).
    /// One transaction: when the new message cannot be written, the old ones stay.
    pub fn replace_last(&self, chat_id: i64, question: &str, msg: &StoredMessage, count: usize) -> R<()> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        let mut find = self.conn.prepare("SELECT id, text FROM messages WHERE chat_id = ?1 AND role = 'u' ORDER BY id DESC LIMIT 1").map_err(err)?;
        let mut rows = find.query(params![chat_id]).map_err(err)?;
        let id: i64 = match rows.next().map_err(err)? {
            Some(row) if row.get::<_, String>(1).map_err(err)? == question => row.get(0).map_err(err)?,
            _ => return Err("the saved chat does not end with this question, so nothing was changed".to_string()),
        };
        let count_of = |from: i64| -> R<i64> {
            self.conn.query_row("SELECT COUNT(*) FROM messages WHERE chat_id = ?1 AND id >= ?2", params![chat_id, from], |r| r.get(0)).map_err(err)
        };
        if usize::try_from(count_of(i64::MIN)?) != Ok(count) {
            return Err("the saved chat does not match the one on screen, so nothing was changed".to_string());
        }
        if msg.r != "u" && count_of(id + 1)? > 1 {
            return Err("more than one reply follows this question, so nothing was changed".to_string());
        }
        let first_gone = if msg.r == "u" { id } else { id + 1 };
        self.conn.execute("DELETE FROM messages WHERE chat_id = ?1 AND id >= ?2", params![chat_id, first_gone]).map_err(err)?;
        self.add_message(chat_id, msg)?;
        drop(rows);
        drop(find);
        tx.commit().map_err(err)
    }

    /// Adds the chats of a backup as new chats (P231). Nothing saved is changed.
    /// One transaction: when a message cannot be saved, nothing is added. The first of the list gets the highest id, because the newest is shown first.
    pub fn add_chats(&self, chats: &[StoredChat]) -> R<()> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        for chat in chats.iter().rev() {
            let id = self.create_chat(&chat.title)?;
            for msg in &chat.msgs {
                self.add_message(id, msg)?;
            }
            // The database stamps the chat with "now" for each message (P234); a restored chat keeps the file's time, or none.
            self.set_used_ms(id, chat.at)?;
        }
        tx.commit().map_err(err)
    }

    /// Sets when a chat was last written in (P234), or that no time is known.
    pub fn set_used_ms(&self, id: i64, at: Option<i64>) -> R<()> {
        self.conn.execute("UPDATE chats SET used_ms = ?1 WHERE id = ?2", params![at, id]).map(|_| ()).map_err(err)
    }

    /// Tests only: from now on a message holding `text` cannot be saved.
    #[cfg(test)]
    pub fn fail_messages_holding(&self, text: &str) {
        self.conn
            .execute_batch(&format!("CREATE TRIGGER fail_msg BEFORE INSERT ON messages WHEN instr(NEW.text, '{text}') > 0 BEGIN SELECT RAISE(ABORT, 'no'); END;"))
            .unwrap();
    }

    /// Deletes one chat with all its messages and removes it from the saved open tabs.
    /// Returns false (and changes nothing) when no chat has this id. Facts and analyses are never touched.
    /// One transaction: when any step fails, the chat, its messages and the tabs all stay as they were, so the error is true.
    pub fn delete_chat(&self, id: i64) -> R<bool> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        tx.execute("DELETE FROM messages WHERE chat_id = ?1", params![id]).map_err(err)?;
        let removed = tx.execute("DELETE FROM chats WHERE id = ?1", params![id]).map_err(err)?;
        if removed == 0 {
            return Ok(false);
        }
        if self.meta_get("open")?.is_some() {
            let (mut open, active) = self.read_tabs()?;
            open.retain(|t| *t != id);
            let active = if active == Some(id) { None } else { active };
            self.write_tabs(&open, active)?;
        }
        tx.commit().map_err(err)?;
        Ok(true)
    }

    pub fn set_tabs(&self, open: &[i64], active: Option<i64>) -> R<()> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        self.write_tabs(open, active)?;
        tx.commit().map_err(err)
    }

    /// The two tab values. The caller holds the transaction.
    fn write_tabs(&self, open: &[i64], active: Option<i64>) -> R<()> {
        self.meta_set("open", &serde_json::to_string(open).map_err(err)?)?;
        self.meta_set("active", &serde_json::to_string(&active).map_err(err)?)
    }

    /// The open tabs and the active chat; a value that is missing or cannot be read counts as none.
    fn read_tabs(&self) -> R<(Vec<i64>, Option<i64>)> {
        let open = self.meta_get("open")?.and_then(|s| read_json("the list of open tabs", &s)).unwrap_or_default();
        let active = self.meta_get("active")?.and_then(|s| read_json::<Option<i64>>("the active chat", &s)).flatten();
        Ok((open, active))
    }

    fn meta_set(&self, key: &str, value: &str) -> R<()> {
        self.conn
            .execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map_err(err)?;
        Ok(())
    }

    fn meta_get(&self, key: &str) -> R<Option<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT value FROM meta WHERE key = ?1")
            .map_err(err)?;
        let mut rows = stmt.query(params![key]).map_err(err)?;
        match rows.next().map_err(err)? {
            Some(row) => Ok(Some(row.get::<_, String>(0).map_err(err)?)),
            None => Ok(None),
        }
    }

    /// The voice id saved by the user, if any (it may be stale: callers use `tts::voice_or_default`).
    #[allow(dead_code)] // used by the speak command in the next step
    pub fn saved_voice(&self) -> R<Option<String>> {
        self.meta_get("voice")
    }

    /// Saves the chosen voice; only ids listed in `tts::VOICES` are accepted.
    #[allow(dead_code)] // used by the voice picker command in the next step
    pub fn set_voice(&self, id: &str) -> R<()> {
        if crate::tts::find_voice(id).is_none() {
            return Err(format!("unknown voice: {id}"));
        }
        self.meta_set("voice", id)
    }

    /// The provider id saved by the user, if any (it may be stale: callers use `provider::provider_or_default`).
    pub fn saved_provider(&self) -> R<Option<String>> {
        self.meta_get("provider")
    }

    /// Saves the chosen provider; only ids listed in `provider::PROVIDERS` are accepted.
    pub fn set_provider(&self, id: &str) -> R<()> {
        crate::provider::provider_by_id(id)?;
        self.meta_set("provider", id)
    }

    /// Whether the app recorded that a key is saved for `account` (`None` = never recorded). Asking this does not read a key file.
    /// The answer lives under `key_file_saved_`; an answer recorded under the older name `key_saved_` was about the Keychain and is ignored.
    pub fn key_saved_flag(&self, account: &str) -> R<Option<bool>> {
        Ok(match self.meta_get(&format!("key_file_saved_{account}"))?.as_deref() {
            Some("1") => Some(true),
            Some("0") => Some(false),
            _ => None,
        })
    }

    /// Records whether a key is saved for `account`.
    pub fn set_key_saved_flag(&self, account: &str, saved: bool) -> R<()> {
        self.meta_set(&format!("key_file_saved_{account}"), if saved { "1" } else { "0" })
    }

    /// The Anthropic workspace ID the user saved in Settings, if any (an empty value counts as none).
    pub fn workspace_id(&self) -> R<Option<String>> {
        Ok(self.meta_get("anthropic_workspace_id")?.filter(|v| !v.is_empty()))
    }

    /// Saves the workspace ID after `provider::clean_workspace_id` has checked it; an empty value clears it.
    pub fn set_workspace_id(&self, raw: &str) -> R<()> {
        let id = crate::provider::clean_workspace_id(raw)?;
        self.meta_set("anthropic_workspace_id", id.as_deref().unwrap_or(""))
    }

    /// Whether Escanor addresses the user as "master" (Settings switch). Off unless the user switched it on: only a saved "1" means on.
    /// How the user asked to be answered (P274); "" when nothing is saved.
    pub fn instructions(&self) -> R<String> {
        Ok(self.meta_get("instructions")?.unwrap_or_default())
    }

    /// Saves it, cleaned; an empty text clears it.
    pub fn set_instructions(&self, raw: &str) -> R<()> {
        self.meta_set("instructions", &crate::chat::clean_instructions(raw))
    }

    pub fn call_master(&self) -> R<bool> {
        Ok(self.meta_get("call_master")?.as_deref() == Some("1"))
    }

    /// Saves the "master" switch.
    pub fn set_call_master(&self, on: bool) -> R<()> {
        self.meta_set("call_master", if on { "1" } else { "0" })
    }

    pub fn add_analysis(&self, name: &str, folder: &str, card: &serde_json::Value, created_ms: i64) -> R<i64> {
        let text = serde_json::to_string(card).map_err(err)?;
        self.conn
            .execute(
                "INSERT INTO analyses (name, folder, card, created_ms) VALUES (?1, ?2, ?3, ?4)",
                params![name, folder, text, created_ms],
            )
            .map_err(err)?;
        Ok(self.conn.last_insert_rowid())
    }

    /// The card of the saved analysis `id`, or None when there is no such analysis.
    fn analysis_card(&self, id: i64) -> R<Option<serde_json::Value>> {
        let mut stmt = self.conn.prepare("SELECT card FROM analyses WHERE id = ?1").map_err(err)?;
        let mut rows = stmt.query(params![id]).map_err(err)?;
        match rows.next().map_err(err)? {
            Some(row) => {
                let text: String = row.get(0).map_err(err)?;
                // A card that cannot be read names no evidence file, and its row can still be deleted.
                Ok(Some(read_json("a saved analysis card", &text).unwrap_or(serde_json::Value::Null)))
            }
            None => Ok(None),
        }
    }

    /// Deletes the row of the saved analysis `id`; false when there was none.
    fn delete_analysis_row(&self, id: i64) -> R<bool> {
        let changed = self.conn.execute("DELETE FROM analyses WHERE id = ?1", params![id]).map_err(err)?;
        Ok(changed > 0)
    }

    pub fn list_analyses(&self) -> R<Vec<StoredAnalysis>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name, folder, card, created_ms FROM analyses ORDER BY created_ms DESC, id DESC")
            .map_err(err)?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, i64>(4)?,
                ))
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            let (id, name, folder, card, created_ms) = row.map_err(err)?;
            let card = read_json("a saved analysis card", &card)
                .unwrap_or_else(|| serde_json::json!({"rows": [["Saved card", "could not be read"]]}));
            out.push(StoredAnalysis { id, name, folder, card, created_ms });
        }
        Ok(out)
    }

    /// Appends one entry to the action log. Text is cut to the limits by characters; an unknown outcome or a blank tool is refused.
    #[cfg(test)] // the app records every call with how it was decided; the tests use this shorter form
    pub fn add_action(&self, tool: &str, detail: &str, outcome: &str, error: Option<&str>, created_ms: i64) -> R<i64> {
        self.add_action_decided(tool, detail, outcome, error, "asked", created_ms)
    }

    /// Like `add_action`, and records how the call was decided ("asked" or "grant").
    pub fn add_action_decided(&self, tool: &str, detail: &str, outcome: &str, error: Option<&str>, decision: &str, created_ms: i64) -> R<i64> {
        let tool = tool.trim();
        if tool.is_empty() {
            return Err("an action needs a tool name".to_string());
        }
        if !ACTION_OUTCOMES.contains(&outcome) {
            return Err(format!("unknown action outcome: {outcome}"));
        }
        if !ACTION_DECISIONS.contains(&decision) {
            return Err(format!("unknown action decision: {decision}"));
        }
        let detail: String = detail.chars().take(MAX_ACTION_DETAIL_CHARS).collect();
        let error: Option<String> = error.map(|e| e.chars().take(MAX_ACTION_ERROR_CHARS).collect());
        self.conn
            .execute(
                "INSERT INTO actions (tool, detail, outcome, error, created_ms, decision) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![tool, detail, outcome, error, created_ms, decision],
            )
            .map_err(err)?;
        Ok(self.conn.last_insert_rowid())
    }

    /// Saves a folder the user allowed for good. Only a tool in `ALWAYS_TOOLS` and a plain absolute path are accepted; allowing the same folder
    /// twice keeps one row and returns its id.
    pub fn add_always_grant(&self, tool: &str, folder: &str, created_ms: i64) -> R<i64> {
        if !ALWAYS_TOOLS.contains(&tool) {
            return Err(format!("{tool} cannot be allowed for good"));
        }
        if !folder.starts_with('/') || folder.chars().count() > MAX_ALWAYS_FOLDER_CHARS || folder.chars().any(|c| c.is_control()) {
            return Err("only the full path of a folder can be allowed for good".to_string());
        }
        self.conn
            .execute("INSERT OR IGNORE INTO always_grants (tool, folder, created_ms) VALUES (?1, ?2, ?3)", params![tool, folder, created_ms])
            .map_err(err)?;
        self.conn
            .query_row("SELECT id FROM always_grants WHERE tool = ?1 AND folder = ?2", params![tool, folder], |r| r.get(0))
            .map_err(err)
    }

    /// True when exactly this folder (the canonical path the app passes) was allowed for good for `tool`.
    pub fn has_always_grant(&self, tool: &str, folder: &str) -> R<bool> {
        let n: i64 = self
            .conn
            .query_row("SELECT count(*) FROM always_grants WHERE tool = ?1 AND folder = ?2", params![tool, folder], |r| r.get(0))
            .map_err(err)?;
        Ok(n > 0)
    }

    /// Every saved grant, newest first.
    pub fn list_always_grants(&self) -> R<Vec<AlwaysGrant>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, tool, folder, created_ms FROM always_grants ORDER BY created_ms DESC, id DESC")
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| Ok(AlwaysGrant { id: r.get(0)?, tool: r.get(1)?, folder: r.get(2)?, created_ms: r.get(3)? }))
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        Ok(out)
    }

    /// Takes one saved grant back. False when no grant has this id.
    pub fn remove_always_grant(&self, id: i64) -> R<bool> {
        let n = self.conn.execute("DELETE FROM always_grants WHERE id = ?1", params![id]).map_err(err)?;
        Ok(n > 0)
    }

    /// Sets a tool to Blocked (true) or back to asking (false). Only the tools in `BLOCKABLE_TOOLS` are accepted.
    pub fn set_tool_blocked(&self, tool: &str, blocked: bool) -> R<()> {
        if !BLOCKABLE_TOOLS.contains(&tool) {
            return Err(format!("{tool:?} is not a tool Escanor has"));
        }
        if blocked {
            self.conn.execute("INSERT OR REPLACE INTO tool_modes (tool, mode) VALUES (?1, 'blocked')", params![tool]).map_err(err)?;
        } else {
            self.conn.execute("DELETE FROM tool_modes WHERE tool = ?1", params![tool]).map_err(err)?;
        }
        Ok(())
    }

    /// True when the tool is set to Blocked.
    pub fn is_tool_blocked(&self, tool: &str) -> R<bool> {
        let n: i64 = self
            .conn
            .query_row("SELECT count(*) FROM tool_modes WHERE tool = ?1 AND mode = 'blocked'", params![tool], |r| r.get(0))
            .map_err(err)?;
        Ok(n > 0)
    }

    /// Everything Settings > Permissions shows.
    pub fn permissions(&self) -> R<Permissions> {
        let mut tools = Vec::new();
        for tool in BLOCKABLE_TOOLS {
            tools.push(ToolPermission { tool: tool.to_string(), blocked: self.is_tool_blocked(tool)? });
        }
        Ok(Permissions { grants: self.list_always_grants()?, tools })
    }

    /// The newest `limit` log entries, newest first.
    pub fn list_actions(&self, limit: i64) -> R<Vec<StoredAction>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, tool, detail, outcome, error, created_ms, decision FROM actions ORDER BY created_ms DESC, id DESC LIMIT ?1")
            .map_err(err)?;
        let rows = stmt
            .query_map(params![limit], |row| {
                Ok(StoredAction {
                    id: row.get(0)?,
                    tool: row.get(1)?,
                    detail: row.get(2)?,
                    outcome: row.get(3)?,
                    error: row.get(4)?,
                    created_ms: row.get(5)?,
                    decision: row.get(6)?,
                })
            })
            .map_err(err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(err)
    }

    pub fn add_fact(&self, text: &str, created_ms: i64) -> R<i64> {
        let text = text.trim();
        if text.is_empty() {
            return Err("a fact cannot be empty".to_string());
        }
        if text.chars().count() > MAX_FACT_CHARS {
            return Err(format!("a fact can be at most {MAX_FACT_CHARS} characters"));
        }
        self.conn
            .execute(
                "INSERT OR IGNORE INTO facts (text, created_ms) VALUES (?1, ?2)",
                params![text, created_ms],
            )
            .map_err(err)?;
        self.conn
            .query_row("SELECT id FROM facts WHERE text = ?1", params![text], |row| row.get::<_, i64>(0))
            .map_err(err)
    }

    pub fn list_facts(&self) -> R<Vec<StoredFact>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, text, created_ms FROM facts ORDER BY created_ms ASC, id ASC")
            .map_err(err)?;
        let rows = stmt
            .query_map([], |row| Ok(StoredFact { id: row.get(0)?, text: row.get(1)?, created_ms: row.get(2)? }))
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        Ok(out)
    }

    pub fn delete_fact(&self, id: i64) -> R<bool> {
        let changed = self.conn.execute("DELETE FROM facts WHERE id = ?1", params![id]).map_err(err)?;
        Ok(changed > 0)
    }

    /// Removes the fact whose text matches `text`, ignoring differences in whitespace (the prompt shows facts with whitespace collapsed).
    /// Returns false when no fact matches. If two facts match, the oldest is removed.
    pub fn forget_fact_by_text(&self, text: &str) -> R<bool> {
        let wanted = text.split_whitespace().collect::<Vec<_>>().join(" ");
        if wanted.is_empty() {
            return Err("the text of the fact to forget cannot be empty".to_string());
        }
        for fact in self.list_facts()? {
            if fact.text.split_whitespace().collect::<Vec<_>>().join(" ") == wanted {
                return self.delete_fact(fact.id);
            }
        }
        Ok(false)
    }

    pub fn load_state(&self) -> R<AppState> {
        let (open, active) = self.read_tabs()?;
        let heads: Vec<(i64, String, Option<i64>)> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id, title, used_ms FROM chats ORDER BY id DESC")
                .map_err(err)?;
            let rows = stmt
                .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<i64>>(2)?)))
                .map_err(err)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(err)?
        };
        let mut chats = Vec::new();
        for (id, title, at) in heads {
            let mut stmt = self
                .conn
                .prepare("SELECT role, text, steps, ev, imgs FROM messages WHERE chat_id = ?1 ORDER BY id ASC")
                .map_err(err)?;
            let rows = stmt
                .query_map(params![id], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, Option<String>>(4)?,
                    ))
                })
                .map_err(err)?;
            let mut msgs = Vec::new();
            for row in rows {
                let (r, t, steps, ev, imgs) = row.map_err(err)?;
                let steps: Vec<String> = read_json("the steps of a message", &steps).unwrap_or_default();
                let ev = ev.and_then(|s| read_json::<serde_json::Value>("the evidence card of a message", &s));
                let imgs = imgs.and_then(|s| read_json::<Vec<StoredImage>>("the pictures of a message", &s)).unwrap_or_default();
                msgs.push(StoredMessage { r, t, steps, ev, imgs });
            }
            chats.push(StoredChat { id, title, msgs, at });
        }
        Ok(AppState { chats, open, active })
    }
}

/// A stored JSON value, or None (with a line on stderr) when it cannot be read: one damaged value must not take every
/// chat or analysis with it (P180). Reading changes nothing in the file.
fn read_json<T: serde::de::DeserializeOwned>(what: &str, text: &str) -> Option<T> {
    serde_json::from_str(text).map_err(|e| eprintln!("escanor: {what} could not be read: {e}")).ok()
}

fn locked(s: &Mutex<Store>) -> R<std::sync::MutexGuard<'_, Store>> {
    s.lock().map_err(err)
}

/// Saves a finished analysis for the Skills map. A failure (for example a poisoned lock) is returned, never a panic.
pub fn save_analysis(store: &Mutex<Store>, analysis: &crate::agent::NewAnalysis, created_ms: i64) -> R<i64> {
    locked(store)?.add_analysis(&analysis.name, &analysis.folder, &analysis.card, created_ms)
}

/// Saves one decided tool call to the action log. A failure (for example a poisoned lock) is returned, never a panic.
pub fn save_action(store: &Mutex<Store>, action: &crate::agent::NewAction, created_ms: i64) -> R<i64> {
    locked(store)?.add_action_decided(&action.tool, &action.detail, &action.outcome, action.error.as_deref(), &action.decision, created_ms)
}

#[tauri::command]
pub fn load_permissions(store: tauri::State<'_, Mutex<Store>>) -> R<Permissions> {
    locked(&store)?.permissions()
}

#[tauri::command]
pub fn revoke_always_grant(store: tauri::State<'_, Mutex<Store>>, id: i64) -> R<bool> {
    locked(&store)?.remove_always_grant(id)
}

#[tauri::command]
pub fn set_tool_blocked(store: tauri::State<'_, Mutex<Store>>, tool: String, blocked: bool) -> R<()> {
    locked(&store)?.set_tool_blocked(&tool, blocked)
}

#[tauri::command]
pub fn load_actions(store: tauri::State<'_, Mutex<Store>>) -> R<Vec<StoredAction>> {
    locked(&store)?.list_actions(200)
}

#[tauri::command]
pub fn load_analyses(store: tauri::State<'_, Mutex<Store>>) -> R<Vec<StoredAnalysis>> {
    locked(&store)?.list_analyses()
}

#[tauri::command]
pub fn load_state(store: tauri::State<'_, Mutex<Store>>) -> R<AppState> {
    locked(&store)?.load_state()
}

#[tauri::command]
pub fn create_chat(store: tauri::State<'_, Mutex<Store>>, title: String) -> R<i64> {
    locked(&store)?.create_chat(&title)
}

#[tauri::command]
pub fn rename_chat(store: tauri::State<'_, Mutex<Store>>, id: i64, title: String) -> R<()> {
    locked(&store)?.rename_chat(id, &title)
}

#[tauri::command]
pub fn add_message(store: tauri::State<'_, Mutex<Store>>, chat_id: i64, msg: StoredMessage) -> R<()> {
    locked(&store)?.add_message(chat_id, &msg)
}

#[tauri::command]
pub fn replace_last(store: tauri::State<'_, Mutex<Store>>, chat_id: i64, question: String, msg: StoredMessage, count: usize) -> R<()> {
    locked(&store)?.replace_last(chat_id, &question, &msg, count)
}

#[tauri::command]
pub fn delete_chat(store: tauri::State<'_, Mutex<Store>>, grants: tauri::State<'_, std::sync::Arc<crate::grants::ChatGrants>>, id: i64) -> R<bool> {
    let removed = locked(&store)?.delete_chat(id)?;
    grants.forget_chat(id);
    Ok(removed)
}

#[tauri::command]
pub fn set_tabs(store: tauri::State<'_, Mutex<Store>>, open: Vec<i64>, active: Option<i64>) -> R<()> {
    locked(&store)?.set_tabs(&open, active)
}

/// What deleting a saved analysis did, as the Skills map is told.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DeletedAnalysis {
    /// False when no saved analysis had this id (it was deleted already).
    pub removed: bool,
    /// "removed": its evidence file was deleted. "missing": the card names a file that is not there. "not_kept": the card names none (saved before the
    /// number was kept), so no file was touched. "none": nothing was deleted.
    pub evidence: String,
}

/// Deletes one saved analysis and, when its card names one, its evidence file in `analyses_dir`.
pub fn delete_saved_analysis(store: &Store, analyses_dir: &Path, id: i64) -> R<DeletedAnalysis> {
    let Some(card) = store.analysis_card(id)? else {
        return Ok(DeletedAnalysis { removed: false, evidence: "none".to_string() });
    };
    // The file goes first: when it cannot be deleted the row stays, so the delete can be tried again. The name is built from a whole number only.
    let evidence = match card["analysis_id"].as_u64() {
        None => "not_kept",
        Some(number) => remove_evidence_file(&crate::rea::evidence_path(analyses_dir, u128::from(number)))?,
    };
    let removed = store.delete_analysis_row(id)?;
    Ok(DeletedAnalysis { removed, evidence: evidence.to_string() })
}

/// Deletes one evidence file: "removed", or "missing" when there is none. A link with that name is removed itself, never what it points to;
/// a folder with that name is left alone and is an error.
fn remove_evidence_file(path: &Path) -> R<&'static str> {
    match std::fs::symlink_metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok("missing"),
        Err(e) => Err(format!("cannot look at the evidence file: {e}")),
        Ok(meta) if meta.is_dir() => Err("the name of the evidence file belongs to something that is not a file, so nothing was deleted".to_string()),
        Ok(_) => std::fs::remove_file(path).map(|_| "removed").map_err(|e| format!("cannot delete the evidence file: {e}")),
    }
}

#[tauri::command]
pub fn delete_analysis(app: tauri::AppHandle, store: tauri::State<'_, Mutex<Store>>, id: i64) -> R<DeletedAnalysis> {
    use tauri::Manager;
    let analyses_dir = app.path().app_data_dir().map_err(err)?.join("analyses");
    let guard = locked(&store)?;
    delete_saved_analysis(&guard, &analyses_dir, id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(t: &str) -> StoredMessage {
        StoredMessage { r: "u".into(), t: t.into(), steps: vec![], ev: None, imgs: vec![] }
    }

    // P180: one value that cannot be read must not take everything else with it. Nothing stored is changed by reading.
    #[test]
    fn one_unreadable_card_or_step_list_does_not_hide_the_chats() {
        let s = Store::open_in_memory().unwrap();
        let chat = s.create_chat("kept").unwrap();
        s.add_message(chat, &user("first")).unwrap();
        s.add_message(chat, &user("second")).unwrap();
        s.conn.execute("UPDATE messages SET ev = '{', steps = 'x' WHERE text = 'first'", []).unwrap();
        let st = s.load_state().expect("the chats are still there");
        let msgs = &st.chats[0].msgs;
        assert_eq!(msgs.iter().map(|m| m.t.as_str()).collect::<Vec<_>>(), vec!["first", "second"]);
        assert!(msgs[0].ev.is_none() && msgs[0].steps.is_empty());
        let stored: String = s.conn.query_row("SELECT ev || steps FROM messages WHERE text = 'first'", [], |r| r.get(0)).unwrap();
        assert_eq!(stored, "{x");
    }

    #[test]
    fn unreadable_tab_values_neither_hide_the_chats_nor_stop_a_delete() {
        let s = Store::open_in_memory().unwrap();
        let gone = s.create_chat("gone").unwrap();
        s.create_chat("kept").unwrap();
        s.meta_set("open", "not a list").unwrap();
        s.meta_set("active", "not a number").unwrap();
        let st = s.load_state().expect("the chats are still there");
        assert_eq!(st.chats.len(), 2);
        assert!(st.open.is_empty() && st.active.is_none());
        assert_eq!(s.delete_chat(gone), Ok(true));
        assert_eq!(s.load_state().unwrap().chats.len(), 1);
    }

    #[test]
    fn an_unreadable_analysis_card_leaves_the_others_listed_and_can_be_deleted() {
        let s = Store::open_in_memory().unwrap();
        let bad = s.add_analysis("bad", "/a", &serde_json::json!({}), 1).unwrap();
        s.add_analysis("good", "/b", &serde_json::json!({"rows": [["Files", "3"]]}), 2).unwrap();
        s.conn.execute("UPDATE analyses SET card = '{' WHERE id = ?1", params![bad]).unwrap();
        let list = s.list_analyses().expect("the other analyses are still there");
        assert_eq!(list.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), vec!["good", "bad"]);
        assert_eq!(list[1].card["rows"][0][1], "could not be read");
        let done = delete_saved_analysis(&s, std::path::Path::new("/nonexistent"), bad).expect("it can be deleted");
        assert_eq!((done.removed, done.evidence.as_str()), (true, "not_kept"));
    }

    // P181: Retry and Edit change the end of a chat.
    fn answer(t: &str) -> StoredMessage {
        StoredMessage { r: "b".into(), t: t.into(), steps: vec![], ev: None, imgs: vec![] }
    }

    fn texts(s: &Store, chat: i64) -> Vec<String> {
        s.load_state().unwrap().chats.iter().find(|c| c.id == chat).unwrap().msgs.iter().map(|m| m.t.clone()).collect()
    }

    fn two_chats(s: &Store) -> (i64, i64) {
        let chat = s.create_chat("one").unwrap();
        for m in [user("q1"), answer("a1"), user("q2"), answer("a2")] {
            s.add_message(chat, &m).unwrap();
        }
        let other = s.create_chat("other").unwrap();
        s.add_message(other, &user("x")).unwrap();
        s.add_message(other, &answer("y")).unwrap();
        (chat, other)
    }

    #[test]
    fn a_retry_puts_the_new_answer_in_the_place_of_the_last_one() {
        let s = Store::open_in_memory().unwrap();
        let (chat, other) = two_chats(&s);
        s.replace_last(chat, "q2", &answer("a2 again"), 4).unwrap();
        assert_eq!(texts(&s, chat), ["q1", "a1", "q2", "a2 again"]);
        assert_eq!(texts(&s, other), ["x", "y"]);
    }

    #[test]
    fn an_edit_puts_the_new_question_in_the_place_of_the_last_one_and_its_answers() {
        let s = Store::open_in_memory().unwrap();
        let (chat, other) = two_chats(&s);
        s.replace_last(chat, "q2", &user("q2 better"), 4).unwrap();
        assert_eq!(texts(&s, chat), ["q1", "a1", "q2 better"]);
        assert_eq!(texts(&s, other), ["x", "y"]);
    }

    #[test]
    fn nothing_changes_when_the_stored_chat_ends_with_another_question() {
        let s = Store::open_in_memory().unwrap();
        let (chat, _) = two_chats(&s);
        assert!(s.replace_last(chat, "a question that was never saved", &answer("new"), 4).is_err());
        assert_eq!(texts(&s, chat), ["q1", "a1", "q2", "a2"]);
        let empty = s.create_chat("empty").unwrap();
        assert!(s.replace_last(empty, "q", &answer("new"), 0).is_err());
        assert!(texts(&s, empty).is_empty());
    }

    // P195: Retry deletes the answer and nothing more.
    #[test]
    fn a_retry_is_refused_when_more_than_one_reply_follows_the_question() {
        let s = Store::open_in_memory().unwrap();
        let (chat, _) = two_chats(&s);
        s.add_message(chat, &answer("said in Live")).unwrap();
        let refused = s.replace_last(chat, "q2", &answer("new"), 5).unwrap_err();
        assert!(refused.contains("more than one reply"), "{refused}");
        assert_eq!(texts(&s, chat), ["q1", "a1", "q2", "a2", "said in Live"]);
        s.replace_last(chat, "q2", &user("q2 better"), 5).unwrap();
        assert_eq!(texts(&s, chat), ["q1", "a1", "q2 better"]);
    }

    #[test]
    fn nothing_changes_when_the_page_knows_another_number_of_messages() {
        let s = Store::open_in_memory().unwrap();
        let (chat, _) = two_chats(&s);
        for msg in [answer("new"), user("q2 better")] {
            // the page has one question more (its save failed), or one message fewer
            for count in [5, 3] {
                let refused = s.replace_last(chat, "q2", &msg, count).unwrap_err();
                assert!(refused.contains("does not match"), "{refused}");
            }
        }
        assert_eq!(texts(&s, chat), ["q1", "a1", "q2", "a2"]);
    }

    #[test]
    fn when_the_new_message_cannot_be_written_the_old_ones_stay() {
        let s = Store::open_in_memory().unwrap();
        let (chat, _) = two_chats(&s);
        s.conn.execute_batch("CREATE TEMP TRIGGER no_more BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'disk full'); END;").unwrap();
        assert!(s.replace_last(chat, "q2", &answer("new"), 4).is_err());
        assert_eq!(texts(&s, chat), ["q1", "a1", "q2", "a2"]);
    }

    #[test]
    fn a_new_store_is_empty() {
        let s = Store::open_in_memory().unwrap();
        let st = s.load_state().unwrap();
        assert!(st.chats.is_empty());
        assert!(st.open.is_empty());
        assert_eq!(st.active, None);
    }

    #[test]
    fn creates_chats_and_lists_the_newest_first() {
        let s = Store::open_in_memory().unwrap();
        let a = s.create_chat("first").unwrap();
        let b = s.create_chat("second").unwrap();
        assert!(b > a);
        let st = s.load_state().unwrap();
        let titles: Vec<&str> = st.chats.iter().map(|c| c.title.as_str()).collect();
        assert_eq!(titles, vec!["second", "first"]);
        assert!(st.chats[0].msgs.is_empty());
    }

    #[test]
    fn messages_round_trip_in_order_with_steps_and_evidence() {
        let s = Store::open_in_memory().unwrap();
        let id = s.create_chat("c").unwrap();
        let ev = serde_json::json!({"rows": [["Entry", "x", "High"]], "note": "n"});
        let bot = StoredMessage {
            r: "b".into(),
            t: "answer".into(),
            steps: vec!["inspect".into(), "trace".into()],
            ev: Some(ev),
            imgs: vec![],
        };
        s.add_message(id, &user("hi")).unwrap();
        s.add_message(id, &bot).unwrap();
        let st = s.load_state().unwrap();
        assert_eq!(st.chats[0].msgs, vec![user("hi"), bot]);
    }

    #[test]
    fn messages_stay_with_their_own_chat() {
        let s = Store::open_in_memory().unwrap();
        let a = s.create_chat("a").unwrap();
        let b = s.create_chat("b").unwrap();
        s.add_message(a, &user("for a")).unwrap();
        s.add_message(b, &user("for b")).unwrap();
        let st = s.load_state().unwrap();
        let chat_a = st.chats.iter().find(|c| c.id == a).unwrap();
        let chat_b = st.chats.iter().find(|c| c.id == b).unwrap();
        assert_eq!(chat_a.msgs, vec![user("for a")]);
        assert_eq!(chat_b.msgs, vec![user("for b")]);
    }

    #[test]
    fn renames_a_chat() {
        let s = Store::open_in_memory().unwrap();
        let id = s.create_chat("New chat").unwrap();
        s.rename_chat(id, "Rebuild Notes search").unwrap();
        assert_eq!(s.load_state().unwrap().chats[0].title, "Rebuild Notes search");
    }

    #[test]
    fn saves_and_loads_open_tabs_and_the_active_chat() {
        let s = Store::open_in_memory().unwrap();
        s.set_tabs(&[1, 3], Some(3)).unwrap();
        let st = s.load_state().unwrap();
        assert_eq!(st.open, vec![1, 3]);
        assert_eq!(st.active, Some(3));
        s.set_tabs(&[], None).unwrap();
        let st = s.load_state().unwrap();
        assert!(st.open.is_empty());
        assert_eq!(st.active, None);
    }

    #[test]
    fn data_survives_closing_and_reopening_the_file() {
        let path = std::env::temp_dir().join(format!("escanor-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let s = Store::open_file(&path).unwrap();
            let id = s.create_chat("kept").unwrap();
            s.add_message(id, &user("hello")).unwrap();
            s.set_tabs(&[id], Some(id)).unwrap();
        }
        let s = Store::open_file(&path).unwrap();
        let st = s.load_state().unwrap();
        assert_eq!(st.chats.len(), 1);
        assert_eq!(st.chats[0].title, "kept");
        assert_eq!(st.chats[0].msgs, vec![user("hello")]);
        assert_eq!(st.active, Some(st.chats[0].id));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_delete_that_cannot_save_the_tabs_deletes_nothing_and_says_so() {
        let s = Store::open_in_memory().unwrap();
        let id = s.create_chat("keep").unwrap();
        s.add_message(id, &user("hi")).unwrap();
        s.set_tabs(&[id], Some(id)).unwrap();
        // stands for a write that fails part way, such as a full disk
        s.conn.execute_batch("CREATE TRIGGER no_meta BEFORE UPDATE ON meta BEGIN SELECT RAISE(ABORT, 'the disk is full'); END;").unwrap();
        assert!(s.delete_chat(id).unwrap_err().contains("the disk is full"));
        let st = s.load_state().unwrap();
        assert_eq!(st.chats.len(), 1, "a delete that is reported as failed must not have happened");
        assert_eq!(st.chats[0].msgs, vec![user("hi")]);
        assert_eq!((st.open, st.active), (vec![id], Some(id)));
    }

    #[test]
    fn the_open_tabs_and_the_active_chat_are_saved_together_or_not_at_all() {
        let s = Store::open_in_memory().unwrap();
        s.set_tabs(&[1], Some(1)).unwrap();
        s.conn.execute_batch("CREATE TRIGGER no_active BEFORE UPDATE ON meta WHEN new.key = 'active' BEGIN SELECT RAISE(ABORT, 'the disk is full'); END;").unwrap();
        assert!(s.set_tabs(&[2], Some(2)).is_err());
        let st = s.load_state().unwrap();
        assert_eq!((st.open, st.active), (vec![1], Some(1)));
    }

    #[test]
    fn adding_a_message_to_a_missing_chat_is_an_error() {
        let s = Store::open_in_memory().unwrap();
        assert!(s.add_message(999, &user("x")).is_err());
    }
}

#[cfg(test)]
mod analyses_tests {
    use super::*;
    use serde_json::json;

    fn temp_db(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-analyses-{}-{}.db", std::process::id(), name));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn a_new_store_has_no_analyses() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.list_analyses().unwrap(), vec![]);
    }

    #[test]
    fn an_added_analysis_comes_back_with_all_its_fields() {
        let store = Store::open_in_memory().unwrap();
        let card = json!({"subject": {"name": "media-preview"}, "rows": [["Relevant files", "6"]], "confidence": "derived"});
        let id = store.add_analysis("media-preview", "/Applications/X/media-preview", &card, 1000).unwrap();
        let all = store.list_analyses().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, id);
        assert_eq!(all[0].name, "media-preview");
        assert_eq!(all[0].folder, "/Applications/X/media-preview");
        assert_eq!(all[0].card, card);
        assert_eq!(all[0].created_ms, 1000);
    }

    #[test]
    fn analyses_are_listed_newest_first() {
        let store = Store::open_in_memory().unwrap();
        store.add_analysis("old", "/a", &json!({}), 1000).unwrap();
        store.add_analysis("new", "/b", &json!({}), 2000).unwrap();
        store.add_analysis("same-time-later-id", "/c", &json!({}), 2000).unwrap();
        let names: Vec<String> = store.list_analyses().unwrap().into_iter().map(|a| a.name).collect();
        assert_eq!(names, vec!["same-time-later-id", "new", "old"]);
    }

    #[test]
    fn analyses_survive_closing_and_reopening_the_file() {
        let path = temp_db("reopen");
        {
            let store = Store::open_file(&path).unwrap();
            store.add_analysis("kept", "/k", &json!({"rows": []}), 5).unwrap();
        }
        let again = Store::open_file(&path).unwrap();
        let all = again.list_analyses().unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].name, "kept");
    }

    #[test]
    fn an_old_database_without_the_table_gets_it_and_keeps_its_chats() {
        let path = temp_db("old-schema");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
                 CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT);
                 CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 INSERT INTO chats (title) VALUES ('old chat');",
            )
            .unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        let analyses = store.list_analyses().unwrap();
        let chats = store.load_state().unwrap().chats;
        let _ = std::fs::remove_file(&path);
        assert_eq!(analyses, vec![]);
        assert_eq!(chats.len(), 1);
        assert_eq!(chats[0].title, "old chat");
    }

    fn user_version_of(path: &std::path::Path) -> i64 {
        let conn = Connection::open(path).unwrap();
        conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn a_new_database_is_stamped_with_the_current_schema_version() {
        let path = temp_db("version-new");
        drop(Store::open_file(&path).unwrap());
        let version = user_version_of(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(version, SCHEMA_VERSION);
    }

    #[test]
    fn an_old_unversioned_database_is_upgraded_and_stamped() {
        let path = temp_db("version-old");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
                 CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT);
                 CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 INSERT INTO chats (title) VALUES ('before versions');",
            )
            .unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        let chats = store.load_state().unwrap().chats;
        drop(store);
        let version = user_version_of(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(version, SCHEMA_VERSION);
        assert_eq!(chats.len(), 1);
        assert_eq!(chats[0].title, "before versions");
    }

    #[test]
    fn opening_twice_keeps_the_version_and_the_data() {
        let path = temp_db("version-twice");
        {
            let store = Store::open_file(&path).unwrap();
            store.create_chat("kept").unwrap();
        }
        let again = Store::open_file(&path).unwrap();
        let chats = again.load_state().unwrap().chats;
        drop(again);
        let version = user_version_of(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(version, SCHEMA_VERSION);
        assert_eq!(chats.len(), 1);
    }

    #[test]
    fn a_database_from_a_newer_app_is_refused_and_left_untouched() {
        let path = temp_db("version-newer");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(&format!("CREATE TABLE future (x INTEGER); PRAGMA user_version = {};", SCHEMA_VERSION + 1))
                .unwrap();
        }
        let result = Store::open_file(&path);
        let version = user_version_of(&path);
        let has_chats: i64 = Connection::open(&path)
            .unwrap()
            .query_row("SELECT count(*) FROM sqlite_master WHERE name = 'chats'", [], |r| r.get(0))
            .unwrap();
        let _ = std::fs::remove_file(&path);
        let message = match result {
            Ok(_) => panic!("a newer database must not open"),
            Err(e) => e,
        };
        assert!(message.contains("newer"), "the error should say the database is newer: {message}");
        assert_eq!(version, SCHEMA_VERSION + 1, "the file's version must not be changed");
        assert_eq!(has_chats, 0, "the file must not get new tables");
    }
}

#[cfg(test)]
mod save_analysis_tests {
    use super::*;
    use crate::agent::NewAnalysis;
    use serde_json::json;
    use std::sync::Arc;

    fn record(name: &str) -> NewAnalysis {
        NewAnalysis { name: name.into(), folder: format!("/Apps/{name}"), card: json!({"rows": [["Relevant files", "6"]]}) }
    }

    #[test]
    fn a_saved_analysis_is_listed_with_its_fields() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        let id = save_analysis(&store, &record("media-preview"), 4242).unwrap();
        let all = store.lock().unwrap().list_analyses().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, id);
        assert_eq!(all[0].name, "media-preview");
        assert_eq!(all[0].folder, "/Apps/media-preview");
        assert_eq!(all[0].card, json!({"rows": [["Relevant files", "6"]]}));
        assert_eq!(all[0].created_ms, 4242);
    }

    #[test]
    fn two_saved_analyses_are_both_kept_newest_first() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        save_analysis(&store, &record("first"), 10).unwrap();
        save_analysis(&store, &record("second"), 20).unwrap();
        let names: Vec<String> = store.lock().unwrap().list_analyses().unwrap().into_iter().map(|a| a.name).collect();
        assert_eq!(names, vec!["second", "first"]);
    }

    #[test]
    fn a_poisoned_store_gives_an_error_instead_of_a_panic() {
        let store = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
        let other = store.clone();
        let _ = std::thread::spawn(move || {
            let _guard = other.lock().unwrap();
            panic!("poison the lock on purpose");
        })
        .join();
        assert!(save_analysis(&store, &record("x"), 1).is_err());
    }
}

#[cfg(test)]
mod facts_tests {
    use super::*;

    fn temp_db(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-facts-{}-{}.db", std::process::id(), name));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn a_new_store_has_no_facts() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.list_facts().unwrap().is_empty());
    }

    #[test]
    fn an_added_fact_comes_back_with_all_its_fields() {
        let store = Store::open_in_memory().unwrap();
        let id = store.add_fact("Prefers short answers", 1000).unwrap();
        let all = store.list_facts().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, id);
        assert_eq!(all[0].text, "Prefers short answers");
        assert_eq!(all[0].created_ms, 1000);
    }

    #[test]
    fn facts_are_listed_oldest_first() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("first", 1000).unwrap();
        store.add_fact("second", 2000).unwrap();
        store.add_fact("third", 2000).unwrap();
        let texts: Vec<String> = store.list_facts().unwrap().into_iter().map(|f| f.text).collect();
        assert_eq!(texts, vec!["first", "second", "third"]);
    }

    #[test]
    fn surrounding_whitespace_is_trimmed() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("  likes Rust \n", 1).unwrap();
        assert_eq!(store.list_facts().unwrap()[0].text, "likes Rust");
    }

    #[test]
    fn a_blank_fact_is_an_error_and_nothing_is_stored() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.add_fact("", 1).is_err());
        assert!(store.add_fact("   \n ", 1).is_err());
        assert!(store.list_facts().unwrap().is_empty());
    }

    #[test]
    fn the_same_fact_twice_is_stored_once() {
        let store = Store::open_in_memory().unwrap();
        let a = store.add_fact("Likes Rust", 1).unwrap();
        let b = store.add_fact("  Likes Rust ", 2).unwrap();
        assert_eq!(a, b);
        let all = store.list_facts().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].created_ms, 1);
    }

    #[test]
    fn a_fact_longer_than_300_characters_is_an_error() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.add_fact(&"a".repeat(301), 1).is_err());
        assert!(store.list_facts().unwrap().is_empty());
        assert!(store.add_fact(&"a".repeat(300), 1).is_ok());
        assert_eq!(store.list_facts().unwrap().len(), 1);
    }

    #[test]
    fn facts_survive_closing_and_reopening_the_file() {
        let path = temp_db("reopen");
        {
            let store = Store::open_file(&path).unwrap();
            store.add_fact("kept", 5).unwrap();
        }
        let again = Store::open_file(&path).unwrap();
        let all = again.list_facts().unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].text, "kept");
    }

    #[test]
    fn an_old_database_without_the_table_gets_it_and_keeps_its_chats() {
        let path = temp_db("old-schema");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
                 CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT);
                 CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 INSERT INTO chats (title) VALUES ('old chat');",
            )
            .unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        let facts = store.list_facts().unwrap();
        let chats = store.load_state().unwrap().chats;
        let _ = std::fs::remove_file(&path);
        assert!(facts.is_empty());
        assert_eq!(chats.len(), 1);
        assert_eq!(chats[0].title, "old chat");
    }
}

#[cfg(test)]
mod delete_fact_tests {
    use super::*;

    fn texts(store: &Store) -> Vec<String> {
        store.list_facts().unwrap().into_iter().map(|f| f.text).collect()
    }

    #[test]
    fn deleting_a_fact_removes_only_that_fact() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("a", 1).unwrap();
        let b = store.add_fact("b", 2).unwrap();
        store.add_fact("c", 3).unwrap();
        assert!(store.delete_fact(b).unwrap());
        assert_eq!(texts(&store), vec!["a", "c"]);
    }

    #[test]
    fn deleting_an_unknown_id_returns_false_and_changes_nothing() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("a", 1).unwrap();
        assert!(!store.delete_fact(9999).unwrap());
        assert_eq!(texts(&store), vec!["a"]);
    }

    #[test]
    fn deleting_the_same_fact_twice_returns_false_the_second_time() {
        let store = Store::open_in_memory().unwrap();
        let id = store.add_fact("a", 1).unwrap();
        assert!(store.delete_fact(id).unwrap());
        assert!(!store.delete_fact(id).unwrap());
    }

    #[test]
    fn a_deleted_text_can_be_added_again() {
        let store = Store::open_in_memory().unwrap();
        let id = store.add_fact("a", 1).unwrap();
        assert!(store.delete_fact(id).unwrap());
        store.add_fact("a", 2).unwrap();
        assert_eq!(texts(&store), vec!["a"]);
    }
}

#[cfg(test)]
mod forget_by_text_tests {
    use super::*;

    fn texts(store: &Store) -> Vec<String> {
        store.list_facts().unwrap().into_iter().map(|f| f.text).collect()
    }

    #[test]
    fn forgetting_by_text_removes_only_that_fact() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("likes tea", 1).unwrap();
        store.add_fact("prefers short answers", 2).unwrap();
        assert!(store.forget_fact_by_text("likes tea").unwrap());
        assert_eq!(texts(&store), vec!["prefers short answers"]);
    }

    #[test]
    fn matching_ignores_surrounding_and_inner_whitespace_differences() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("line one\nline  two", 1).unwrap();
        assert!(store.forget_fact_by_text("  line one line two ").unwrap());
        assert!(texts(&store).is_empty());
    }

    #[test]
    fn unknown_text_returns_false_and_changes_nothing() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("likes tea", 1).unwrap();
        assert!(!store.forget_fact_by_text("likes coffee").unwrap());
        assert_eq!(texts(&store), vec!["likes tea"]);
    }

    #[test]
    fn blank_text_is_an_error() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.forget_fact_by_text("  \n ").is_err());
    }

    #[test]
    fn forgetting_the_same_fact_twice_returns_false_the_second_time() {
        let store = Store::open_in_memory().unwrap();
        store.add_fact("likes tea", 1).unwrap();
        assert!(store.forget_fact_by_text("likes tea").unwrap());
        assert!(!store.forget_fact_by_text("likes tea").unwrap());
    }
}

#[cfg(test)]
mod voice_choice_tests {
    use super::*;

    fn temp_db(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-voice-{}-{}.db", std::process::id(), name));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn a_new_store_has_no_saved_voice() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.saved_voice().unwrap(), None);
    }

    #[test]
    fn a_saved_voice_comes_back() {
        let store = Store::open_in_memory().unwrap();
        store.set_voice("en_GB-jenny_dioco-medium").unwrap();
        assert_eq!(store.saved_voice().unwrap().as_deref(), Some("en_GB-jenny_dioco-medium"));
    }

    #[test]
    fn the_latest_choice_wins() {
        let store = Store::open_in_memory().unwrap();
        store.set_voice("en_GB-jenny_dioco-medium").unwrap();
        store.set_voice("en_GB-alba-medium").unwrap();
        assert_eq!(store.saved_voice().unwrap().as_deref(), Some("en_GB-alba-medium"));
    }

    #[test]
    fn an_unlisted_voice_is_refused_and_not_saved() {
        let store = Store::open_in_memory().unwrap();
        let err = store.set_voice("en_US-nobody-medium").unwrap_err();
        assert!(err.contains("unknown voice"), "{err}");
        assert!(err.contains("en_US-nobody-medium"), "{err}");
        assert_eq!(store.saved_voice().unwrap(), None);
    }

    #[test]
    fn the_choice_survives_closing_and_reopening_the_database() {
        let path = temp_db("reopen");
        {
            let store = Store::open_file(&path).unwrap();
            store.set_voice("en_GB-jenny_dioco-medium").unwrap();
        }
        let again = Store::open_file(&path).unwrap();
        assert_eq!(again.saved_voice().unwrap().as_deref(), Some("en_GB-jenny_dioco-medium"));
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(test)]
mod provider_choice_tests {
    use super::*;

    fn temp_db(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-provider-{}-{}.db", std::process::id(), name));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn a_new_store_has_no_saved_provider() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.saved_provider().unwrap(), None);
    }

    #[test]
    fn a_saved_provider_comes_back() {
        let store = Store::open_in_memory().unwrap();
        store.set_provider("claude").unwrap();
        assert_eq!(store.saved_provider().unwrap().as_deref(), Some("claude"));
    }

    #[test]
    fn the_latest_provider_choice_wins() {
        let store = Store::open_in_memory().unwrap();
        store.set_provider("claude").unwrap();
        store.set_provider("gemini").unwrap();
        assert_eq!(store.saved_provider().unwrap().as_deref(), Some("gemini"));
    }

    #[test]
    fn an_unlisted_provider_is_refused_and_not_saved() {
        let store = Store::open_in_memory().unwrap();
        let err = store.set_provider("nobody").unwrap_err();
        assert_eq!(err, "unknown provider: nobody");
        assert_eq!(store.saved_provider().unwrap(), None);
        store.set_provider("claude").unwrap();
        assert!(store.set_provider("Claude").is_err());
        assert_eq!(store.saved_provider().unwrap().as_deref(), Some("claude"));
    }

    #[test]
    fn the_provider_choice_does_not_touch_the_voice_choice() {
        let store = Store::open_in_memory().unwrap();
        store.set_voice("en_GB-jenny_dioco-medium").unwrap();
        store.set_provider("claude").unwrap();
        assert_eq!(store.saved_voice().unwrap().as_deref(), Some("en_GB-jenny_dioco-medium"));
    }

    #[test]
    fn the_provider_choice_survives_closing_and_reopening_the_database() {
        let path = temp_db("reopen");
        {
            let store = Store::open_file(&path).unwrap();
            store.set_provider("claude").unwrap();
        }
        let again = Store::open_file(&path).unwrap();
        assert_eq!(again.saved_provider().unwrap().as_deref(), Some("claude"));
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(test)]
mod delete_chat_tests {
    use super::*;

    fn msg(t: &str) -> StoredMessage {
        StoredMessage { r: "u".into(), t: t.into(), steps: vec![], ev: None, imgs: vec![] }
    }

    fn titles(store: &Store) -> Vec<String> {
        store.load_state().unwrap().chats.into_iter().map(|c| c.title).collect()
    }

    fn message_count(store: &Store, chat_id: i64) -> i64 {
        store
            .conn
            .query_row("SELECT COUNT(*) FROM messages WHERE chat_id = ?1", params![chat_id], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn deleting_a_chat_removes_it_and_its_messages() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        store.add_message(a, &msg("hello")).unwrap();
        store.add_message(a, &msg("again")).unwrap();
        assert!(store.delete_chat(a).unwrap());
        assert!(titles(&store).is_empty());
        assert_eq!(message_count(&store, a), 0);
    }

    #[test]
    fn other_chats_keep_their_messages() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        let b = store.create_chat("second").unwrap();
        store.add_message(a, &msg("in a")).unwrap();
        store.add_message(b, &msg("in b")).unwrap();
        assert!(store.delete_chat(a).unwrap());
        assert_eq!(titles(&store), vec!["second".to_string()]);
        assert_eq!(message_count(&store, b), 1);
        let st = store.load_state().unwrap();
        assert_eq!(st.chats[0].msgs, vec![msg("in b")]);
    }

    #[test]
    fn an_unknown_id_returns_false_and_changes_nothing() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        store.add_message(a, &msg("hello")).unwrap();
        assert!(!store.delete_chat(a + 100).unwrap());
        assert_eq!(titles(&store), vec!["first".to_string()]);
        assert_eq!(message_count(&store, a), 1);
    }

    #[test]
    fn deleting_the_same_chat_twice_returns_false_the_second_time() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        assert!(store.delete_chat(a).unwrap());
        assert!(!store.delete_chat(a).unwrap());
    }

    #[test]
    fn a_deleted_chat_leaves_the_saved_open_tabs() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        let b = store.create_chat("second").unwrap();
        let c = store.create_chat("third").unwrap();
        store.set_tabs(&[a, b, c], Some(c)).unwrap();
        assert!(store.delete_chat(b).unwrap());
        let st = store.load_state().unwrap();
        assert_eq!(st.open, vec![a, c]);
        assert_eq!(st.active, Some(c));
    }

    #[test]
    fn deleting_the_active_chat_clears_the_saved_active_chat() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        let b = store.create_chat("second").unwrap();
        store.set_tabs(&[a, b], Some(b)).unwrap();
        assert!(store.delete_chat(b).unwrap());
        let st = store.load_state().unwrap();
        assert_eq!(st.open, vec![a]);
        assert_eq!(st.active, None);
    }

    #[test]
    fn deleting_when_no_tabs_were_ever_saved_works() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        assert!(store.delete_chat(a).unwrap());
        let st = store.load_state().unwrap();
        assert!(st.open.is_empty());
        assert_eq!(st.active, None);
    }

    #[test]
    fn a_message_cannot_be_added_to_a_deleted_chat() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        assert!(store.delete_chat(a).unwrap());
        assert!(store.add_message(a, &msg("late")).is_err());
    }

    #[test]
    fn saved_facts_and_analyses_are_not_touched() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("first").unwrap();
        store.add_fact("The master likes tea.", 1).unwrap();
        store.add_analysis("app", "/tmp/app", &serde_json::json!({"rows": []}), 2).unwrap();
        assert!(store.delete_chat(a).unwrap());
        assert_eq!(store.list_facts().unwrap().len(), 1);
        assert_eq!(store.list_analyses().unwrap().len(), 1);
    }

    #[test]
    fn the_deletion_survives_closing_and_reopening_the_file() {
        let path = std::env::temp_dir().join(format!("escanor-delchat-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let store = Store::open_file(&path).unwrap();
            let a = store.create_chat("gone").unwrap();
            let b = store.create_chat("kept").unwrap();
            store.add_message(a, &msg("x")).unwrap();
            store.set_tabs(&[a, b], Some(a)).unwrap();
            assert!(store.delete_chat(a).unwrap());
        }
        let again = Store::open_file(&path).unwrap();
        assert_eq!(titles(&again), vec!["kept".to_string()]);
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(test)]
mod action_log_tests {
    use super::*;

    fn temp_db(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("escanor-actions-{}-{}.db", name, std::process::id()))
    }

    #[test]
    fn a_new_store_has_no_actions() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.list_actions(50).unwrap(), vec![]);
    }

    #[test]
    fn an_added_action_comes_back_with_all_its_fields() {
        let store = Store::open_in_memory().unwrap();
        let id = store.add_action("write_file", "src/a.js (3 bytes)", "ran", None, 1234).unwrap();
        let got = store.list_actions(50).unwrap();
        assert_eq!(
            got,
            vec![StoredAction {
                id,
                tool: "write_file".into(),
                detail: "src/a.js (3 bytes)".into(),
                outcome: "ran".into(),
                error: None,
                created_ms: 1234,
                decision: "asked".into()
            }]
        );
    }

    #[test]
    fn a_failure_keeps_its_error_text() {
        let store = Store::open_in_memory().unwrap();
        store.add_action("run_tests", "", "failed", Some("tests timed out"), 5).unwrap();
        assert_eq!(store.list_actions(50).unwrap()[0].error.as_deref(), Some("tests timed out"));
    }

    #[test]
    fn actions_are_listed_newest_first() {
        let store = Store::open_in_memory().unwrap();
        store.add_action("remember", "a", "ran", None, 10).unwrap();
        store.add_action("forget", "b", "denied", None, 30).unwrap();
        store.add_action("write_file", "c", "ran", None, 20).unwrap();
        let details: Vec<String> = store.list_actions(50).unwrap().into_iter().map(|a| a.detail).collect();
        assert_eq!(details, vec!["b".to_string(), "c".to_string(), "a".to_string()]);
    }

    #[test]
    fn the_limit_keeps_only_the_newest_actions() {
        let store = Store::open_in_memory().unwrap();
        for i in 0..5 {
            store.add_action("run_tests", &format!("d{i}"), "ran", None, i).unwrap();
        }
        let details: Vec<String> = store.list_actions(2).unwrap().into_iter().map(|a| a.detail).collect();
        assert_eq!(details, vec!["d4".to_string(), "d3".to_string()]);
    }

    #[test]
    fn the_same_action_twice_is_two_entries() {
        let store = Store::open_in_memory().unwrap();
        store.add_action("run_tests", "", "ran", None, 1).unwrap();
        store.add_action("run_tests", "", "ran", None, 2).unwrap();
        assert_eq!(store.list_actions(50).unwrap().len(), 2);
    }

    #[test]
    fn an_unknown_outcome_is_refused_and_nothing_is_stored() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.add_action("run_tests", "", "maybe", None, 1).is_err());
        assert_eq!(store.list_actions(50).unwrap(), vec![]);
    }

    #[test]
    fn a_blank_tool_name_is_refused() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.add_action("  ", "", "ran", None, 1).is_err());
    }

    #[test]
    fn long_text_is_cut_to_the_limits_by_characters() {
        let store = Store::open_in_memory().unwrap();
        let detail = "é".repeat(600);
        let error = "x".repeat(400);
        store.add_action("write_file", &detail, "failed", Some(&error), 1).unwrap();
        let got = &store.list_actions(50).unwrap()[0];
        assert_eq!(got.detail.chars().count(), MAX_ACTION_DETAIL_CHARS);
        assert_eq!(got.error.as_deref().unwrap().chars().count(), MAX_ACTION_ERROR_CHARS);
    }

    #[test]
    fn actions_survive_closing_and_reopening_the_file() {
        let path = temp_db("reopen");
        let _ = std::fs::remove_file(&path);
        {
            let store = Store::open_file(&path).unwrap();
            store.add_action("forget", "x", "denied", None, 9).unwrap();
        }
        let again = Store::open_file(&path).unwrap();
        assert_eq!(again.list_actions(50).unwrap().len(), 1);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn an_old_database_without_the_table_gets_it_and_keeps_its_chats() {
        let path = temp_db("old");
        let _ = std::fs::remove_file(&path);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
                 CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT);
                 CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 INSERT INTO chats (title) VALUES ('old chat');",
            )
            .unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        assert_eq!(store.list_actions(50).unwrap(), vec![]);
        assert_eq!(store.load_state().unwrap().chats.len(), 1);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn deleting_a_chat_leaves_the_log_alone() {
        let store = Store::open_in_memory().unwrap();
        let chat = store.create_chat("c").unwrap();
        store.add_action("remember", "x", "ran", None, 1).unwrap();
        assert!(store.delete_chat(chat).unwrap());
        assert_eq!(store.list_actions(50).unwrap().len(), 1);
    }
}

#[cfg(test)]
mod persona_choice_tests {
    use super::*;

    #[test]
    fn a_new_store_does_not_call_the_user_master() {
        let store = Store::open_in_memory().unwrap();
        assert!(!store.call_master().unwrap());
    }

    #[test]
    fn switching_it_off_is_remembered() {
        let store = Store::open_in_memory().unwrap();
        store.set_call_master(false).unwrap();
        assert!(!store.call_master().unwrap());
    }

    #[test]
    fn switching_it_back_on_is_remembered() {
        let store = Store::open_in_memory().unwrap();
        store.set_call_master(false).unwrap();
        store.set_call_master(true).unwrap();
        assert!(store.call_master().unwrap());
    }

    #[test]
    fn only_a_saved_one_means_on() {
        let store = Store::open_in_memory().unwrap();
        for unclear in ["banana", "", "true", "01", "2", "0"] {
            store.meta_set("call_master", unclear).unwrap();
            assert!(!store.call_master().unwrap(), "{unclear:?} must not mean on");
        }
        store.meta_set("call_master", "1").unwrap();
        assert!(store.call_master().unwrap());
    }

    #[test]
    fn a_choice_saved_before_the_default_changed_is_kept() {
        // Before the default changed the app saved "1" when the user ticked the box and "0" when they unticked it; both still read the same.
        let path = std::env::temp_dir().join(format!("escanor-persona-kept-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let store = Store::open_file(&path).unwrap();
            store.meta_set("call_master", "1").unwrap();
        }
        let ticked = Store::open_file(&path).unwrap();
        assert!(ticked.call_master().unwrap());
        ticked.meta_set("call_master", "0").unwrap();
        drop(ticked);
        assert!(!Store::open_file(&path).unwrap().call_master().unwrap());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn the_choice_survives_closing_and_reopening_the_database() {
        let path = std::env::temp_dir().join(format!("escanor-persona-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let store = Store::open_file(&path).unwrap();
            store.set_call_master(false).unwrap();
        }
        let again = Store::open_file(&path).unwrap();
        assert!(!again.call_master().unwrap());
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(test)]
mod workspace_id_tests {
    use super::*;

    #[test]
    fn a_new_store_has_no_workspace_id() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.workspace_id().unwrap(), None);
    }

    #[test]
    fn a_saved_workspace_id_is_trimmed_and_remembered() {
        let store = Store::open_in_memory().unwrap();
        store.set_workspace_id("  wrkspc_1  ").unwrap();
        assert_eq!(store.workspace_id().unwrap(), Some("wrkspc_1".to_string()));
    }

    #[test]
    fn an_empty_workspace_id_clears_it() {
        let store = Store::open_in_memory().unwrap();
        store.set_workspace_id("wrkspc_1").unwrap();
        store.set_workspace_id("   ").unwrap();
        assert_eq!(store.workspace_id().unwrap(), None);
    }

    #[test]
    fn a_bad_workspace_id_is_refused_and_the_old_one_stays() {
        let store = Store::open_in_memory().unwrap();
        store.set_workspace_id("wrkspc_1").unwrap();
        assert!(store.set_workspace_id("two words").is_err());
        assert_eq!(store.workspace_id().unwrap(), Some("wrkspc_1".to_string()));
    }
}

#[cfg(test)]
mod key_saved_flag_tests {
    use super::*;

    #[test]
    fn a_new_store_does_not_know_whether_a_key_is_saved() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.key_saved_flag("gemini").unwrap(), None);
    }

    #[test]
    fn a_recorded_answer_is_remembered_per_account() {
        let store = Store::open_in_memory().unwrap();
        store.set_key_saved_flag("gemini", true).unwrap();
        store.set_key_saved_flag("claude", false).unwrap();
        assert_eq!(store.key_saved_flag("gemini").unwrap(), Some(true));
        assert_eq!(store.key_saved_flag("claude").unwrap(), Some(false));
        assert_eq!(store.key_saved_flag("openai").unwrap(), None);
    }

    #[test]
    fn a_later_answer_replaces_an_earlier_one() {
        let store = Store::open_in_memory().unwrap();
        store.set_key_saved_flag("gemini", true).unwrap();
        store.set_key_saved_flag("gemini", false).unwrap();
        assert_eq!(store.key_saved_flag("gemini").unwrap(), Some(false));
    }

    #[test]
    fn an_unreadable_value_counts_as_unknown() {
        let store = Store::open_in_memory().unwrap();
        store.meta_set("key_file_saved_gemini", "banana").unwrap();
        assert_eq!(store.key_saved_flag("gemini").unwrap(), None);
    }

    #[test]
    fn the_answer_lives_under_a_new_name_so_an_older_versions_answer_about_the_keychain_is_ignored() {
        let store = Store::open_in_memory().unwrap();
        store.meta_set("key_saved_gemini", "1").unwrap();
        store.meta_set("key_saved_claude", "0").unwrap();
        assert_eq!(store.key_saved_flag("gemini").unwrap(), None);
        assert_eq!(store.key_saved_flag("claude").unwrap(), None);
        store.set_key_saved_flag("gemini", true).unwrap();
        assert_eq!(store.meta_get("key_file_saved_gemini").unwrap().as_deref(), Some("1"));
    }
}

#[cfg(test)]
mod action_decision_tests {
    use super::*;

    fn temp_db(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-decision-{}-{}.db", name, std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    fn version_one_file(path: &std::path::Path, with_decision_column: bool) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
             CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT);
             CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE facts (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL UNIQUE, created_ms INTEGER NOT NULL);
             CREATE TABLE analyses (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, folder TEXT NOT NULL, card TEXT NOT NULL, created_ms INTEGER NOT NULL);
             CREATE TABLE actions (id INTEGER PRIMARY KEY AUTOINCREMENT, tool TEXT NOT NULL, detail TEXT NOT NULL, outcome TEXT NOT NULL, error TEXT, created_ms INTEGER NOT NULL);
             INSERT INTO actions (tool, detail, outcome, error, created_ms) VALUES ('write_file', 'old.js (3 bytes)', 'ran', NULL, 7);
             PRAGMA user_version = 1;",
        )
        .unwrap();
        if with_decision_column {
            conn.execute_batch("ALTER TABLE actions ADD COLUMN decision TEXT NOT NULL DEFAULT 'asked';").unwrap();
        }
    }

    fn version_of(path: &std::path::Path) -> i64 {
        Connection::open(path).unwrap().query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn the_schema_is_version_six() {
        assert_eq!(SCHEMA_VERSION, 6);
    }

    #[test]
    fn an_action_keeps_how_it_was_decided() {
        let store = Store::open_in_memory().unwrap();
        store.add_action_decided("write_file", "a.js (1 bytes)", "ran", None, "grant", 10).unwrap();
        store.add_action_decided("run_tests", "", "denied", None, "asked", 20).unwrap();
        let got = store.list_actions(10).unwrap();
        assert_eq!(got.iter().map(|a| a.decision.as_str()).collect::<Vec<_>>(), vec!["asked", "grant"]);
    }

    #[test]
    fn add_action_without_a_decision_means_asked() {
        let store = Store::open_in_memory().unwrap();
        store.add_action("remember", "x", "ran", None, 1).unwrap();
        assert_eq!(store.list_actions(10).unwrap()[0].decision, "asked");
    }

    #[test]
    fn a_decision_that_is_not_known_is_refused_and_nothing_is_stored() {
        let store = Store::open_in_memory().unwrap();
        for bad in ["", "Grant", "chat", "Always", "forever"] {
            assert!(store.add_action_decided("run_tests", "", "ran", None, bad, 1).is_err(), "{bad:?}");
        }
        assert_eq!(store.list_actions(10).unwrap(), vec![]);
    }

    #[test]
    fn a_version_one_file_gets_the_column_and_keeps_its_rows_as_asked() {
        let path = temp_db("upgrade");
        version_one_file(&path, false);
        let store = Store::open_file(&path).unwrap();
        let rows = store.list_actions(10).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].detail.as_str(), rows[0].decision.as_str()), ("old.js (3 bytes)", "asked"));
        store.add_action_decided("run_tests", "", "ran", None, "grant", 8).unwrap();
        drop(store);
        assert_eq!(version_of(&path), 6);
        let again = Store::open_file(&path).unwrap();
        let rows = again.list_actions(10).unwrap();
        drop(again);
        let _ = std::fs::remove_file(&path);
        assert_eq!(rows.iter().map(|a| a.decision.as_str()).collect::<Vec<_>>(), vec!["grant", "asked"]);
    }

    #[test]
    fn a_file_that_has_the_column_but_still_says_version_one_opens() {
        let path = temp_db("half");
        version_one_file(&path, true);
        let store = Store::open_file(&path).unwrap();
        assert_eq!(store.list_actions(10).unwrap().len(), 1);
        drop(store);
        let version = version_of(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(version, 6);
    }

    #[test]
    fn saving_an_action_stores_its_decision() {
        let store = std::sync::Mutex::new(Store::open_in_memory().unwrap());
        let action = crate::agent::NewAction { tool: "write_file".into(), detail: "a.js (1 bytes)".into(), outcome: "ran".into(), error: None, decision: "grant".into() };
        save_action(&store, &action, 5).unwrap();
        assert_eq!(store.lock().unwrap().list_actions(10).unwrap()[0].decision, "grant");
    }
}

#[cfg(test)]
mod always_grant_tests {
    use super::*;

    const ANALYZE: &str = "analyze_javascript_application";

    fn temp_db(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-always-{}-{}.db", name, std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn a_folder_allowed_for_good_is_found_exactly_and_nothing_around_or_inside_it() {
        let store = Store::open_in_memory().unwrap();
        assert!(!store.has_always_grant(ANALYZE, "/work/app").unwrap());
        let id = store.add_always_grant(ANALYZE, "/work/app", 5).unwrap();
        assert!(store.has_always_grant(ANALYZE, "/work/app").unwrap());
        assert!(!store.has_always_grant(ANALYZE, "/work/app/src").unwrap(), "a folder inside it is another folder");
        assert!(!store.has_always_grant(ANALYZE, "/work").unwrap(), "a folder around it is another folder");
        assert!(!store.has_always_grant(ANALYZE, "/work/app2").unwrap());
        assert!(!store.has_always_grant("run_tests", "/work/app").unwrap(), "another tool");
        assert_eq!(store.list_always_grants().unwrap(), vec![AlwaysGrant { id, tool: ANALYZE.into(), folder: "/work/app".into(), created_ms: 5 }]);
    }

    #[test]
    fn allowing_the_same_folder_twice_keeps_one_row_and_its_id() {
        let store = Store::open_in_memory().unwrap();
        let first = store.add_always_grant(ANALYZE, "/work/app", 5).unwrap();
        let second = store.add_always_grant(ANALYZE, "/work/app", 9).unwrap();
        assert_eq!(first, second);
        let rows = store.list_always_grants().unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].created_ms, 5, "the first date stays");
    }

    #[test]
    fn a_tool_that_cannot_be_allowed_for_good_is_refused_and_nothing_is_stored() {
        let store = Store::open_in_memory().unwrap();
        for tool in ["write_file", "run_tests", "remember", "forget", "", "ANALYZE_JAVASCRIPT_APPLICATION", " analyze_javascript_application"] {
            assert!(store.add_always_grant(tool, "/work/app", 1).is_err(), "{tool:?}");
        }
        assert_eq!(store.list_always_grants().unwrap(), vec![]);
    }

    #[test]
    fn a_folder_that_is_not_a_plain_absolute_path_is_refused() {
        let store = Store::open_in_memory().unwrap();
        let too_long = format!("/{}", "a".repeat(MAX_ALWAYS_FOLDER_CHARS));
        for folder in ["", "relative/path", "./here", "~/Projects", " /work/app", "/work/app\0x", "/work/app\n", too_long.as_str()] {
            assert!(store.add_always_grant(ANALYZE, folder, 1).is_err(), "{folder:?}");
        }
        assert_eq!(store.list_always_grants().unwrap(), vec![]);
        let longest = format!("/{}", "a".repeat(MAX_ALWAYS_FOLDER_CHARS - 1));
        assert!(store.add_always_grant(ANALYZE, &longest, 1).is_ok(), "a path of exactly the limit is fine");
    }

    #[test]
    fn a_saved_grant_can_be_taken_back_once() {
        let store = Store::open_in_memory().unwrap();
        let id = store.add_always_grant(ANALYZE, "/work/app", 1).unwrap();
        let other = store.add_always_grant(ANALYZE, "/work/other", 2).unwrap();
        assert!(store.remove_always_grant(id).unwrap());
        assert!(!store.has_always_grant(ANALYZE, "/work/app").unwrap());
        assert!(store.has_always_grant(ANALYZE, "/work/other").unwrap(), "the other folder keeps its grant");
        assert!(!store.remove_always_grant(id).unwrap(), "already gone");
        assert!(!store.remove_always_grant(other + 1000).unwrap(), "unknown id");
    }

    #[test]
    fn grants_are_listed_newest_first() {
        let store = Store::open_in_memory().unwrap();
        store.add_always_grant(ANALYZE, "/a", 1).unwrap();
        store.add_always_grant(ANALYZE, "/b", 3).unwrap();
        store.add_always_grant(ANALYZE, "/c", 2).unwrap();
        let folders: Vec<String> = store.list_always_grants().unwrap().into_iter().map(|g| g.folder).collect();
        assert_eq!(folders, vec!["/b", "/c", "/a"]);
    }

    #[test]
    fn an_always_decision_can_be_logged_and_read_back() {
        assert!(ACTION_DECISIONS.contains(&"always"));
        let store = Store::open_in_memory().unwrap();
        store.add_action_decided(ANALYZE, "/work/app", "ran", None, "always", 10).unwrap();
        assert_eq!(store.list_actions(10).unwrap()[0].decision, "always");
    }

    #[test]
    fn a_version_two_file_gets_the_table_and_keeps_everything_it_had() {
        let path = temp_db("v2");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
                 CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT);
                 CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 CREATE TABLE facts (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL UNIQUE, created_ms INTEGER NOT NULL);
                 CREATE TABLE analyses (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, folder TEXT NOT NULL, card TEXT NOT NULL, created_ms INTEGER NOT NULL);
                 CREATE TABLE actions (id INTEGER PRIMARY KEY AUTOINCREMENT, tool TEXT NOT NULL, detail TEXT NOT NULL, outcome TEXT NOT NULL, error TEXT, created_ms INTEGER NOT NULL, decision TEXT NOT NULL DEFAULT 'asked');
                 INSERT INTO actions (tool, detail, outcome, error, created_ms, decision) VALUES ('run_tests', '', 'ran', NULL, 7, 'grant');
                 INSERT INTO facts (text, created_ms) VALUES ('likes tea', 3);
                 INSERT INTO chats (title) VALUES ('old chat');
                 PRAGMA user_version = 2;",
            )
            .unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        assert_eq!(store.list_always_grants().unwrap(), vec![]);
        let id = store.add_always_grant(ANALYZE, "/work/app", 4).unwrap();
        assert_eq!(store.list_actions(10).unwrap().len(), 1);
        assert_eq!(store.list_actions(10).unwrap()[0].decision, "grant");
        assert_eq!(store.list_facts().unwrap().len(), 1);
        drop(store);
        let again = Store::open_file(&path).unwrap();
        let found = again.has_always_grant(ANALYZE, "/work/app").unwrap();
        let rows = again.list_always_grants().unwrap();
        drop(again);
        let version: i64 = Connection::open(&path).unwrap().query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        let _ = std::fs::remove_file(&path);
        assert!(found);
        assert_eq!(rows.iter().map(|g| g.id).collect::<Vec<_>>(), vec![id]);
        assert_eq!(version, 6);
    }

    #[test]
    fn a_file_that_has_the_table_but_still_says_version_two_opens() {
        let path = temp_db("half");
        {
            let store = Store::open_file(&path).unwrap();
            store.add_always_grant(ANALYZE, "/work/app", 4).unwrap();
        }
        Connection::open(&path).unwrap().execute_batch("PRAGMA user_version = 2;").unwrap();
        let store = Store::open_file(&path).unwrap();
        let found = store.has_always_grant(ANALYZE, "/work/app").unwrap();
        drop(store);
        let _ = std::fs::remove_file(&path);
        assert!(found, "the grant is kept");
    }
}

#[cfg(test)]
mod tool_permission_tests {
    use super::*;

    const ANALYZE: &str = "analyze_javascript_application";

    fn temp_db(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-perm-{}-{}.db", name, std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    #[test]
    fn a_tool_can_be_blocked_and_asked_again() {
        let store = Store::open_in_memory().unwrap();
        assert!(!store.is_tool_blocked("run_tests").unwrap());
        store.set_tool_blocked("run_tests", true).unwrap();
        assert!(store.is_tool_blocked("run_tests").unwrap());
        assert!(!store.is_tool_blocked("write_file").unwrap(), "another tool is not blocked");
        store.set_tool_blocked("run_tests", false).unwrap();
        assert!(!store.is_tool_blocked("run_tests").unwrap());
    }

    #[test]
    fn blocking_twice_and_unblocking_a_tool_that_is_not_blocked_are_both_fine() {
        let store = Store::open_in_memory().unwrap();
        store.set_tool_blocked("remember", true).unwrap();
        store.set_tool_blocked("remember", true).unwrap();
        assert!(store.is_tool_blocked("remember").unwrap());
        store.set_tool_blocked("forget", false).unwrap();
        assert!(!store.is_tool_blocked("forget").unwrap());
    }

    #[test]
    fn a_name_that_is_not_a_tool_cannot_be_blocked_and_is_never_reported_blocked() {
        let store = Store::open_in_memory().unwrap();
        for bad in ["", "Run_Tests", " run_tests", "delete_everything", "run_tests\n"] {
            assert!(store.set_tool_blocked(bad, true).is_err(), "{bad:?}");
            assert!(!store.is_tool_blocked(bad).unwrap(), "{bad:?}");
        }
        assert_eq!(store.permissions().unwrap().tools.iter().filter(|t| t.blocked).count(), 0);
    }

    #[test]
    fn the_permissions_list_every_tool_in_a_fixed_order_with_its_state_and_every_saved_grant() {
        let store = Store::open_in_memory().unwrap();
        let id = store.add_always_grant(ANALYZE, "/work/app", 7).unwrap();
        store.set_tool_blocked("run_tests", true).unwrap();
        let p = store.permissions().unwrap();
        assert_eq!(
            p.tools.iter().map(|t| (t.tool.as_str(), t.blocked)).collect::<Vec<_>>(),
            vec![(ANALYZE, false), ("write_file", false), ("read_file", false), ("read_evidence", false), ("run_tests", true), ("remember", false), ("forget", false)]
        );
        assert_eq!(p.grants, vec![AlwaysGrant { id, tool: ANALYZE.into(), folder: "/work/app".into(), created_ms: 7 }]);
    }

    #[test]
    fn the_permissions_have_the_shape_the_settings_page_reads() {
        let store = Store::open_in_memory().unwrap();
        store.add_always_grant(ANALYZE, "/work/app", 7).unwrap();
        let v = serde_json::to_value(store.permissions().unwrap()).unwrap();
        assert_eq!(v["grants"][0]["folder"], serde_json::json!("/work/app"));
        assert_eq!(v["grants"][0]["tool"], serde_json::json!(ANALYZE));
        assert_eq!(v["grants"][0]["created_ms"], serde_json::json!(7));
        assert!(v["grants"][0]["id"].is_i64());
        assert_eq!(v["tools"].as_array().unwrap().len(), 7);
        assert_eq!(v["tools"][0], serde_json::json!({"tool": ANALYZE, "blocked": false}));
    }

    #[test]
    fn a_version_three_file_gets_the_table_and_keeps_its_grants() {
        let path = temp_db("v3");
        {
            let store = Store::open_file(&path).unwrap();
            store.add_always_grant(ANALYZE, "/work/app", 4).unwrap();
        }
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("DROP TABLE tool_modes; PRAGMA user_version = 3;").unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        assert!(!store.is_tool_blocked("run_tests").unwrap());
        store.set_tool_blocked("run_tests", true).unwrap();
        drop(store);
        let again = Store::open_file(&path).unwrap();
        let blocked = again.is_tool_blocked("run_tests").unwrap();
        let grants = again.list_always_grants().unwrap().len();
        drop(again);
        let version: i64 = Connection::open(&path).unwrap().query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        let _ = std::fs::remove_file(&path);
        assert!(blocked);
        assert_eq!(grants, 1);
        assert_eq!(version, 6);
    }

    #[test]
    fn a_block_survives_closing_and_opening_the_file() {
        let path = temp_db("persist");
        {
            let store = Store::open_file(&path).unwrap();
            store.set_tool_blocked("write_file", true).unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        let blocked = store.is_tool_blocked("write_file").unwrap();
        drop(store);
        let _ = std::fs::remove_file(&path);
        assert!(blocked);
    }

    #[test]
    fn the_commands_of_the_settings_page_are_registered() {
        let lib = include_str!("lib.rs");
        for name in ["store::load_permissions", "store::revoke_always_grant", "store::set_tool_blocked"] {
            assert!(lib.contains(name), "{name}");
        }
    }
}

#[cfg(test)]
mod delete_analysis_tests {
    use super::*;
    use serde_json::{json, Value};
    use std::path::PathBuf;

    fn folder(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("escanor-delete-analysis-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn evidence(dir: &Path, n: u64) -> PathBuf {
        dir.join(format!("analysis-{n}.json"))
    }
    fn card(n: Option<u64>) -> Value {
        let mut c = json!({"rows": [["Findings", "3"]]});
        if let Some(n) = n {
            c["analysis_id"] = json!(n);
        }
        c
    }
    fn names(store: &Store) -> Vec<String> {
        store.list_analyses().unwrap().into_iter().map(|a| a.name).collect()
    }
    fn done(removed: bool, evidence: &str) -> DeletedAnalysis {
        DeletedAnalysis { removed, evidence: evidence.to_string() }
    }

    #[test]
    fn deleting_a_saved_analysis_removes_its_row_and_its_evidence_file_and_no_other() {
        let dir = folder("both");
        std::fs::write(evidence(&dir, 7), "the full evidence of a").unwrap();
        std::fs::write(evidence(&dir, 8), "the full evidence of b").unwrap();
        let store = Store::open_in_memory().unwrap();
        let a = store.add_analysis("a", "/a", &card(Some(7)), 10).unwrap();
        store.add_analysis("b", "/b", &card(Some(8)), 20).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "removed"));
        assert_eq!(names(&store), vec!["b".to_string()]);
        assert!(!evidence(&dir, 7).exists(), "the evidence file of the deleted analysis is gone");
        assert_eq!(std::fs::read_to_string(evidence(&dir, 8)).unwrap(), "the full evidence of b");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_id_that_is_not_saved_deletes_nothing() {
        let dir = folder("unknown");
        std::fs::write(evidence(&dir, 7), "x").unwrap();
        let store = Store::open_in_memory().unwrap();
        store.add_analysis("a", "/a", &card(Some(7)), 10).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, 999).unwrap(), done(false, "none"));
        assert_eq!(names(&store), vec!["a".to_string()]);
        assert!(evidence(&dir, 7).exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn deleting_the_same_analysis_twice_says_it_was_already_gone() {
        let dir = folder("twice");
        std::fs::write(evidence(&dir, 7), "x").unwrap();
        let store = Store::open_in_memory().unwrap();
        let a = store.add_analysis("a", "/a", &card(Some(7)), 10).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "removed"));
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(false, "none"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_card_that_names_a_file_that_is_gone_still_deletes_the_row() {
        let dir = folder("missing");
        let store = Store::open_in_memory().unwrap();
        let a = store.add_analysis("a", "/a", &card(Some(5)), 10).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "missing"));
        assert_eq!(names(&store), Vec::<String>::new());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_missing_analyses_folder_counts_as_a_missing_file() {
        let dir = std::env::temp_dir().join(format!("escanor-delete-analysis-{}-no-folder", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let store = Store::open_in_memory().unwrap();
        let a = store.add_analysis("a", "/a", &card(Some(3)), 10).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "missing"));
        assert_eq!(names(&store), Vec::<String>::new());
    }

    #[test]
    fn a_card_without_a_number_deletes_the_row_and_touches_no_file() {
        let dir = folder("not-kept");
        std::fs::write(evidence(&dir, 5), "belongs to some other analysis").unwrap();
        let store = Store::open_in_memory().unwrap();
        let a = store.add_analysis("old", "/old", &card(None), 10).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "not_kept"));
        assert_eq!(names(&store), Vec::<String>::new());
        assert_eq!(std::fs::read_to_string(evidence(&dir, 5)).unwrap(), "belongs to some other analysis");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_number_that_is_not_a_whole_number_is_never_turned_into_a_file_name() {
        let dir = folder("bad-number");
        std::fs::write(evidence(&dir, 5), "five").unwrap();
        std::fs::write(dir.join("keep.txt"), "keep").unwrap();
        for bad in [json!("5"), json!("../keep"), json!("5.json"), json!(-1), json!(1.5), json!(null), json!([5]), json!({"n": 5})] {
            let store = Store::open_in_memory().unwrap();
            let mut c = card(None);
            c["analysis_id"] = bad.clone();
            let a = store.add_analysis("odd", "/odd", &c, 10).unwrap();
            assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "not_kept"), "{bad}");
            assert_eq!(names(&store), Vec::<String>::new(), "{bad}");
        }
        assert_eq!(std::fs::read_to_string(evidence(&dir, 5)).unwrap(), "five");
        assert_eq!(std::fs::read_to_string(dir.join("keep.txt")).unwrap(), "keep");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_named_like_the_evidence_file_is_removed_but_not_what_it_points_to() {
        let dir = folder("link");
        std::fs::write(dir.join("other.txt"), "not evidence").unwrap();
        std::os::unix::fs::symlink(dir.join("other.txt"), evidence(&dir, 9)).unwrap();
        let store = Store::open_in_memory().unwrap();
        let a = store.add_analysis("a", "/a", &card(Some(9)), 10).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "removed"));
        assert!(std::fs::symlink_metadata(evidence(&dir, 9)).is_err(), "the link itself is gone");
        assert_eq!(std::fs::read_to_string(dir.join("other.txt")).unwrap(), "not evidence");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_evidence_name_that_is_a_folder_is_an_error_and_the_row_stays_so_it_can_be_tried_again() {
        let dir = folder("folder");
        std::fs::create_dir(evidence(&dir, 4)).unwrap();
        std::fs::write(evidence(&dir, 4).join("inside.txt"), "inside").unwrap();
        let store = Store::open_in_memory().unwrap();
        let a = store.add_analysis("a", "/a", &card(Some(4)), 10).unwrap();
        let result = delete_saved_analysis(&store, &dir, a);
        assert!(result.as_ref().is_err_and(|e| e.contains("not a file")), "{result:?}");
        assert_eq!(names(&store), vec!["a".to_string()], "the row stays when the file could not be deleted");
        assert_eq!(std::fs::read_to_string(evidence(&dir, 4).join("inside.txt")).unwrap(), "inside");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn deleting_an_analysis_leaves_chats_facts_and_other_analyses_alone() {
        let dir = folder("others");
        std::fs::write(evidence(&dir, 1), "one").unwrap();
        let store = Store::open_in_memory().unwrap();
        let chat = store.create_chat("first").unwrap();
        store.add_fact("The master likes tea.", 1).unwrap();
        let a = store.add_analysis("a", "/a", &card(Some(1)), 10).unwrap();
        store.add_analysis("b", "/b", &card(None), 20).unwrap();
        assert_eq!(delete_saved_analysis(&store, &dir, a).unwrap(), done(true, "removed"));
        assert_eq!(names(&store), vec!["b".to_string()]);
        assert_eq!(store.list_facts().unwrap().len(), 1);
        assert_eq!(store.load_state().unwrap().chats.iter().map(|c| c.id).collect::<Vec<_>>(), vec![chat]);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn the_delete_command_takes_only_the_row_number_and_is_registered() {
        let source = include_str!("store.rs");
        let at = source.find("pub fn delete_analysis(").expect("a delete_analysis command");
        let command = &source[at..source.len().min(at + 700)];
        assert!(source[..at].trim_end().ends_with("#[tauri::command]"), "it is a command");
        assert!(command.contains("id: i64"), "{command}");
        assert!(command.contains("app.path().app_data_dir()"), "{command}");
        assert!(command.contains(".join(\"analyses\")"), "{command}");
        assert!(command.contains("delete_saved_analysis("), "{command}");
        let header = &command[..command.find('{').unwrap()];
        assert!(!header.contains("path") && !header.contains("name") && !header.contains("folder"), "no path, name or folder comes in: {header}");
        assert!(include_str!("lib.rs").contains("store::delete_analysis,"), "lib.rs registers the command");
    }
}

#[cfg(test)]
mod picture_tests {
    use super::*;

    const JPEG: &str = "data:image/jpeg;base64,AAAA";

    fn picture(name: &str, url: &str) -> StoredImage {
        StoredImage { name: name.into(), data_url: url.into() }
    }

    fn message(r: &str, t: &str, imgs: Vec<StoredImage>) -> StoredMessage {
        StoredMessage { r: r.into(), t: t.into(), steps: vec![], ev: None, imgs }
    }

    fn file(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-pictures-{}-{}.db", std::process::id(), name));
        let _ = std::fs::remove_file(&p);
        p
    }

    fn saved(s: &Store) -> Vec<StoredMessage> {
        s.load_state().unwrap().chats[0].msgs.clone()
    }

    #[test]
    fn a_picture_of_your_message_is_saved_and_comes_back_after_a_restart() {
        let path = file("restart");
        let sent = message("u", "look", vec![picture("a.png", JPEG)]);
        {
            let s = Store::open_file(&path).unwrap();
            let id = s.create_chat("c").unwrap();
            s.add_message(id, &sent).unwrap();
        }
        let got = saved(&Store::open_file(&path).unwrap());
        let _ = std::fs::remove_file(&path);
        assert_eq!(got, vec![sent]);
    }

    #[test]
    fn an_edited_question_keeps_its_picture() {
        let s = Store::open_in_memory().unwrap();
        let id = s.create_chat("c").unwrap();
        s.add_message(id, &message("u", "old", vec![picture("a.png", JPEG)])).unwrap();
        let new = message("u", "new", vec![picture("a.png", JPEG)]);
        s.replace_last(id, "old", &new, 1).unwrap();
        assert_eq!(saved(&s), vec![new]);
    }

    #[test]
    fn only_real_pictures_of_the_user_are_saved_and_no_more_than_two() {
        let s = Store::open_in_memory().unwrap();
        let id = s.create_chat("c").unwrap();
        let too_big = format!("{JPEG}{}", "A".repeat(700_000));
        let offered = vec![
            picture("web", "https://example.com/a.png"),
            picture("page", "data:text/html;base64,AAAA"),
            picture("big", &too_big),
            picture("one", JPEG),
            picture("two", "data:image/png;base64,AAAA"),
            picture("three", JPEG),
        ];
        s.add_message(id, &message("u", "look", offered)).unwrap();
        s.add_message(id, &message("b", "seen", vec![picture("mine", JPEG)])).unwrap();
        let got = saved(&s);
        let names: Vec<&str> = got[0].imgs.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["one", "two"]);
        assert!(got[1].imgs.is_empty());
    }

    #[test]
    fn a_database_from_before_pictures_opens_keeps_its_messages_and_takes_pictures() {
        let path = file("version-four");
        Connection::open(&path)
            .unwrap()
            .execute_batch(
                "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
                 CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT);
                 INSERT INTO chats (title) VALUES ('old');
                 INSERT INTO messages (chat_id, role, text, steps, ev) VALUES (1, 'u', 'before', '[]', NULL);
                 PRAGMA user_version = 4;",
            )
            .unwrap();
        let s = Store::open_file(&path).unwrap();
        let added = message("u", "after", vec![picture("a.png", JPEG)]);
        s.add_message(1, &added).unwrap();
        let got = saved(&s);
        drop(s);
        let version: i64 = Connection::open(&path).unwrap().query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(got, vec![message("u", "before", vec![]), added]);
        assert_eq!(version, 6);
    }

    // P205: what is deleted must not stay readable in the database file.
    fn holds(path: &Path, words: &str) -> bool {
        std::fs::read(path).unwrap().windows(words.len()).any(|w| w == words.as_bytes())
    }

    #[test]
    fn a_deleted_chat_leaves_no_picture_and_no_text_in_the_database_file() {
        let path = file("deleted");
        let url = format!("{JPEG}PICTUREOFTHEDELETEDCHAT{}", "A".repeat(200_000));
        let s = Store::open_file(&path).unwrap();
        let id = s.create_chat("c").unwrap();
        s.add_message(id, &message("u", "TEXTOFTHEDELETEDCHAT", vec![picture("a.png", &url)])).unwrap();
        assert!(holds(&path, "PICTUREOFTHEDELETEDCHAT"), "the test looks in the right file");
        assert!(s.delete_chat(id).unwrap());
        drop(s);
        let left = (holds(&path, "PICTUREOFTHEDELETEDCHAT"), holds(&path, "TEXTOFTHEDELETEDCHAT"));
        let _ = std::fs::remove_file(&path);
        assert_eq!(left, (false, false), "(picture, text) still in the file");
    }

    #[test]
    fn an_edited_question_leaves_the_old_text_nowhere_in_the_database_file() {
        let path = file("edited");
        let s = Store::open_file(&path).unwrap();
        let id = s.create_chat("c").unwrap();
        let old = format!("TEXTBEFORETHEEDIT{}", "x".repeat(50_000));
        s.add_message(id, &message("u", &old, vec![])).unwrap();
        s.replace_last(id, &old, &message("u", "new", vec![]), 1).unwrap();
        drop(s);
        let left = holds(&path, "TEXTBEFORETHEEDIT");
        let _ = std::fs::remove_file(&path);
        assert!(!left, "the replaced question is still in the file");
    }

    #[test]
    fn a_message_without_pictures_looks_to_the_page_as_it_did_before() {
        let shown = serde_json::to_value(message("u", "hi", vec![])).unwrap();
        assert_eq!(shown, serde_json::json!({"r": "u", "t": "hi", "steps": [], "ev": null}));
        let sent: StoredMessage = serde_json::from_value(serde_json::json!({"r": "u", "t": "x", "steps": [], "ev": null, "imgs": [{"name": "a", "dataUrl": JPEG}]})).unwrap();
        assert_eq!(sent.imgs, vec![picture("a", JPEG)]);
    }
}

/// When a chat was last written in (P234): History is grouped by day from it.
#[cfg(test)]
mod chat_time_tests {
    use super::*;

    fn msg(r: &str, t: &str) -> StoredMessage {
        StoredMessage { r: r.to_string(), t: t.to_string(), steps: Vec::new(), ev: None, imgs: Vec::new() }
    }
    fn now_ms() -> i64 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64
    }
    fn at_of(store: &Store, id: i64) -> Option<i64> {
        store.load_state().unwrap().chats.into_iter().find(|c| c.id == id).unwrap().at
    }
    fn set_long_ago(store: &Store) {
        store.conn.execute("UPDATE chats SET used_ms = 5", []).unwrap();
    }
    fn is_now(at: Option<i64>, before: i64) -> bool {
        at.is_some_and(|at| at >= before - 50 && at <= now_ms() + 50)
    }

    #[test]
    fn a_new_chat_has_the_time_it_was_made() {
        let store = Store::open_in_memory().unwrap();
        let before = now_ms();
        let id = store.create_chat("a").unwrap();
        assert!(is_now(at_of(&store, id), before), "{:?}", at_of(&store, id));
    }

    #[test]
    fn a_message_moves_only_its_own_chat_and_a_new_name_moves_none() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("a").unwrap();
        let b = store.create_chat("b").unwrap();
        set_long_ago(&store);
        store.rename_chat(a, "A").unwrap();
        assert_eq!(at_of(&store, a), Some(5));
        let before = now_ms();
        store.add_message(a, &msg("u", "hi")).unwrap();
        assert!(is_now(at_of(&store, a), before));
        assert_eq!(at_of(&store, b), Some(5));
    }

    #[test]
    fn retry_and_edit_move_the_chat_and_a_refused_one_does_not() {
        let store = Store::open_in_memory().unwrap();
        let a = store.create_chat("a").unwrap();
        store.add_message(a, &msg("u", "q")).unwrap();
        set_long_ago(&store);
        assert!(store.replace_last(a, "another question", &msg("u", "x"), 1).is_err());
        assert_eq!(at_of(&store, a), Some(5));
        let before = now_ms();
        store.replace_last(a, "q", &msg("u", "q2"), 1).unwrap();
        assert!(is_now(at_of(&store, a), before));
    }

    #[test]
    fn a_version_five_file_keeps_its_chats_without_a_time_until_they_are_written_in() {
        let path = std::env::temp_dir().join(format!("escanor-chattime-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
                 CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), role TEXT NOT NULL, text TEXT NOT NULL, steps TEXT NOT NULL, ev TEXT, imgs TEXT);
                 INSERT INTO chats (title) VALUES ('old');
                 INSERT INTO messages (chat_id, role, text, steps) VALUES (1, 'u', 'hello', '[]');
                 PRAGMA user_version = 5;",
            )
            .unwrap();
        }
        let store = Store::open_file(&path).unwrap();
        assert_eq!(at_of(&store, 1), None);
        let json = serde_json::to_string(&store.load_state().unwrap()).unwrap();
        assert!(!json.contains("\"at\""), "{json}");
        let before = now_ms();
        store.add_message(1, &msg("b", "hi")).unwrap();
        assert!(is_now(at_of(&store, 1), before));
        drop(store);
        let again = Store::open_file(&path).unwrap();
        assert!(is_now(at_of(&again, 1), before));
        drop(again);
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(test)]
mod instructions_tests {
    use super::*;

    #[test]
    fn nothing_saved_is_empty() {
        assert_eq!(Store::open_in_memory().unwrap().instructions().unwrap(), "");
    }

    #[test]
    fn what_is_saved_is_read_back_cleaned_after_a_restart_and_can_be_cleared() {
        let path = std::env::temp_dir().join(format!("escanor-instructions-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        Store::open_file(&path).unwrap().set_instructions("  Be brief.\r\n").unwrap();
        let reopened = Store::open_file(&path).unwrap();
        assert_eq!(reopened.instructions().unwrap(), "Be brief.");
        reopened.set_instructions("   ").unwrap();
        let after = reopened.instructions().unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(after, "");
    }
}
