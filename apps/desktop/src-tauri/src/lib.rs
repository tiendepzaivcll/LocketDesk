mod http;
mod media;
mod media_cache;
mod notifications;
mod storage;
mod tray;
mod updater;
mod windows;
mod ws;

use tauri::{Emitter, Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let background_launch = std::env::args().any(|a| a == "--background");
    if !windows::ensure_single_instance(!background_launch) {
        return;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(http::HttpState::default())
        .manage(media_cache::MediaCacheState::default())
        .manage(ws::WsManager::default())
        .manage(windows::WidgetState::default())
        .register_uri_scheme_protocol("kfmedia", |ctx, request| {
            media_cache::handle_kfmedia_protocol(ctx.app_handle(), request)
        })
        .setup(|app| {
            windows::start_single_instance_listener(app.handle().clone());
            tray::setup_tray(app.handle())?;
            let widget_state = app.state::<windows::WidgetState>();
            windows::init_widget_window(app.handle(), &widget_state);

            if std::env::args().any(|a| a == "--background") {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                    let _ = app.emit_to("main", "app:main-visibility", false);
                }
                if let Some(widget_win) = app.get_webview_window("widget") {
                    let _ = widget_win.show();
                    windows::init_widget_window(app.handle(), &widget_state);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                    let _ = window.app_handle().emit_to("main", "app:main-visibility", false);
                } else if window.label() == "widget" {
                    api.prevent_close();
                    let state = window.app_handle().state::<windows::WidgetState>();
                    if !state.is_locked() {
                        let _ = window.hide();
                    }
                }
            }
            WindowEvent::Moved(pos) => {
                if window.label() == "widget" && window.is_visible().unwrap_or(false) {
                    windows::save_widget_position(window.app_handle(), pos.x, pos.y);
                }
            }
            WindowEvent::Focused(false)
                if window.label() == "widget" && window.is_visible().unwrap_or(false) =>
            {
                if let Some(w) = window.app_handle().get_webview_window("widget") {
                    windows::flush_widget_position(window.app_handle(), &w);
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            http::locket_http_request,
            ws::chat_ws_connect,
            ws::chat_ws_disconnect,
            media::check_ffmpeg_status,
            media::pick_and_compress_video_for_locket,
            media::transcode_video_bytes_for_locket,
            media::encode_image_to_webp,
            media::pick_and_save_remote_media,
            media::export_moments_archive,
            media::detect_now_playing_media,
            media_cache::lookup_cached_media_keys,
            media_cache::cache_remote_media,
            media_cache::get_media_cache_stats,
            media_cache::set_media_cache_limit_mb,
            media_cache::clear_media_cache,
            notifications::send_rich_notification,
            storage::load_session_json,
            storage::save_session_json,
            storage::clear_session_json,
            storage::load_account_session_json,
            storage::save_account_session_silent,
            storage::list_saved_accounts,
            storage::upsert_saved_account_profile,
            storage::switch_active_account,
            storage::remove_saved_account,
            storage::get_firebase_key_config,
            storage::save_firebase_api_key,
            storage::pick_and_extract_firebase_key,
            tray::update_tray_account_tooltip,
            updater::check_for_app_update,
            updater::download_and_apply_update,
            updater::open_updates_cache_folder,
            windows::get_platform_info,
            windows::show_main_window,
            windows::hide_main_window,
            windows::toggle_widget_window,
            windows::set_widget_mode,
            windows::set_widget_locked,
            windows::set_widget_size,
            windows::set_widget_always_on_top,
            windows::get_autostart_enabled,
            windows::set_autostart_enabled,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LocketDesk");
}
