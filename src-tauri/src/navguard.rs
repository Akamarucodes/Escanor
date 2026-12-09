//! The window's navigation guard (p105). Escanor never opens a link, but the web view could still be taken to a web page by
//! something other than a click on a link: the "Open Link" item of a right-click menu, a link dropped on the window, or a
//! script. Tauri asks every plugin before the window navigates; this guard answers yes only for the app's own pages.

use tauri::Url;

/// Not written yet: allows everything.
pub fn navigation_allowed(_url: &Url) -> bool {
    true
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

    #[test]
    fn the_apps_own_pages_are_allowed_in_the_form_tauri_uses_on_windows() {
        for page in ["http://tauri.localhost/", "https://tauri.localhost/", "https://tauri.localhost/index.html"] {
            assert!(allowed(page), "{page} must be allowed");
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
        for page in ["tauri://user@localhost/", "tauri://user:secret@localhost/", "https://user@tauri.localhost/"] {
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
