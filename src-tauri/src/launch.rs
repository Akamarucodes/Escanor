//! Opening sequence (P11). The app starts with two windows: "splash" (transparent, no frame, only the animated
//! name, see src/splash.html) and "main" (hidden). After SPLASH_MS this thread shows the main window, tells its page
//! ("main-shown") so the app fades in, and closes the splash. The timer does not depend on the splash page, so the
//! app always opens even if that page fails to load.

use tauri::{AppHandle, Emitter, Manager};

/// How long the splash window lives. The fade-out in src/splash.css must end by then (scripts/check-splash-wiring.mjs checks it).
pub const SPLASH_MS: u64 = 3200;
pub const MAIN_LABEL: &str = "main";
pub const SPLASH_LABEL: &str = "splash";

pub fn start(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(SPLASH_MS));
        reveal_main(&handle);
    });
}

fn reveal_main(app: &AppHandle) {
    match app.get_webview_window(MAIN_LABEL) {
        Some(main) => {
            if let Err(e) = main.show() {
                eprintln!("launch: could not show the main window: {e}");
            }
            if let Err(e) = main.set_focus() {
                eprintln!("launch: could not focus the main window: {e}");
            }
            if let Err(e) = main.emit("main-shown", ()) {
                eprintln!("launch: could not tell the main page it is shown: {e}");
            }
        }
        None => eprintln!("launch: no window labelled {MAIN_LABEL}"),
    }
    if let Some(splash) = app.get_webview_window(SPLASH_LABEL) {
        if let Err(e) = splash.close() {
            eprintln!("launch: could not close the splash window: {e}");
        }
    }
}
