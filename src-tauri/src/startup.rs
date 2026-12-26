/* Start-up failure report (P52). When Escanor cannot start (the chat database cannot be opened, or the app folder cannot be made), the
   window never appears. Release builds abort on a panic, which gave only a macOS crash report and no explanation, so the setup
   error is now shown in a dialog (through osascript, no extra dependency) and the process exits with code 1. The database file
   is never deleted or moved here: a corrupt or newer file is the user's chat history. */
use std::error::Error;
use std::path::Path;
use std::process::Command;
use tauri::{AppHandle, Manager};

pub const TITLE: &str = "Escanor could not start";

/// The text for a database that cannot be opened: the error first, then the file and what to do about it.
pub fn database_failure_message(error: &str, db_path: &Path) -> String {
    let advice = if error.contains("newer version of Escanor") {
        "Install the newest Escanor from the GitHub releases page. Do not delete the file: your chats are still in it."
    } else {
        "Your chats are still in the file. Do not delete it. Quit Escanor, copy the file somewhere safe, and ask for help with the error above."
    };
    format!("{error}\n\nThe chat database is this file:\n{}\n\n{advice}", db_path.display())
}

/// Escapes text for an AppleScript string literal (backslash first, so the escapes added later are not doubled).
pub fn escape_applescript(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"").replace('\r', "\\r").replace('\n', "\\n")
}

/// One stop-sign dialog with a single Quit button.
pub fn dialog_script(title: &str, message: &str) -> String {
    format!(
        "display dialog \"{}\" with title \"{}\" buttons {{\"Quit\"}} default button \"Quit\" with icon stop",
        escape_applescript(message),
        escape_applescript(title)
    )
}

/// Prints the failure to stderr and shows the dialog (waits until it is dismissed). A failure to start osascript is ignored.
pub fn report(title: &str, message: &str) {
    eprintln!("escanor: {title}: {message}");
    let _ = Command::new("osascript").arg("-e").arg(dialog_script(title, message)).status();
}

/// What the setup step of the app hands back to Tauri: never an error. Tauri 2 runs `setup` inside its event loop and
/// panics on an error, and a release build aborts on a panic, so the failure goes to `quit` and the loop goes on.
pub fn setup_or_quit(result: Result<(), Box<dyn Error>>, quit: impl FnOnce(String)) -> Result<(), Box<dyn Error>> {
    if let Err(e) = result {
        quit(e.to_string());
    }
    Ok(())
}

/// Shows why Escanor could not start, then ends the process with code 1. The windows are hidden first (the splash is
/// always on top and could cover the dialog), and the dialog waits on its own thread so that the event loop keeps
/// running and the hidden windows leave the screen.
pub fn quit_with(app: &AppHandle, message: String) {
    for window in app.webview_windows().values() {
        if let Err(e) = window.hide() {
            eprintln!("escanor: could not hide a window: {e}");
        }
    }
    std::thread::spawn(move || {
        report(TITLE, &message);
        std::process::exit(1);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const DB: &str = "/Users/x/Library/Application Support/com.vivekkumar.escanor/escanor.db";

    #[test]
    fn database_message_names_the_error_and_the_file() {
        let m = database_failure_message("file is not a database", Path::new(DB));
        assert!(m.starts_with("file is not a database"), "{m}");
        assert!(m.contains(DB), "{m}");
    }

    #[test]
    fn database_message_for_a_newer_schema_says_to_update_and_not_to_delete() {
        let err = "this database was made by a newer version of Escanor (schema 9, this app knows 1); update the app instead of opening it with this one";
        let m = database_failure_message(err, Path::new(DB));
        assert!(m.contains("newest Escanor"), "{m}");
        assert!(m.contains("Do not delete"), "{m}");
        assert!(!m.contains("copy the file"), "{m}");
    }

    #[test]
    fn database_message_for_any_other_error_says_the_chats_are_kept_and_to_copy_the_file() {
        let m = database_failure_message("file is not a database", Path::new(DB));
        assert!(m.contains("Do not delete"), "{m}");
        assert!(m.contains("copy the file"), "{m}");
        assert!(!m.contains("newest Escanor"), "{m}");
    }

    #[test]
    fn applescript_escape_handles_quotes_backslashes_and_line_breaks() {
        assert_eq!(escape_applescript("say \"hi\""), "say \\\"hi\\\"");
        assert_eq!(escape_applescript("a\\b"), "a\\\\b");
        assert_eq!(escape_applescript("a\\\"b"), "a\\\\\\\"b");
        assert_eq!(escape_applescript("one\ntwo"), "one\\ntwo");
        assert_eq!(escape_applescript("one\r\ntwo"), "one\\r\\ntwo");
        assert_eq!(escape_applescript("plain text"), "plain text");
    }

    #[test]
    fn dialog_script_shows_one_stop_dialog_with_the_escaped_texts() {
        let s = dialog_script("Escanor could not start", "say \"hi\"\nnow");
        assert_eq!(
            s,
            "display dialog \"say \\\"hi\\\"\\nnow\" with title \"Escanor could not start\" buttons {\"Quit\"} default button \"Quit\" with icon stop"
        );
    }

    #[test]
    fn dialog_script_cannot_be_broken_out_of_by_a_quote_in_the_path() {
        let m = database_failure_message("bad", Path::new("/tmp/we\"ird/escanor.db"));
        let s = dialog_script(TITLE, &m);
        // Every quote inside the message is escaped, so only the six delimiting quotes of the message and the title (and the two
        // button quotes) are bare: count the bare quotes.
        let bare = s.match_indices('"').filter(|(i, _)| *i == 0 || !s[..*i].ends_with('\\')).count();
        assert_eq!(bare, 8, "{s}");
    }

    // Tauri runs `setup` inside the event loop and panics when it returns an error (tauri 2, app.rs), and a release
    // build aborts on a panic: the dialog was never reached.
    #[test]
    fn a_setup_failure_goes_to_the_dialog_and_is_not_handed_to_tauri() {
        let mut told = None;
        let out = setup_or_quit(Err("file is not a database".into()), |message| told = Some(message));
        assert!(out.is_ok(), "Tauri would panic on this error: {out:?}");
        assert_eq!(told.as_deref(), Some("file is not a database"));
    }

    #[test]
    fn a_setup_that_worked_shows_nothing() {
        let mut told = None;
        assert!(setup_or_quit(Ok(()), |message| told = Some(message)).is_ok());
        assert_eq!(told, None);
    }

    #[test]
    fn the_title_is_the_one_the_readme_quotes() {
        assert_eq!(TITLE, "Escanor could not start");
    }
}
