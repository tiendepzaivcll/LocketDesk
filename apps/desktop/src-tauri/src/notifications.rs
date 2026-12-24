use futures_util::StreamExt;
use image::imageops::FilterType;
#[cfg(target_os = "windows")]
use serde::Serialize;
use serde::Deserialize;
use sha1::{Digest, Sha1};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
#[cfg(target_os = "windows")]
use tauri::Emitter;
use tauri::{AppHandle, Manager, State};

use crate::http::{validate_allowed_media_url, HttpState};

const MAX_NOTIF_IMAGE_BYTES: usize = 2 * 1024 * 1024;
const MAX_CACHED_THUMBS: usize = 12;
const NOTIF_IMAGE_TIMEOUT_MS: u64 = 2_500;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RichNotificationPayload {
    pub title: String,
    pub body: String,
    pub thumbnail_url: Option<String>,
    pub avatar_url: Option<String>,
    pub target_tab: Option<String>,
    pub peer_uid: Option<String>,
}

#[cfg(target_os = "windows")]
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NavigateTabEvent {
    tab: String,
    peer_uid: Option<String>,
}

fn notif_thumbs_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Failed resolving app_cache_dir: {e}"))?;
    let dir = base.join("notif-thumbs");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating notif-thumbs dir: {e}"))?;
    Ok(dir)
}

fn prune_thumb_cache(dir: &Path, max_keep: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, SystemTime)> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let path = e.path();
            let meta = e.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            Some((path, modified))
        })
        .collect();
    if files.len() <= max_keep {
        return;
    }
    files.sort_by_key(|a| std::cmp::Reverse(a.1));
    for (stale, _) in files.into_iter().skip(max_keep) {
        let _ = std::fs::remove_file(stale);
    }
}

fn hash_url_key(url: &str, prefix: &str) -> String {
    let digest = Sha1::digest(url.as_bytes());
    let mut hex = String::with_capacity(16);
    for b in &digest[..8] {
        hex.push_str(&format!("{b:02x}"));
    }
    format!("{prefix}_{hex}.png")
}

/// Strips Windows `\\?\` extended-length UNC prefix which Windows Toast XML rejects.
#[allow(dead_code)]
fn normalize_toast_path(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path.to_path_buf()
    }
}

/// Downloads a trusted CDN image (bounded to 2 MB and 2.5s) and saves a clean resized PNG
/// suitable for both Windows Toast XML (`hero`/`appLogoOverride`) and Linux `notify-rust`.
async fn fetch_cached_notification_png(
    app: &AppHandle,
    http: &HttpState,
    raw_url: &str,
    prefix: &str,
    target_size: u32,
) -> Option<PathBuf> {
    let validated = validate_allowed_media_url(raw_url).ok()?;
    let dir = notif_thumbs_dir(app).ok()?;
    let dest = dir.join(hash_url_key(validated.as_str(), prefix));
    if dest.exists() {
        return Some(dest);
    }

    let resp = tokio::time::timeout(
        Duration::from_millis(NOTIF_IMAGE_TIMEOUT_MS),
        http.media_client.get(validated).send(),
    )
    .await
    .ok()?
    .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let mut raw_bytes = Vec::new();
    let mut stream = resp.bytes_stream();
    let read_result = tokio::time::timeout(Duration::from_millis(NOTIF_IMAGE_TIMEOUT_MS), async {
        while let Some(chunk_res) = stream.next().await {
            let chunk = chunk_res.ok()?;
            if raw_bytes.len().saturating_add(chunk.len()) > MAX_NOTIF_IMAGE_BYTES {
                return None;
            }
            raw_bytes.extend_from_slice(&chunk);
        }
        Some(())
    })
    .await;

    if !matches!(read_result, Ok(Some(()))) || raw_bytes.is_empty() {
        return None;
    }

    let dest_clone = dest.clone();
    let dir_clone = dir.clone();
    let encoded_ok = tokio::task::spawn_blocking(move || {
        let img = image::load_from_memory(&raw_bytes).ok()?;
        let resized = img.resize_to_fill(target_size, target_size, FilterType::Triangle);
        let tmp = dest_clone.with_extension("png.tmp");
        resized.save_with_format(&tmp, image::ImageFormat::Png).ok()?;
        std::fs::rename(&tmp, &dest_clone).ok()?;
        prune_thumb_cache(&dir_clone, MAX_CACHED_THUMBS);
        Some(dest_clone)
    })
    .await
    .ok()
    .flatten();

    encoded_ok
}

