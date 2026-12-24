use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::redirect::Policy;
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use tauri::State;

/// Hard upper bound on text/JSON API responses read into memory by `locket_http_request`.
const MAX_API_RESPONSE_BYTES: usize = 24 * 1024 * 1024;
/// Hard upper bound on binary request bodies uploaded through `locket_http_request`.
const MAX_API_REQUEST_BYTES: usize = 16 * 1024 * 1024;

/// Strict HTTPS host allowlist for Locket & Firebase backend APIs.
const ALLOWED_API_HOSTS: &[&str] = &[
    "api.locketcamera.com",
    "locket.cam",
    "locket.camera",
    "www.locketcamera.com",
    "identitytoolkit.googleapis.com",
    "www.googleapis.com",
    "securetoken.googleapis.com",
    "firestore.googleapis.com",
    "firebasestorage.googleapis.com",
    "storage.googleapis.com",
];

/// Strict HTTPS host allowlist for downloadable media saved to disk via `pick_and_save_remote_media`.
const ALLOWED_MEDIA_EXACT_HOSTS: &[&str] = &[
    "firebasestorage.googleapis.com",
    "storage.googleapis.com",
    "locketcamera.com",
    "www.locketcamera.com",
    "api.locketcamera.com",
    "lh3.googleusercontent.com",
];

fn has_valid_https_basics(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if !matches!(url.port(), None | Some(443)) {
        return false;
    }
    true
}

pub fn is_allowed_api_url(url: &Url) -> bool {
    if !has_valid_https_basics(url) {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    ALLOWED_API_HOSTS.contains(&lower.as_str())
}

pub fn validate_allowed_api_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|e| format!("URL không hợp lệ: {e}"))?;
    if !is_allowed_api_url(&parsed) {
        return Err(format!(
            "Chặn yêu cầu HTTP tới máy chủ ngoài danh sách tin cậy: {}",
            parsed.host_str().unwrap_or("<unknown>")
        ));
    }
    Ok(parsed)
}

pub fn is_allowed_media_url(url: &Url) -> bool {
    if !has_valid_https_basics(url) {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    ALLOWED_MEDIA_EXACT_HOSTS.contains(&lower.as_str())
        || lower.ends_with(".googleusercontent.com")
        || lower.ends_with(".locketcamera.com")
}

pub fn validate_allowed_media_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|e| format!("URL media không hợp lệ: {e}"))?;
    if !is_allowed_media_url(&parsed) {
        return Err(format!(
            "Chặn tải media từ nguồn ngoài danh sách tin cậy: {}",
            parsed.host_str().unwrap_or("<unknown>")
        ));
    }
    Ok(parsed)
}

pub struct HttpState {
    pub client: reqwest::Client,
    pub media_client: reqwest::Client,
}

