use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

use crate::windows;

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_main = MenuItem::with_id(app, "open_main", "Mở LocketDesk", true, None::<&str>)?;
    let toggle_widget =
        MenuItem::with_id(app, "toggle_widget", "Hiện / Ẩn LocketDesk Widget", true, None::<&str>)?;
    let toggle_lock = MenuItem::with_id(
        app,
        "toggle_widget_lock",
        "Khóa / Mở khóa vị trí Widget",
        true,
        None::<&str>,
    )?;
    let check_updates = MenuItem::with_id(
        app,
        "check_updates",
        "Kiểm tra cập nhật...",
        true,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát hoàn toàn", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_main,
            &toggle_widget,
            &toggle_lock,
            &sep1,
            &check_updates,
            &sep2,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("keepframe-tray")
        .menu(&menu)
        .tooltip("LocketDesk — Đang chạy nền")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open_main" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                    let _ = app.emit_to("main", "app:main-visibility", true);
                }
            }
            "toggle_widget" => {
                if let Some(win) = app.get_webview_window("widget") {
                    let visible = win.is_visible().unwrap_or(false);
                    if visible {
                        let _ = win.hide();
                    } else {
                        windows::restore_widget_position(app, &win);
                        let _ = win.show();
                        let state = app.state::<windows::WidgetState>();
                        windows::apply_widget_mode_for_window(&win, &state.current_mode());
                    }
                }
            }
            "toggle_widget_lock" => {
                let state = app.state::<windows::WidgetState>();
                let locked = state.toggle_locked();
                let _ = app.emit("locket:widget-lock-toggled", locked);
            }
            "check_updates" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                    let _ = app.emit_to("main", "app:main-visibility", true);
                }
                let _ = app.emit("app:check-updates", true);
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // On Linux AppIndicator (Ubuntu GNOME), left-clicking the tray opens the menu directly;
            // on Windows/macOS, left-click restores the main Keepframe window immediately.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                    let _ = app.emit_to("main", "app:main-visibility", true);
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[tauri::command]
pub fn update_tray_account_tooltip(app: AppHandle, label: Option<String>) -> Result<(), String> {
    if let Some(tray) = app.tray_by_id("keepframe-tray") {
        let tip = match label.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(account) => format!("LocketDesk — {account}"),
            None => "LocketDesk — Đang chạy nền".to_string(),
        };
        let _ = tray.set_tooltip(Some(tip));
    }
    Ok(())
}
