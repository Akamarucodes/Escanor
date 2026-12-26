//! The window's navigation guard (p105). Escanor never opens a link, but the web view could still be taken to a web page by
//! something other than a click on a link: the "Open Link" item of a right-click menu, a link dropped on the window, or a
//! script. Tauri asks every plugin before the window navigates; this guard answers yes only for the app's own pages.

use tauri::Url;

/// True for the app's own pages only: `tauri://localhost/...` (macOS and Linux), `tauri.localhost` over http or https (the form
/// Tauri uses on Windows and Android, and refused elsewhere, where it would be an ordinary web address), and the blank page a web view starts from. The address must have no user name, password or port, and
/// the host must be exactly that name, so `tauri://localhost.example/` and `http://tauri.localhost@example.com/` are refused.
pub fn navigation_allowed(url: &Url) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    if !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return false;
    }
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) => true,
        ("http" | "https", Some("tauri.localhost")) => cfg!(any(windows, target_os = "android")),
        _ => false,
    }
}

/// The plugin that puts the rule in front of every navigation of every window and web view, and takes "Reload" off the right-click
/// menu of each page (context_menu.js). Tauri asks it before the page changes;
/// a `false` cancels the navigation (wry's navigation delegate on macOS, which `src/main.js` cannot reach).
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::<tauri::Wry>::new("escanor-navigation")
        .on_navigation(|_webview, url| navigation_allowed(url))
        .js_init_script(include_str!("context_menu.js"))
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allowed(address: &str) -> bool {
        navigation_allowed(&Url::parse(address).unwrap_or_else(|e| panic!("test address {address} does not parse: {e}")))
    }

    #[test]
    fn the_apps_own_pages_are_allowed_on_macos_and_linux() {
        for page in ["tauri://localhost", "tauri://localhost/", "tauri://localhost/index.html", "tauri://localhost/splash.html", "tauri://localhost/index.html?x=1#top"] {
            assert!(allowed(page), "{page} must be allowed");
        }
    }

    // Anywhere else tauri.localhost is an ordinary web address (this machine's own port 80 or 443), and a reply can name it.
    #[test]
    fn the_windows_form_of_the_apps_pages_is_allowed_only_where_tauri_uses_it() {
        for page in ["http://tauri.localhost/", "https://tauri.localhost/", "https://tauri.localhost/index.html"] {
            assert_eq!(allowed(page), cfg!(any(windows, target_os = "android")), "{page}");
        }
    }

    #[test]
    fn the_blank_start_page_is_allowed_and_no_other_about_page() {
        assert!(allowed("about:blank"));
        assert!(!allowed("about:srcdoc"));
        assert!(!allowed("about:config"));
    }

    #[test]
    fn web_pages_are_refused() {
        for page in [
            "https://example.com/",
            "http://example.com/",
            "https://en.wikipedia.org/wiki/Rust_(programming_language)",
            "https://tauri.app/start/",
        ] {
            assert!(!allowed(page), "{page} must be refused");
        }
    }

    #[test]
    fn a_look_alike_host_is_refused() {
        for page in [
            "tauri://localhost.evil.example/",
            "tauri://evil.example/",
            "https://tauri.localhost.evil.example/",
            "https://evil.example/tauri.localhost",
            "http://tauri.localhost@evil.example/",
            "tauri://localhost@evil.example/",
            "https://xn--pple-43d.com/",
        ] {
            assert!(!allowed(page), "{page} must be refused");
        }
    }

    #[test]
    fn a_user_name_or_password_in_an_app_address_is_refused() {
        for page in ["tauri://user@localhost/", "tauri://user:secret@localhost/", "tauri://:secret@localhost/", "https://user@tauri.localhost/"] {
            assert!(!allowed(page), "{page} must be refused");
        }
    }

    #[test]
    fn a_port_on_an_app_address_is_refused() {
        for page in ["tauri://localhost:1420/", "http://tauri.localhost:8080/", "https://tauri.localhost:444/"] {
            assert!(!allowed(page), "{page} must be refused");
        }
    }

    #[test]
    fn other_schemes_are_refused() {
        for page in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,<b>x</b>",
            "blob:https://tauri.localhost/0f0f0f0f-0000-0000-0000-000000000000",
            "ftp://tauri.localhost/",
            "ws://tauri.localhost/",
            "mailto:someone@example.com",
            "ipc://localhost/chat_agent",
        ] {
            assert!(!allowed(page), "{page} must be refused");
        }
    }

    #[test]
    fn local_servers_are_refused() {
        for page in ["http://localhost:1420/", "http://localhost/", "http://127.0.0.1/", "http://[::1]/"] {
            assert!(!allowed(page), "{page} must be refused");
        }
    }
}
