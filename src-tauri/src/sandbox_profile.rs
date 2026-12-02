//! The macOS `sandbox-exec` profile that surrounds one sandbox test run, and the small checks around it.
//! Nothing here starts a process: the profile is built as text, so its rules can be tested on any machine.
//! (Red commit: only signatures; every function panics until the green commit.)
#![allow(dead_code)]

use std::path::{Path, PathBuf};

/// Node's built-in `node:sqlite` module is not covered by `--permission`: test code could open any database file
/// it can reach. This flag removes the module.
pub const NO_SQLITE_FLAG: &str = "--no-experimental-sqlite";

pub fn sbpl_string(_text: &str) -> Result<String, String> {
    todo!("sbpl_string")
}

pub fn node_read_prefix(_node_binary: &Path, _home: Option<&Path>) -> Result<Option<PathBuf>, String> {
    todo!("node_read_prefix")
}

pub fn profile(_folder: Option<&Path>, _node_prefix: Option<&Path>, _home: Option<&Path>) -> Result<String, String> {
    todo!("profile")
}

pub fn sqlite_probe_script() -> &'static str {
    todo!("sqlite_probe_script")
}

pub fn sqlite_probe_verdict(_exit_code: Option<i32>) -> Result<(), String> {
    todo!("sqlite_probe_verdict")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(text: &str) -> &Path {
        Path::new(text)
    }

    const BOX: &str = "/Users/me/Projects/escanor-sandbox";
    const NVM: &str = "/Users/me/.nvm/versions/node/v22.23.5";

    fn index_of(text: &str, needle: &str) -> usize {
        text.find(needle).unwrap_or_else(|| panic!("missing {needle:?} in:\n{text}"))
    }

    fn line_with<'a>(text: &'a str, start: &str) -> &'a str {
        text.lines().find(|l| l.starts_with(start)).unwrap_or_else(|| panic!("no line starting with {start:?} in:\n{text}"))
    }

    // ---- sbpl_string: a path becomes a quoted profile string, and nothing can end the string early ----

    #[test]
    fn a_plain_absolute_path_is_quoted() {
        assert_eq!(sbpl_string("/Users/me/a b").unwrap(), "\"/Users/me/a b\"");
    }

    #[test]
    fn letters_outside_ascii_are_kept() {
        assert_eq!(sbpl_string("/Users/jos\u{e9}/x").unwrap(), "\"/Users/jos\u{e9}/x\"");
    }

    #[test]
    fn a_quote_or_a_backslash_is_refused() {
        assert!(sbpl_string("/Users/me\"x").is_err());
        assert!(sbpl_string("/Users/me\\x").is_err());
    }

    #[test]
    fn control_and_invisible_characters_are_refused() {
        assert!(sbpl_string("/Users/me\nx").is_err());
        assert!(sbpl_string("/Users/me\u{0}x").is_err());
        assert!(sbpl_string("/Users/me\u{200B}x").is_err());
        assert!(sbpl_string("/Users/me\u{202E}x").is_err());
    }

    #[test]
    fn an_empty_or_relative_path_is_refused() {
        assert!(sbpl_string("").is_err());
        assert!(sbpl_string("relative/path").is_err());
    }

    // ---- profile ----

    #[test]
    fn the_profile_denies_the_network_and_signals_to_other_processes() {
        let text = profile(Some(p(BOX)), None, Some(p("/Users/me"))).unwrap();
        assert!(text.contains("(version 1)"), "{text}");
        assert!(text.contains("(allow default)"), "{text}");
        assert!(text.contains("(deny network*)"), "{text}");
        assert!(text.contains("(deny signal (target others))"), "{text}");
        assert!(!text.contains("(allow network"), "{text}");
        assert!(!text.contains("(allow signal"), "{text}");
    }

    #[test]
    fn the_profile_denies_every_file_write_and_then_allows_only_the_folder_and_two_devices() {
        let text = profile(Some(p(BOX)), None, Some(p("/Users/me"))).unwrap();
        // In a profile the last matching rule wins, so the allow line must come after the deny line.
        assert!(index_of(&text, "(deny file-write*)") < index_of(&text, "(allow file-write*"), "{text}");
        assert_eq!(text.matches("(allow file-write*").count(), 1, "{text}");
        let allow = line_with(&text, "(allow file-write*");
        assert!(allow.contains(&format!("(subpath \"{BOX}\")")), "{allow}");
        assert!(allow.contains("(literal \"/dev/null\")"), "{allow}");
        assert!(allow.contains("(literal \"/dev/dtracehelper\")"), "{allow}");
        assert_eq!(allow.matches("(subpath").count(), 1, "only the folder may be written: {allow}");
    }

    #[test]
    fn without_a_folder_nothing_may_be_written_or_read_in_a_folder() {
        let with = profile(Some(p(BOX)), None, Some(p("/Users/me"))).unwrap();
        let without = profile(None, None, Some(p("/Users/me"))).unwrap();
        assert!(with.contains("escanor-sandbox"), "{with}");
        assert!(!without.contains("escanor-sandbox"), "{without}");
        assert!(!without.contains("(allow file-write* (subpath"), "{without}");
    }

    #[test]
    fn the_profile_hides_users_and_volumes_before_it_allows_the_folder() {
        let text = profile(Some(p(BOX)), None, Some(p("/Users/me"))).unwrap();
        let deny = line_with(&text, "(deny file-read*");
        assert!(deny.contains("(subpath \"/Users\")"), "{deny}");
        assert!(deny.contains("(subpath \"/Volumes\")"), "{deny}");
        assert!(index_of(&text, "(deny file-read*") < index_of(&text, "(allow file-read*"), "{text}");
        let allow = line_with(&text, "(allow file-read*");
        assert!(allow.contains(&format!("(subpath \"{BOX}\")")), "{allow}");
    }

    #[test]
    fn a_home_folder_outside_users_is_hidden_too() {
        let outside = profile(Some(p("/home/me/box")), None, Some(p("/home/me"))).unwrap();
        assert!(line_with(&outside, "(deny file-read*").contains("(subpath \"/home/me\")"), "{outside}");
        let inside = profile(Some(p(BOX)), None, Some(p("/Users/me"))).unwrap();
        assert!(!line_with(&inside, "(deny file-read*").contains("\"/Users/me\""), "/Users already covers it: {inside}");
    }

    #[test]
    fn the_node_install_is_readable_only_when_one_is_given() {
        let with = profile(Some(p(BOX)), Some(p(NVM)), Some(p("/Users/me"))).unwrap();
        let allow = line_with(&with, "(allow file-read*");
        assert!(allow.contains(&format!("(subpath \"{NVM}\")")), "{allow}");
        assert!(index_of(&with, "(deny file-read*") < index_of(&with, &format!("(subpath \"{NVM}\")")), "{with}");
        let without = profile(Some(p(BOX)), None, Some(p("/Users/me"))).unwrap();
        assert!(!without.contains(".nvm"), "{without}");
    }

    #[test]
    fn a_path_that_could_end_the_string_early_is_refused() {
        assert!(profile(Some(p("/Users/me/a\")(allow file-read* (subpath \"/\"))")), None, Some(p("/Users/me"))).is_err());
        assert!(profile(Some(p(BOX)), Some(p("/Users/me/n\\x")), Some(p("/Users/me"))).is_err());
        assert!(profile(Some(p(BOX)), None, Some(p("/Users/m\"e"))).is_err());
        assert!(profile(Some(p("relative")), None, Some(p("/Users/me"))).is_err());
    }

    #[test]
    fn a_folder_that_is_a_whole_hidden_area_is_refused() {
        assert!(profile(Some(p("/Users/me")), None, Some(p("/Users/me"))).is_err(), "the whole home folder");
        assert!(profile(Some(p("/Users")), None, Some(p("/Users/me"))).is_err());
        assert!(profile(Some(p("/Volumes")), None, Some(p("/Users/me"))).is_err());
        assert!(profile(Some(p("/")), None, Some(p("/Users/me"))).is_err());
    }

    #[test]
    fn the_profile_is_the_same_every_time() {
        let a = profile(Some(p(BOX)), Some(p(NVM)), Some(p("/Users/me"))).unwrap();
        let b = profile(Some(p(BOX)), Some(p(NVM)), Some(p("/Users/me"))).unwrap();
        assert_eq!(a, b);
    }

    // ---- node_read_prefix: which folder of Node must stay readable when it lives in a hidden area ----

    #[test]
    fn an_nvm_node_gives_its_version_folder() {
        let got = node_read_prefix(p("/Users/me/.nvm/versions/node/v22.23.5/bin/node"), Some(p("/Users/me"))).unwrap();
        assert_eq!(got, Some(PathBuf::from(NVM)));
    }

    #[test]
    fn a_node_outside_the_hidden_areas_needs_nothing() {
        for path in ["/opt/homebrew/Cellar/node/22.1.0/bin/node", "/usr/local/bin/node", "/usr/local/Cellar/node/22.1.0/bin/node"] {
            assert_eq!(node_read_prefix(p(path), Some(p("/Users/me"))).unwrap(), None, "{path}");
        }
    }

    #[test]
    fn a_node_on_an_external_volume_gives_its_folder() {
        let got = node_read_prefix(p("/Volumes/Ext/tools/node/bin/node"), Some(p("/Users/me"))).unwrap();
        assert_eq!(got, Some(PathBuf::from("/Volumes/Ext/tools/node")));
    }

    #[test]
    fn a_node_in_a_folder_not_called_bin_gives_only_that_folder() {
        let got = node_read_prefix(p("/Users/me/.asdf/shims/node"), Some(p("/Users/me"))).unwrap();
        assert_eq!(got, Some(PathBuf::from("/Users/me/.asdf/shims")));
    }

    #[test]
    fn a_node_that_would_open_the_whole_home_folder_is_refused() {
        assert!(node_read_prefix(p("/Users/me/bin/node"), Some(p("/Users/me"))).is_err());
        assert!(node_read_prefix(p("/Users/me/node"), Some(p("/Users/me"))).is_err());
        assert!(node_read_prefix(p("/Users/bin/node"), Some(p("/Users/me"))).is_err());
    }

    #[test]
    fn a_relative_node_path_is_refused() {
        assert!(node_read_prefix(p("node"), Some(p("/Users/me"))).is_err());
    }

    // ---- the node:sqlite probe ----

    #[test]
    fn the_probe_script_looks_for_the_unknown_module_error() {
        let script = sqlite_probe_script();
        assert!(script.contains("node:sqlite"), "{script}");
        assert!(script.contains("ERR_UNKNOWN_BUILTIN_MODULE"), "{script}");
    }

    #[test]
    fn exit_0_means_sqlite_is_off() {
        assert_eq!(sqlite_probe_verdict(Some(0)), Ok(()));
    }

    #[test]
    fn exit_2_means_the_module_still_loads_and_the_run_is_refused() {
        let err = sqlite_probe_verdict(Some(2)).unwrap_err();
        assert!(err.contains("node:sqlite"), "{err}");
    }

    #[test]
    fn any_other_result_refuses_the_run_and_names_the_flag() {
        for code in [Some(1), Some(3), Some(9), Some(139), None] {
            let err = sqlite_probe_verdict(code).unwrap_err();
            assert!(err.contains(NO_SQLITE_FLAG), "{code:?}: {err}");
        }
    }
}