#[tauri::command]
pub async fn send_rich_notification(
    app: AppHandle,
    http: State<'_, HttpState>,
    payload: RichNotificationPayload,
) -> Result<(), String> {
    let title = payload.title.trim().to_string();
    let body = payload.body.trim().to_string();
    if title.is_empty() && body.is_empty() {
        return Ok(());
    }

    let (hero_path, avatar_path) = tokio::join!(
        async {
            match payload.thumbnail_url.as_deref() {
                Some(u) if !u.trim().is_empty() => {
                    fetch_cached_notification_png(&app, &http, u, "hero", 360).await
                }
                _ => None,
            }
        },
        async {
            match payload.avatar_url.as_deref() {
                Some(u) if !u.trim().is_empty() => {
                    fetch_cached_notification_png(&app, &http, u, "avatar", 128).await
                }
                _ => None,
            }
        }
    );

    #[cfg(target_os = "windows")]
    {
        use tauri_winrt_notification::{IconCrop, Toast};

        let app_id = if cfg!(debug_assertions) {
            Toast::POWERSHELL_APP_ID.to_string()
        } else {
            app.config().identifier.clone()
        };
        let app_handle = app.clone();
        let target_tab = payload.target_tab.clone().unwrap_or_else(|| "feed".into());
        let peer_uid = payload.peer_uid.clone();
        let title_clone = title.clone();
        let body_clone = body.clone();
        let hero_clone = hero_path.clone();
        let avatar_clone = avatar_path.clone();

        let show_res = tokio::task::spawn_blocking(move || {
            let mut toast = Toast::new(&app_id).title(&title_clone).text1(&body_clone);
            if let Some(hero) = hero_clone.as_deref() {
                let clean = normalize_toast_path(hero);
                toast = toast.hero(&clean, "Locket preview");
            }
            if let Some(avatar) = avatar_clone.as_deref() {
                let clean = normalize_toast_path(avatar);
                toast = toast.icon(&clean, IconCrop::Circular, "Avatar");
            }
            toast = toast.on_activated(move |_| {
                if let Some(win) = app_handle.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                    let _ = app_handle.emit_to("main", "app:main-visibility", true);
                }
                let _ = app_handle.emit(
                    "locket:navigate-tab",
                    NavigateTabEvent {
                        tab: target_tab.clone(),
                        peer_uid: peer_uid.clone(),
                    },
                );
                Ok(())
            });
            toast.show()
        })
        .await
        .map_err(|e| format!("Notification task failed: {e}"))?;

        if show_res.is_err() {
            use tauri_plugin_notification::NotificationExt;
            let _ = app.notification().builder().title(&title).body(&body).show();
        }
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        use notify_rust::{Hint, Notification};

        let _ = (&payload.target_tab, &payload.peer_uid);
        let hero_clone = hero_path.clone();
        let avatar_clone = avatar_path.clone();
        let title_clone = title.clone();
        let body_clone = body.clone();

        let show_res = tokio::task::spawn_blocking(move || {
            let mut n = Notification::new();
            n.appname("LocketDesk")
                .summary(&title_clone)
                .body(&body_clone)
                .hint(Hint::Category("im.received".to_string()));
            if let Some(avatar) = avatar_clone {
                n.icon(&avatar.to_string_lossy());
            } else {
                n.icon("keepframe-desktop");
            }
            if let Some(hero) = hero_clone {
                n.hint(Hint::ImagePath(hero.to_string_lossy().to_string()));
            }
            n.show()
        })
        .await;

        if !matches!(show_res, Ok(Ok(_))) {
            use tauri_plugin_notification::NotificationExt;
            let _ = app.notification().builder().title(&title).body(&body).show();
        }
        Ok(())
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        use tauri_plugin_notification::NotificationExt;
        let _ = (hero_path, avatar_path);
        let _ = app.notification().builder().title(&title).body(&body).show();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_windows_unc_prefix_for_toast_xml() {
        let p = Path::new(r"\\?\C:\Users\alice\AppData\Local\keepframe\hero_123.png");
        assert_eq!(
            normalize_toast_path(p),
            PathBuf::from(r"C:\Users\alice\AppData\Local\keepframe\hero_123.png")
        );
    }

    #[test]
    fn prunes_stale_notification_thumbnails_to_cap() {
        let tmp = std::env::temp_dir().join(format!(
            "keepframe_notif_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        for i in 0..6 {
            let f = tmp.join(format!("thumb_{i}.png"));
            std::fs::write(&f, b"png").unwrap();
        }
        prune_thumb_cache(&tmp, 3);
        let remaining = std::fs::read_dir(&tmp).unwrap().count();
        assert_eq!(remaining, 3);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