impl Default for HttpState {
    fn default() -> Self {
        let api_redirect_policy = Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                return attempt.error("Too many HTTP redirects");
            }
            if is_allowed_api_url(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("Blocked redirect to untrusted host")
            }
        });

        let media_redirect_policy = Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                return attempt.error("Too many media HTTP redirects");
            }
            if is_allowed_media_url(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("Blocked media redirect to untrusted host")
            }
        });

        let client = reqwest::Client::builder()
            .use_rustls_tls()
            .redirect(api_redirect_policy)
            .connect_timeout(Duration::from_secs(15))
            .pool_idle_timeout(Duration::from_secs(45))
            .pool_max_idle_per_host(6)
            .timeout(Duration::from_secs(60))
            .build()
            .expect("failed to build reqwest api client");

        let media_client = reqwest::Client::builder()
            .use_rustls_tls()
            .redirect(media_redirect_policy)
            .connect_timeout(Duration::from_secs(15))
            .pool_idle_timeout(Duration::from_secs(45))
            .pool_max_idle_per_host(4)
            .timeout(Duration::from_secs(120))
            .build()
            .expect("failed to build reqwest media client");

        Self {
            client,
            media_client,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeHttpRequest {
    pub method: String,
    pub url: String,
    pub headers: Option<HashMap<String, String>>,
    pub body_text: Option<String>,
    pub body_base64: Option<String>,
    pub timeout_ms: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeHttpResponse {
    pub status: u16,
    pub headers: HashMap<String, String>,
    pub text: String,
}

#[tauri::command]
pub async fn locket_http_request(
    state: State<'_, HttpState>,
    req: NativeHttpRequest,
) -> Result<NativeHttpResponse, String> {
    let validated_url = validate_allowed_api_url(&req.url)?;
    let method = Method::from_bytes(req.method.to_uppercase().as_bytes())
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;

    let mut builder = state.client.request(method, validated_url);

    if let Some(timeout_ms) = req.timeout_ms {
        builder = builder.timeout(Duration::from_millis(timeout_ms.clamp(1_000, 120_000)));
    }

    if let Some(headers) = req.headers {
        let mut map = HeaderMap::new();
        for (k, v) in headers {
            // Disallow overriding Host header manually to prevent host-header smuggling.
            if k.eq_ignore_ascii_case("host") {
                continue;
            }
            let name = HeaderName::from_bytes(k.as_bytes())
                .map_err(|e| format!("Invalid header name '{k}': {e}"))?;
            let val = HeaderValue::from_str(&v)
                .map_err(|e| format!("Invalid header value for '{k}': {e}"))?;
            map.insert(name, val);
        }
        builder = builder.headers(map);
    }

    if let Some(b64) = req.body_base64 {
        let bytes = BASE64
            .decode(b64)
            .map_err(|e| format!("Failed to decode base64 body: {e}"))?;
        if bytes.len() > MAX_API_REQUEST_BYTES {
            return Err("Dữ liệu gửi lên vượt quá giới hạn 16 MB.".to_string());
        }
        builder = builder.body(bytes);
    } else if let Some(text) = req.body_text {
        if text.len() > MAX_API_REQUEST_BYTES {
            return Err("Dữ liệu văn bản gửi lên vượt quá giới hạn 16 MB.".to_string());
        }
        builder = builder.body(text);
    }

    let response = builder
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {e}"))?;

    let status = response.status().as_u16();
    let mut res_headers = HashMap::new();
    for (name, value) in response.headers() {
        if let Ok(s) = value.to_str() {
            res_headers.insert(name.as_str().to_lowercase(), s.to_string());
        }
    }

    let mut body_buf = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Failed reading HTTP body: {e}"))?;
        if body_buf.len().saturating_add(chunk.len()) > MAX_API_RESPONSE_BYTES {
            return Err("Phản hồi từ máy chủ vượt quá giới hạn an toàn 24 MB.".to_string());
        }
        body_buf.extend_from_slice(&chunk);
    }

    let text = String::from_utf8_lossy(&body_buf).into_owned();

    Ok(NativeHttpResponse {
        status,
        headers: res_headers,
        text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_trusted_locket_and_firebase_https_urls() {
        assert!(validate_allowed_api_url("https://api.locketcamera.com/getLatestMomentV2").is_ok());
        assert!(validate_allowed_api_url("https://locket.cam/alice").is_ok());
        assert!(validate_allowed_api_url(
            "https://firestore.googleapis.com/v1/projects/locket-4252a/databases/locket/documents"
        )
        .is_ok());
        assert!(validate_allowed_api_url(
            "https://firebasestorage.googleapis.com/v0/b/locket-img/o/test"
        )
        .is_ok());
        assert!(validate_allowed_api_url(
            "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=test"
        )
        .is_ok());
    }

    #[test]
    fn blocks_ssrf_non_https_and_untrusted_hosts() {
        let blocked = [
            "http://api.locketcamera.com/getLatestMomentV2",
            "http://127.0.0.1:8080/admin",
            "https://127.0.0.1/admin",
            "http://169.254.169.254/latest/meta-data/",
            "https://localhost:1420/",
            "https://evil.example/steal",
            "https://api.locketcamera.com.evil.example/x",
            "https://user:pass@api.locketcamera.com/x",
            "https://api.locketcamera.com:8443/x",
            "file:///etc/passwd",
        ];
        for url in blocked {
            assert!(
                validate_allowed_api_url(url).is_err(),
                "Expected URL to be blocked: {url}"
            );
        }
    }

    #[test]
    fn media_url_validator_allows_cdn_and_blocks_untrusted() {
        assert!(validate_allowed_media_url(
            "https://firebasestorage.googleapis.com/v0/b/locket-img/o/a.webp?alt=media"
        )
        .is_ok());
        assert!(validate_allowed_media_url("https://lh3.googleusercontent.com/a/avatar").is_ok());
        assert!(validate_allowed_media_url("http://firebasestorage.googleapis.com/a.webp").is_err());
        assert!(validate_allowed_media_url("https://tracker.evil.example/pixel.png").is_err());
        assert!(validate_allowed_media_url("https://192.168.1.1/secret.jpg").is_err());
    }
}
