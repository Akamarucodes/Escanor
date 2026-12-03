//! The macOS `sandbox-exec` profile that surrounds one sandbox test run, and the small checks around it.
//! Nothing here starts a process: the profile is built as text, so its rules can be tested on any machine.
//!
//! Why a profile on top of node's `--permission`: node's permission model is not a security boundary against
//! malicious code. Reproduced on Node 22.23.5 with the flags the run uses: reading a file outside the folder is
//! refused, but `node:sqlite` can create, read and update any file the user can reach, and test code can send a signal to
//! any other process of the user. So the operating system is the real boundary: the profile denies the network, signals
//! to other processes, every file write outside the sandbox folder, and reads of `/Users` and `/Volumes` (where the
//! keys folder and `escanor.db` live) except the sandbox folder and the folder Node is installed in. Every signal is denied
//! except to the process itself: `(deny signal (target others))` let sandboxed code end a process in its own process group
//! (seen on the macOS runner). In a profile the last matching rule wins, so each allow line comes after the deny line it
//! carves out of.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

/// Node's built-in `node:sqlite` module is not covered by `--permission`: test code could open any database file
/// it can reach. This flag removes the module.
pub const NO_SQLITE_FLAG: &str = "--no-experimental-sqlite";

/// The folders that hold users' files; test code gets no file contents from them.
const HIDDEN_ROOTS: [&str; 2] = ["/Users", "/Volumes"];

fn text_of(path: &Path) -> Result<&str, String> {
    path.to_str().ok_or_else(|| format!("the path {} is not valid UTF-8", path.display()))
}

/// A path as a quoted profile string. Quotes and backslashes (which could end the string early or start an escape), control
/// characters and invisible or direction-changing characters are refused, and so is a path that is not absolute.
pub fn sbpl_string(text: &str) -> Result<String, String> {
    if text.is_empty() {
        return Err("a profile path cannot be empty".to_string());
    }
    if !text.starts_with('/') {
        return Err(format!("the profile path {text:?} is not absolute"));
    }
    if let Some(bad) = text.chars().find(|c| *c == '"' || *c == '\\' || c.is_control() || crate::sandbox::is_invisible_or_direction(*c)) {
        return Err(format!("the profile path {text:?} has a character that is not allowed in it ({bad:?})"));
    }
    Ok(format!("\"{text}\""))
}

/// `/Users`, `/Volumes`, and the home folder when it is somewhere else.
fn hidden_roots(home: Option<&Path>) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = HIDDEN_ROOTS.iter().map(PathBuf::from).collect();
    if let Some(home) = home {
        if !roots.iter().any(|r| home.starts_with(r)) {
            roots.push(home.to_path_buf());
        }
    }
    roots
}

/// True when `path` is a hidden root, the home folder, or a folder that contains one: opening it would open a whole area.
fn too_broad(path: &Path, roots: &[PathBuf], home: Option<&Path>) -> bool {
    roots.iter().any(|r| r.starts_with(path)) || home.is_some_and(|h| h.starts_with(path))
}

/// The folder of the Node install that must stay readable, when Node lives in a hidden area (nvm, Volta, fnm, an external
/// volume): the folder above `bin`, or the folder holding the binary when that is not called `bin`. None when Node is
/// outside the hidden areas (Homebrew, the nodejs.org installer), where it is readable anyway. An install that would
/// open the whole home folder or a whole area (a `node` straight in `~/bin`) is an error.
pub fn node_read_prefix(node_binary: &Path, home: Option<&Path>) -> Result<Option<PathBuf>, String> {
    if !node_binary.is_absolute() {
        return Err(format!("the Node path {} is not absolute", node_binary.display()));
    }
    let dir = node_binary.parent().ok_or_else(|| format!("the Node path {} has no folder", node_binary.display()))?;
    let prefix = if dir.file_name().is_some_and(|n| n == "bin") { dir.parent().unwrap_or(dir) } else { dir };
    let roots = hidden_roots(home);
    if !roots.iter().any(|r| prefix.starts_with(r)) {
        return Ok(None);
    }
    if too_broad(prefix, &roots, home) {
        return Err(format!(
            "Node is installed in {}, which holds your whole home folder or a whole disk area, so the sandbox cannot leave it readable; install Node in its own folder (nvm, Volta or nodejs.org) and open the app again",
            prefix.display()
        ));
    }
    Ok(Some(prefix.to_path_buf()))
}

