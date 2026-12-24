use futures_util::{SinkExt, StreamExt};
use reqwest::Url;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;
use tokio::task::JoinHandle;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::header::{HeaderName, HeaderValue};
use tokio_tungstenite::tungstenite::Message;

const MAX_WS_FRAME_BYTES: usize = 1024 * 1024;
const WS_PING_INTERVAL_SECS: u64 = 25;
const WS_PONG_TIMEOUT_SECS: u64 = 12;
const WS_MAX_RECONNECT_ATTEMPTS: u32 = 8;

pub struct WsManager {
    active_task: Arc<Mutex<Option<JoinHandle<()>>>>,
    generation: Arc<AtomicU64>,
}

impl Default for WsManager {
    fn default() -> Self {
        Self {
            active_task: Arc::new(Mutex::new(None)),
            generation: Arc::new(AtomicU64::new(0)),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WsStatusPayload {
    pub state: String,
    pub detail: Option<String>,
    pub attempt: u32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WsMessagePayload {
    pub raw: String,
}

pub fn validate_allowed_ws_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|e| format!("Invalid WebSocket URL: {e}"))?;
    if parsed.scheme() != "wss" {
        return Err("Chặn WebSocket không mã hóa (chỉ cho phép wss://).".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL WebSocket không hợp lệ.".to_string());
    }
    if !matches!(parsed.port(), None | Some(443)) {
        return Err("Chặn cổng WebSocket không hợp lệ.".to_string());
    }
    let host_ok = parsed
        .host_str()
        .map(|h| h.eq_ignore_ascii_case("api.locketcamera.com"))
        .unwrap_or(false);
    let path_ok = parsed.path() == "/wss_v2/chat" || parsed.path().starts_with("/wss_v2/chat/");
    if !host_ok || !path_ok {
        return Err("Chặn kết nối WebSocket tới địa chỉ ngoài máy chủ chat Locket.".to_string());
    }
    Ok(parsed)
}

fn compute_reconnect_delay_ms(attempt: u32) -> u64 {
    let exp = 1u64 << attempt.min(5);
    let base_ms = (exp * 1_000).min(30_000);
    // Deterministic lightweight jitter (0..350 ms) to avoid thundering-herd reconnects
    let jitter = (u64::from(attempt).wrapping_mul(137) % 350) + 50;
    (base_ms + jitter).min(30_000)
}

fn is_auth_rejection_error(err_text: &str) -> bool {
    let lower = err_text.to_ascii_lowercase();
    lower.contains("401")
        || lower.contains("403")
        || lower.contains("unauthorized")
        || lower.contains("forbidden")
}

fn build_ws_request(
    validated_url: &Url,
    headers: &HashMap<String, String>,
) -> Result<tokio_tungstenite::tungstenite::http::Request<()>, String> {
    let mut request = validated_url
        .as_str()
        .into_client_request()
        .map_err(|e| format!("Invalid WebSocket URL: {e}"))?;

    for (k, v) in headers {
        if k.eq_ignore_ascii_case("host") {
            continue;
        }
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            request.headers_mut().insert(name, val);
        }
    }
    Ok(request)
}

#[tauri::command]
pub async fn chat_ws_connect(
    app: AppHandle,
    manager: State<'_, WsManager>,
    url: String,
    headers: HashMap<String, String>,
) -> Result<(), String> {
    let validated_url = validate_allowed_ws_url(&url)?;
    // Validate request construction up front before spawning supervisor
    let _ = build_ws_request(&validated_url, &headers)?;

    let my_gen = manager.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let gen_ref = Arc::clone(&manager.generation);

    {
        let mut guard = manager.active_task.lock().await;
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }

    let handle = tokio::spawn(async move {
        let mut attempt: u32 = 0;

        loop {
            if gen_ref.load(Ordering::SeqCst) != my_gen {
                break;
            }

            let state_label = if attempt == 0 {
                "connecting"
            } else {
                "reconnecting"
            };
            let _ = app.emit(
                "chat:ws-status",
                WsStatusPayload {
                    state: state_label.into(),
                    detail: None,
                    attempt,
                },
            );

            let Ok(request) = build_ws_request(&validated_url, &headers) else {
                break;
            };

            match connect_async(request).await {
                Ok((ws_stream, _)) => {
                    attempt = 0;
                    let _ = app.emit(
                        "chat:ws-status",
                        WsStatusPayload {
                            state: "connected".into(),
                            detail: None,
                            attempt: 0,
                        },
                    );

                    let (mut write, mut read) = ws_stream.split();
                    let mut ping_ticker =
                        tokio::time::interval(Duration::from_secs(WS_PING_INTERVAL_SECS));
                    ping_ticker.tick().await; // consume immediate first tick
                    let mut last_activity = Instant::now();
                    let mut awaiting_pong_since: Option<Instant> = None;

                    loop {
                        if gen_ref.load(Ordering::SeqCst) != my_gen {
                            let _ = write.close().await;
                            return;
                        }

                        tokio::select! {
                            _ = ping_ticker.tick() => {
                                if let Some(sent_at) = awaiting_pong_since {
                                    if sent_at.elapsed() >= Duration::from_secs(WS_PONG_TIMEOUT_SECS) {
                                        // Stale half-open connection (e.g. after sleep/wake) -> force reconnect
                                        break;
                                    }
                                }
                                if last_activity.elapsed() >= Duration::from_secs(WS_PING_INTERVAL_SECS) {
                                    if write.send(Message::Ping(Vec::new().into())).await.is_err() {
                                        break;
                                    }
                                    awaiting_pong_since = Some(Instant::now());
                                }
                            }
                            next_msg = read.next() => {
                                match next_msg {
                                    Some(Ok(Message::Text(txt))) => {
                                        last_activity = Instant::now();
                                        awaiting_pong_since = None;
                                        if txt.len() <= MAX_WS_FRAME_BYTES {
                                            let _ = app.emit(
                                                "chat:ws-message",
                                                WsMessagePayload {
                                                    raw: txt.to_string(),
                                                },
                                            );
                                        }
                                    }
                                    Some(Ok(Message::Binary(bin))) => {
                                        last_activity = Instant::now();
                                        awaiting_pong_since = None;
                                        if bin.len() <= MAX_WS_FRAME_BYTES {
                                            if let Ok(txt) = String::from_utf8(bin.to_vec()) {
                                                let _ = app.emit("chat:ws-message", WsMessagePayload { raw: txt });
                                            }
                                        }
                                    }
                                    Some(Ok(Message::Ping(payload))) => {
                                        last_activity = Instant::now();
                                        let _ = write.send(Message::Pong(payload)).await;
                                    }
                                    Some(Ok(Message::Pong(_))) => {
                                        last_activity = Instant::now();
                                        awaiting_pong_since = None;
                                    }
                                    Some(Ok(Message::Close(_))) | None => {
                                        break;
                                    }
                                    Some(Err(err)) => {
                                        let err_s = err.to_string();
                                        let _ = app.emit(
                                            "chat:ws-status",
                                            WsStatusPayload {
                                                state: "error".into(),
                                                detail: Some(err_s),
                                                attempt,
                                            },
                                        );
                                        break;
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                }
                Err(err) => {
                    let err_s = err.to_string();
                    if is_auth_rejection_error(&err_s) {
                        // Pause auto-reconnect and ask frontend to refresh Firebase ID token cleanly
                        let _ = app.emit(
                            "chat:ws-auth-expired",
                            WsStatusPayload {
                                state: "auth_expired".into(),
                                detail: Some(err_s),
                                attempt,
                            },
                        );
                        return;
                    }
                    let _ = app.emit(
                        "chat:ws-status",
                        WsStatusPayload {
                            state: "error".into(),
                            detail: Some(err_s),
                            attempt,
                        },
                    );
                }
            }

            if gen_ref.load(Ordering::SeqCst) != my_gen {
                break;
            }

            attempt = attempt.saturating_add(1);
            if attempt > WS_MAX_RECONNECT_ATTEMPTS {
                let _ = app.emit(
                    "chat:ws-status",
                    WsStatusPayload {
                        state: "disconnected".into(),
                        detail: Some("Đã chuyển sang đồng bộ nền định kỳ do mạng gián đoạn.".into()),
                        attempt,
                    },
                );
                break;
            }

            let delay_ms = compute_reconnect_delay_ms(attempt - 1);
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
        }
    });

    let mut guard = manager.active_task.lock().await;
    *guard = Some(handle);
    Ok(())
}

#[tauri::command]
pub async fn chat_ws_disconnect(
    app: AppHandle,
    manager: State<'_, WsManager>,
) -> Result<(), String> {
    manager.generation.fetch_add(1, Ordering::SeqCst);
    let mut guard = manager.active_task.lock().await;
    if let Some(handle) = guard.take() {
        handle.abort();
    }
    let _ = app.emit(
        "chat:ws-status",
        WsStatusPayload {
            state: "disconnected".into(),
            detail: None,
            attempt: 0,
        },
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{compute_reconnect_delay_ms, is_auth_rejection_error, validate_allowed_ws_url};

    #[test]
    fn allows_only_official_locket_chat_wss_endpoint() {
        assert!(validate_allowed_ws_url(
            "wss://api.locketcamera.com/wss_v2/chat?otherUserId=b&userId=a"
        )
        .is_ok());

        let blocked = [
            "ws://api.locketcamera.com/wss_v2/chat",
            "ws://127.0.0.1:9222/devtools/browser",
            "wss://evil.example/wss_v2/chat",
            "wss://api.locketcamera.com/other_path",
            "wss://api.locketcamera.com:8443/wss_v2/chat",
            "wss://user@api.locketcamera.com/wss_v2/chat",
        ];
        for u in blocked {
            assert!(
                validate_allowed_ws_url(u).is_err(),
                "Expected WebSocket URL to be blocked: {u}"
            );
        }
    }

    #[test]
    fn reconnect_backoff_scales_and_caps_safely() {
        let d0 = compute_reconnect_delay_ms(0);
        let d1 = compute_reconnect_delay_ms(1);
        let d2 = compute_reconnect_delay_ms(2);
        let d9 = compute_reconnect_delay_ms(9);
        assert!((1_000..=1_400).contains(&d0));
        assert!(d1 > d0);
        assert!(d2 > d1);
        assert!(d9 <= 30_000);
    }

    #[test]
    fn classifies_auth_rejection_errors_for_token_refresh() {
        assert!(is_auth_rejection_error("HTTP error: 401 Unauthorized"));
        assert!(is_auth_rejection_error("HTTP error: 403 Forbidden"));
        assert!(!is_auth_rejection_error("connection reset by peer"));
    }
}
