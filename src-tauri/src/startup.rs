#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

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

    #[test]
    fn the_title_is_the_one_the_readme_quotes() {
        assert_eq!(TITLE, "Escanor could not start");
    }
}