/// The profile for one test run. `folder` is the sandbox folder (None for a run that needs no folder, such as asking node
/// for its version), `node_prefix` the folder from `node_read_prefix`, `home` the user's home folder. Every path must be
/// absolute and canonical (the profile matches resolved paths).
pub fn profile(folder: Option<&Path>, node_prefix: Option<&Path>, home: Option<&Path>) -> Result<String, String> {
    if let Some(home) = home {
        sbpl_string(text_of(home)?).map_err(|e| format!("the home folder: {e}"))?;
    }
    let roots = hidden_roots(home);
    let allowed = |path: Option<&Path>, what: &str| -> Result<Option<String>, String> {
        let Some(path) = path else { return Ok(None) };
        let quoted = sbpl_string(text_of(path)?).map_err(|e| format!("{what}: {e}"))?;
        if too_broad(path, &roots, home) {
            return Err(format!("{what} {} would open the whole home folder or a whole disk area", path.display()));
        }
        Ok(Some(quoted))
    };
    let folder_q = allowed(folder, "the sandbox folder")?;
    let node_q = allowed(node_prefix, "the Node folder")?;

    let mut write_allow = String::from("(allow file-write* (literal \"/dev/null\") (literal \"/dev/dtracehelper\")");
    if let Some(f) = &folder_q {
        write_allow.push_str(&format!(" (subpath {f})"));
    }
    write_allow.push(')');

    let mut read_deny = String::from("(deny file-read*");
    for root in &roots {
        read_deny.push_str(&format!(" (subpath {})", sbpl_string(text_of(root)?)?));
    }
    read_deny.push(')');

    let mut lines = vec![
        "(version 1)".to_string(),
        "(allow default)".to_string(),
        "(deny network*)".to_string(),
        "(deny signal)".to_string(),
        "(allow signal (target self))".to_string(),
        "(deny file-write*)".to_string(),
        write_allow,
        read_deny,
    ];
    let reads: Vec<String> = [&folder_q, &node_q].into_iter().flatten().map(|q| format!(" (subpath {q})")).collect();
    if !reads.is_empty() {
        lines.push(format!("(allow file-read*{})", reads.concat()));
    }
    // Looking up a path (stat, realpath) is a read of its metadata. The parents of what stays readable must be looked up,
    // or node cannot resolve the file it is asked to run; their contents (names, files) stay hidden.
    let mut parents = BTreeSet::new();
    for path in [folder, node_prefix].into_iter().flatten() {
        for parent in path.ancestors().skip(1) {
            if roots.iter().any(|r| parent.starts_with(r)) {
                parents.insert(parent.to_path_buf());
            }
        }
    }
    if !parents.is_empty() {
        let mut line = String::from("(allow file-read-metadata");
        for parent in &parents {
            line.push_str(&format!(" (literal {})", sbpl_string(text_of(parent)?)?));
        }
        line.push(')');
        lines.push(line);
    }
    Ok(lines.join("\n") + "\n")
}

/// Run by node with `--no-experimental-sqlite`: exit 0 when `node:sqlite` is unknown (switched off), 2 when it loads,
/// 3 for any other error.
pub fn sqlite_probe_script() -> &'static str {
    "try { require(\"node:sqlite\"); } catch (e) { process.exit(e && e.code === \"ERR_UNKNOWN_BUILTIN_MODULE\" ? 0 : 3); } process.exit(2);"
}

/// What the probe's exit code means. Anything but a clean "switched off" refuses the run.
pub fn sqlite_probe_verdict(exit_code: Option<i32>) -> Result<(), String> {
    match exit_code {
        Some(0) => Ok(()),
        Some(2) => Err(format!(
            "the installed Node still loads its built-in node:sqlite module with {NO_SQLITE_FLAG}, and Node's permission model does not limit it, so the tests are not run; install the current Node 22 LTS from nodejs.org and open the app again"
        )),
        other => Err(format!(
            "could not check that {NO_SQLITE_FLAG} turns node:sqlite off with the installed Node (the check ended with {other:?}), so the tests are not run; install the current Node 22 LTS from nodejs.org and open the app again"
        )),
    }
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
        assert!(!text.contains("(allow network"), "{text}");
        // Every signal is denied and only signalling itself is allowed again. In a profile the last matching rule wins.
        // `(target others)` is not enough: on macOS it let sandboxed code end a process in its own process group.
        assert!(index_of(&text, "(deny signal)\n") < index_of(&text, "(allow signal (target self))"), "{text}");
        assert_eq!(text.matches("(allow signal").count(), 1, "{text}");
        assert!(!text.contains("(target others)"), "{text}");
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

    // Node looks up every parent of the file it runs (stat, realpath). A parent is only looked up, never listed or read.
    #[test]
    fn the_parents_of_the_folder_and_of_node_can_be_looked_up_but_not_read() {
        let text = profile(Some(p(BOX)), Some(p(NVM)), Some(p("/Users/me"))).unwrap();
        let meta = line_with(&text, "(allow file-read-metadata");
        for parent in ["/Users", "/Users/me", "/Users/me/Projects", "/Users/me/.nvm", "/Users/me/.nvm/versions", "/Users/me/.nvm/versions/node"] {
            assert!(meta.contains(&format!("(literal \"{parent}\")")), "{parent} missing in {meta}");
        }
        assert!(!meta.contains("subpath"), "a parent is matched as itself, not with everything below it: {meta}");
        assert!(!meta.contains("(literal \"/\")"), "the root folder is not hidden and needs no rule: {meta}");
        assert!(index_of(&text, "(deny file-read*") < index_of(&text, "(allow file-read-metadata"), "{text}");
        let none = profile(None, None, Some(p("/Users/me"))).unwrap();
        assert!(!none.contains("file-read-metadata"), "{none}");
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
