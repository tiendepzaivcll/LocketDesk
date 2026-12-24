use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::HashSet;
use std::fs::File;
use std::io::{Cursor, Read, Seek};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use zip::ZipArchive;

use crate::http::HttpState;

const LOCKET_BUNDLE_ID: &str = "com.locket.Locket";
const LOCKET_FIREBASE_PROJECT_ID: &str = "locket-4252a";
const FIREBASE_PROJECT_CONFIG_URL: &str =
    "https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig";
const SESSION_ENC_FORMAT: &str = "keepframe-session-enc-v1";
const SESSION_ENC_AAD: &[u8] = b"keepframe-session-v1";
const MAX_PLAIN_CONFIG_BYTES: u64 = 20 * 1024 * 1024;
const MAX_ZIP_CERT_BYTES: usize = 512 * 1024;
const MAX_ZIP_ENTRY_BYTES: usize = 40 * 1024 * 1024;
const MAX_ZIP_NESTED_APK_BYTES: usize = 140 * 1024 * 1024;
const MAX_ZIP_TOTAL_SCAN_BYTES: usize = 250 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
struct EncryptedSessionEnvelope {
    format: String,
    backend: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    nonce: Option<String>,
    ciphertext: String,
}

#[derive(Debug)]
struct ScanBudget {
    remaining_bytes: usize,
}

impl ScanBudget {
    fn new(max_bytes: usize) -> Self {
        Self {
            remaining_bytes: max_bytes,
        }
    }
}

/// Reads at most `max_entry_bytes` (and never exceeding `budget.remaining_bytes`) from `reader`,
/// defending against forged ZIP `uncompressed_size` headers and cumulative zip-bomb amplification.
fn read_bounded_bytes<R: Read>(
    reader: &mut R,
    max_entry_bytes: usize,
    budget: &mut ScanBudget,
) -> Result<Option<Vec<u8>>, String> {
    let cap = max_entry_bytes.min(budget.remaining_bytes);
    if cap == 0 {
        return Err("Gói cài đặt vượt quá ngân sách giải nén an toàn (250 MB).".to_string());
    }
    let mut buf = Vec::new();
    let mut limited = reader.take((cap as u64).saturating_add(1));
    limited
        .read_to_end(&mut buf)
        .map_err(|e| format!("Không thể đọc dữ liệu bên trong gói cài đặt: {e}"))?;
    if buf.len() > cap {
        if cap < max_entry_bytes {
            return Err("Gói cài đặt vượt quá ngân sách giải nén an toàn (250 MB).".to_string());
        }
        return Ok(None);
    }
    budget.remaining_bytes = budget.remaining_bytes.saturating_sub(buf.len());
    Ok(Some(buf))
}

#[allow(dead_code)]
fn encrypt_aes256_gcm(key_bytes: &[u8; 32], plaintext: &[u8]) -> Result<([u8; 12], Vec<u8>), String> {
    let rng = SystemRandom::new();
    let mut nonce_bytes = [0u8; 12];
    rng.fill(&mut nonce_bytes)
        .map_err(|_| "Không thể tạo nonce ngẫu nhiên cho phiên đăng nhập.".to_string())?;
    let unbound = UnboundKey::new(&AES_256_GCM, key_bytes)
        .map_err(|_| "Khóa AES-256-GCM không hợp lệ.".to_string())?;
    let key = LessSafeKey::new(unbound);
    let mut in_out = plaintext.to_vec();
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce_bytes),
        Aad::from(SESSION_ENC_AAD),
        &mut in_out,
    )
    .map_err(|_| "Không thể mã hóa phiên đăng nhập.".to_string())?;
    Ok((nonce_bytes, in_out))
}

#[allow(dead_code)]
fn decrypt_aes256_gcm(
    key_bytes: &[u8; 32],
    nonce_bytes: &[u8],
    ciphertext: &[u8],
) -> Result<Vec<u8>, String> {
    let nonce_arr: [u8; 12] = nonce_bytes
        .try_into()
        .map_err(|_| "Nonce giải mã phiên không hợp lệ.".to_string())?;
    let unbound = UnboundKey::new(&AES_256_GCM, key_bytes)
        .map_err(|_| "Khóa AES-256-GCM không hợp lệ.".to_string())?;
    let key = LessSafeKey::new(unbound);
    let mut in_out = ciphertext.to_vec();
    let plain = key
        .open_in_place(
            Nonce::assume_unique_for_key(nonce_arr),
            Aad::from(SESSION_ENC_AAD),
            &mut in_out,
        )
        .map_err(|_| "Giải mã phiên thất bại (dữ liệu bị sửa đổi hoặc sai khóa).".to_string())?;
    Ok(plain.to_vec())
}

#[cfg(target_os = "windows")]
mod win_dpapi {
    use super::SESSION_ENC_AAD;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    pub fn protect(plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = plaintext.to_vec();
        let mut entropy = SESSION_ENC_AAD.to_vec();
        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(input.len())
                .map_err(|_| "Dữ liệu phiên quá lớn để mã hóa DPAPI.".to_string())?,
            pbData: input.as_mut_ptr(),
        };
        let entropy_blob = CRYPT_INTEGER_BLOB {
            cbData: entropy.len() as u32,
            pbData: entropy.as_mut_ptr(),
        };
        let mut out_blob = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        };

        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                std::ptr::null(),
                &entropy_blob,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pbData.is_null() {
            return Err("Mã hóa Windows DPAPI thất bại.".to_string());
        }
        let result = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
            let copied = slice.to_vec();
            LocalFree(out_blob.pbData.cast());
            copied
        };
        Ok(result)
    }

    pub fn unprotect(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = ciphertext.to_vec();
        let mut entropy = SESSION_ENC_AAD.to_vec();
        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(input.len())
                .map_err(|_| "Dữ liệu mã hóa DPAPI không hợp lệ.".to_string())?,
            pbData: input.as_mut_ptr(),
        };
        let entropy_blob = CRYPT_INTEGER_BLOB {
            cbData: entropy.len() as u32,
            pbData: entropy.as_mut_ptr(),
        };
        let mut out_blob = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        };

        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                std::ptr::null_mut(),
                &entropy_blob,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pbData.is_null() {
            return Err("Giải mã Windows DPAPI thất bại.".to_string());
        }
        let result = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
            let copied = slice.to_vec();
            LocalFree(out_blob.pbData.cast());
            copied
        };
        Ok(result)
    }
}

#[cfg(target_os = "linux")]
mod linux_keyring {
    use super::BASE64;
    use base64::Engine;
    use ring::rand::{SecureRandom, SystemRandom};
    use std::io::Write;
    use std::process::{Command, Stdio};

    const SERVICE: &str = "com.keepframe.desktop";
    const ACCOUNT: &str = "session-master-key";

    fn decode_key_b64(raw: &str) -> Option<[u8; 32]> {
        let decoded = BASE64.decode(raw.trim()).ok()?;
        decoded.try_into().ok()
    }

    pub fn lookup_key() -> Option<[u8; 32]> {
        if std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_none() {
            return None;
        }
        let out = Command::new("secret-tool")
            .args(["lookup", "service", SERVICE, "account", ACCOUNT])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        decode_key_b64(&String::from_utf8_lossy(&out.stdout))
    }

    pub fn lookup_or_create_key() -> Option<[u8; 32]> {
        if let Some(existing) = lookup_key() {
            return Some(existing);
        }
        if std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_none() {
            return None;
        }
        let rng = SystemRandom::new();
        let mut key = [0u8; 32];
        rng.fill(&mut key).ok()?;
        let encoded = BASE64.encode(key);

        let mut child = Command::new("secret-tool")
            .args([
                "store",
                "--label=Keepframe Session Master Key",
                "service",
                SERVICE,
                "account",
                ACCOUNT,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;

        if let Some(mut stdin) = child.stdin.take() {
            // Pass key strictly via stdin so it never appears in process argv (`ps aux`).
            stdin.write_all(encoded.as_bytes()).ok()?;
        }
        let status = child.wait().ok()?;
        if status.success() {
            Some(key)
        } else {
            None
        }
    }
}

fn protect_session_json(plaintext_json: &str) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let ciphertext = win_dpapi::protect(plaintext_json.as_bytes())?;
        let env = EncryptedSessionEnvelope {
            format: SESSION_ENC_FORMAT.to_string(),
            backend: "windows-dpapi".to_string(),
            nonce: None,
            ciphertext: BASE64.encode(ciphertext),
        };
        serde_json::to_string_pretty(&env)
            .map_err(|e| format!("Failed serializing encrypted session: {e}"))
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(key) = linux_keyring::lookup_or_create_key() {
            let (nonce, ciphertext) = encrypt_aes256_gcm(&key, plaintext_json.as_bytes())?;
            let env = EncryptedSessionEnvelope {
                format: SESSION_ENC_FORMAT.to_string(),
                backend: "linux-keyring-aes256gcm".to_string(),
                nonce: Some(BASE64.encode(nonce)),
                ciphertext: BASE64.encode(ciphertext),
            };
            return serde_json::to_string_pretty(&env)
                .map_err(|e| format!("Failed serializing encrypted session: {e}"));
        }
        // Fallback when no desktop Secret Service keyring is available (protected by 0600 mode).
        Ok(plaintext_json.to_string())
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(plaintext_json.to_string())
    }
}

/// Returns `(plaintext_json, needs_migration_to_encrypted)`.
fn unprotect_session_json(raw_stored: &str) -> Result<(String, bool), String> {
    if let Ok(env) = serde_json::from_str::<EncryptedSessionEnvelope>(raw_stored) {
        if env.format == SESSION_ENC_FORMAT {
            let ct = BASE64
                .decode(env.ciphertext.trim())
                .map_err(|e| format!("Failed decoding encrypted session payload: {e}"))?;
            match env.backend.as_str() {
                "windows-dpapi" => {
                    #[cfg(target_os = "windows")]
                    {
                        let plain = win_dpapi::unprotect(&ct)?;
                        let text = String::from_utf8(plain)
                            .map_err(|e| format!("Invalid UTF-8 in decrypted session: {e}"))?;
                        return Ok((text, false));
                    }
                    #[cfg(not(target_os = "windows"))]
                    {
                        return Err(
                            "Phiên đăng nhập được mã hóa bằng Windows DPAPI trên hệ điều hành khác."
                                .to_string(),
                        );
                    }
                }
                "linux-keyring-aes256gcm" => {
                    #[cfg(target_os = "linux")]
                    {
                        let key = linux_keyring::lookup_key().ok_or_else(|| {
                            "Không tìm thấy khóa giải mã phiên trong Linux Keyring.".to_string()
                        })?;
                        let nonce_b64 = env
                            .nonce
                            .as_deref()
                            .ok_or_else(|| "Thiếu nonce giải mã phiên.".to_string())?;
                        let nonce = BASE64
                            .decode(nonce_b64.trim())
                            .map_err(|e| format!("Nonce phiên không hợp lệ: {e}"))?;
                        let plain = decrypt_aes256_gcm(&key, &nonce, &ct)?;
                        let text = String::from_utf8(plain)
                            .map_err(|e| format!("Invalid UTF-8 in decrypted session: {e}"))?;
                        return Ok((text, false));
                    }
                    #[cfg(not(target_os = "linux"))]
                    {
                        return Err(
                            "Phiên đăng nhập được mã hóa bằng Linux Keyring trên hệ điều hành khác."
                                .to_string(),
                        );
                    }
                }
                other => {
                    return Err(format!("Unsupported session encryption backend: {other}"));
                }
            }
        }
    }

    // Legacy plaintext session.json -> return transparently and auto-migrate on save.
    Ok((raw_stored.to_string(), true))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FirebaseKeyConfig {
    pub api_key: String,
    pub platform: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub android_cert_sha1: Option<String>,
}

#[derive(Debug, Default)]
struct ScanResult {
    keys: Vec<String>,
    seen_keys: HashSet<String>,
    cert_sha1s: Vec<String>,
    seen_certs: HashSet<String>,
}

impl ScanResult {
    fn push_key(&mut self, key: String) {
        if self.seen_keys.insert(key.clone()) {
            self.keys.push(key);
        }
    }

    fn push_cert(&mut self, sha1_upper: String) {
        if self.seen_certs.insert(sha1_upper.clone()) {
            self.cert_sha1s.push(sha1_upper);
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountSummary {
    pub uid: String,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub profile_picture_url: Option<String>,
    #[serde(default)]
    pub added_at_ms: u64,
    #[serde(default)]
    pub last_used_at_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountProfileUpdate {
    pub uid: String,
    pub display_name: Option<String>,
    pub username: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub profile_picture_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountsVault {
    pub version: u32,
    pub active_uid: Option<String>,
    #[serde(default)]
    pub accounts: Vec<AccountSummary>,
}

fn now_unix_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn validate_safe_account_uid(uid: &str) -> Result<String, String> {
    let trimmed = uid.trim();
    if trimmed.is_empty()
        || trimmed.len() > 128
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Mã tài khoản (UID) không hợp lệ.".to_string());
    }
    Ok(trimmed.to_string())
}

fn app_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating app data dir: {e}"))?;
    Ok(dir)
}

fn accounts_vault_path(base_dir: &Path) -> PathBuf {
    base_dir.join("accounts.json")
}

fn sessions_dir(base_dir: &Path) -> Result<PathBuf, String> {
    let dir = base_dir.join("sessions");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating sessions dir: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    }
    Ok(dir)
}

fn account_session_path(base_dir: &Path, uid: &str) -> Result<PathBuf, String> {
    let safe_uid = validate_safe_account_uid(uid)?;
    Ok(sessions_dir(base_dir)?.join(format!("{safe_uid}.json")))
}

fn legacy_session_path(base_dir: &Path) -> PathBuf {
    base_dir.join("session.json")
}

fn app_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_dir(app)?.join("config.json"))
}

fn logged_out_marker(base_dir: &Path) -> PathBuf {
    base_dir.join("logged-out.flag")
}

/// Dev-only helper for reading `.env` / `.keepframe-session.json` from the local workspace.
/// Disabled in release builds to prevent untrusted working-directory search path injection (CWE-426).
#[cfg(debug_assertions)]
fn workspace_candidate(filename: &str) -> Option<PathBuf> {
    let cwd = std::env::current_dir().ok()?;
    let candidates = [
        cwd.join(filename),
        cwd.join("..").join(filename),
        cwd.join("../..").join(filename),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn is_valid_api_key_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

fn validate_firebase_api_key(key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    if trimmed.len() < 30 || trimmed.len() > 64 {
        return Err(
            "Độ dài Firebase API key không hợp lệ (thường gồm 39 ký tự bắt đầu bằng AIza).".into(),
        );
    }
    if !trimmed.starts_with("AIza") || !trimmed.bytes().all(is_valid_api_key_char) {
        return Err(
            "Firebase API key không đúng định dạng (phải bắt đầu bằng 'AIza' và chỉ gồm chữ, số, '-', '_')."
                .into(),
        );
    }
    Ok(trimmed.to_string())
}

fn restrict_sensitive_file_permissions(path: &std::path::Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

fn persist_firebase_key_config(app: &AppHandle, cfg: &FirebaseKeyConfig) -> Result<(), String> {
    let path = app_config_path(app)?;
    let mut obj = if path.exists() {
        std::fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default()
    } else {
        serde_json::Map::new()
    };

    obj.insert(
        "firebaseApiKey".to_string(),
        serde_json::Value::String(cfg.api_key.clone()),
    );
    obj.insert(
        "firebaseKeyPlatform".to_string(),
        serde_json::Value::String(cfg.platform.clone()),
    );
    match &cfg.android_cert_sha1 {
        Some(sha1) => {
            obj.insert(
                "firebaseAndroidCertSha1".to_string(),
                serde_json::Value::String(sha1.clone()),
            );
        }
        None => {
            obj.remove("firebaseAndroidCertSha1");
        }
    }

    let serialized = serde_json::to_string_pretty(&serde_json::Value::Object(obj))
        .map_err(|e| format!("Failed serializing config.json: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serialized).map_err(|e| format!("Failed writing config.json: {e}"))?;
    restrict_sensitive_file_permissions(&tmp);
    std::fs::rename(&tmp, &path).map_err(|e| format!("Failed saving config.json: {e}"))?;
    restrict_sensitive_file_permissions(&path);
    Ok(())
}

/// Collects all unique 39-char Google Firebase API keys (`AIza` + 35 `[A-Za-z0-9_-]`)
/// with non-identifier boundaries in UTF-8/ASCII and UTF-16LE buffers.
fn collect_firebase_keys_in_bytes(buf: &[u8], out: &mut ScanResult) {
    const PREFIX: &[u8; 4] = b"AIza";
    const KEY_LEN: usize = 39;

    if buf.len() >= KEY_LEN {
        let mut i = 0;
        while i + KEY_LEN <= buf.len() {
            if &buf[i..i + 4] == PREFIX {
                let before_ok = i == 0 || !is_valid_api_key_char(buf[i - 1]);
                let after_ok = i + KEY_LEN == buf.len() || !is_valid_api_key_char(buf[i + KEY_LEN]);
                if before_ok
                    && after_ok
                    && buf[i + 4..i + KEY_LEN]
                        .iter()
                        .all(|&b| is_valid_api_key_char(b))
                {
                    if let Ok(s) = std::str::from_utf8(&buf[i..i + KEY_LEN]) {
                        out.push_key(s.to_string());
                    }
                    i += KEY_LEN;
                    continue;
                }
            }
            i += 1;
        }
    }

    // UTF-16LE scan (e.g. Android binary XML / resources.arsc string pools)
    const PREFIX_U16: &[u8; 8] = b"A\x00I\x00z\x00a\x00";
    const KEY_U16_LEN: usize = KEY_LEN * 2;
    if buf.len() >= KEY_U16_LEN {
        let mut i = 0;
        while i + KEY_U16_LEN <= buf.len() {
            if &buf[i..i + 8] == PREFIX_U16 {
                let before_ok = i < 2
                    || buf[i - 1] != 0
                    || !is_valid_api_key_char(buf[i - 2]);
                let after_ok = i + KEY_U16_LEN + 1 >= buf.len()
                    || buf[i + KEY_U16_LEN + 1] != 0
                    || !is_valid_api_key_char(buf[i + KEY_U16_LEN]);
                if before_ok && after_ok {
                    let mut chars = Vec::with_capacity(KEY_LEN);
                    let mut valid = true;
                    for k in 0..KEY_LEN {
                        let lo = buf[i + k * 2];
                        let hi = buf[i + k * 2 + 1];
                        if hi != 0 || !is_valid_api_key_char(lo) {
                            valid = false;
                            break;
                        }
                        chars.push(lo);
                    }
                    if valid {
                        if let Ok(s) = String::from_utf8(chars) {
                            out.push_key(s);
                        }
                        i += KEY_U16_LEN;
                        continue;
                    }
                }
            }
            i += 1;
        }
    }
}

fn sha1_upper_hex(bytes: &[u8]) -> String {
    let digest = Sha1::digest(bytes);
    let mut out = String::with_capacity(40);
    for b in digest {
        out.push_str(&format!("{b:02X}"));
    }
    out
}

/// Parses one ASN.1 DER TLV header starting at `offset`, returning `(tag, content_start, content_end)`.
fn parse_der_tlv(data: &[u8], offset: usize) -> Option<(u8, usize, usize)> {
    if offset + 2 > data.len() {
        return None;
    }
    let tag = data[offset];
    let len_byte = data[offset + 1];
    let (len, content_start) = if len_byte < 0x80 {
        (len_byte as usize, offset + 2)
    } else {
        let num_bytes = (len_byte & 0x7F) as usize;
        if num_bytes == 0 || num_bytes > 4 || offset + 2 + num_bytes > data.len() {
            return None;
        }
        let mut len: usize = 0;
        for b in &data[offset + 2..offset + 2 + num_bytes] {
            len = (len << 8) | (*b as usize);
        }
        (len, offset + 2 + num_bytes)
    };
    let content_end = content_start.checked_add(len)?;
    if content_end > data.len() {
        return None;
    }
    Some((tag, content_start, content_end))
}

/// Checks whether a DER slice matches RFC 5280 `Certificate ::= SEQUENCE { tbsCertificate SEQUENCE, signatureAlgorithm SEQUENCE, signatureValue BIT STRING }`.
fn is_der_x509_certificate(data: &[u8], start: usize, end: usize) -> bool {
    let Some((tag, c_start, c_end)) = parse_der_tlv(data, start) else {
        return false;
    };
    if tag != 0x30 || c_end != end {
        return false;
    }
    // Child 1: tbsCertificate (SEQUENCE, at least 64 bytes)
    let Some((t1, s1, e1)) = parse_der_tlv(data, c_start) else {
        return false;
    };
    if t1 != 0x30 || e1.saturating_sub(s1) < 64 {
        return false;
    }
    // Child 2: signatureAlgorithm (SEQUENCE)
    let Some((t2, _, e2)) = parse_der_tlv(data, e1) else {
        return false;
    };
    if t2 != 0x30 {
        return false;
    }
    // Child 3: signatureValue (BIT STRING) ending cleanly at certificate end
    let Some((t3, _, e3)) = parse_der_tlv(data, e2) else {
        return false;
    };
    t3 == 0x03 && e3 == c_end
}

/// Walks a DER PKCS#7 / CMS SignedData blob (`META-INF/*.RSA`, `*.DSA`, `*.EC`)
/// and extracts the SHA-1 fingerprint of every embedded X.509 certificate.
fn extract_x509_sha1s_from_pkcs7(data: &[u8], out: &mut ScanResult) {
    fn walk(data: &[u8], start: usize, end: usize, depth: u8, out: &mut ScanResult) {
        if depth > 10 || start >= end {
            return;
        }
        let mut cursor = start;
        while cursor < end {
            let Some((tag, c_start, c_end)) = parse_der_tlv(data, cursor) else {
                break;
            };
            if c_end > end {
                break;
            }
            if tag == 0x30 && is_der_x509_certificate(data, cursor, c_end) {
                out.push_cert(sha1_upper_hex(&data[cursor..c_end]));
            } else if (tag & 0x20) != 0 {
                // Constructed tag (SEQUENCE, SET, context-specific constructed [0]..[n])
                walk(data, c_start, c_end, depth + 1, out);
            }
            cursor = c_end;
        }
    }
    walk(data, 0, data.len(), 0, out);
}

fn read_u32_le(data: &[u8], off: usize) -> Option<u32> {
    let slice: [u8; 4] = data.get(off..off + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(slice))
}

fn read_u64_le(data: &[u8], off: usize) -> Option<u64> {
    let slice: [u8; 8] = data.get(off..off + 8)?.try_into().ok()?;
    Some(u64::from_le_bytes(slice))
}

/// Extracts X.509 signing certificate SHA-1s from APK Signature Scheme v2/v3 (`APK Sig Block 42`).
fn extract_x509_sha1s_from_apk_sig_block<R: Read + Seek>(reader: &mut R, out: &mut ScanResult) {
    let Ok(file_len) = reader.seek(std::io::SeekFrom::End(0)) else {
        return;
    };
    if file_len < 64 {
        return;
    }

    // Read tail (up to 65558 bytes) to locate ZIP End of Central Directory (EOCD)
    let tail_len = file_len.min(65558) as usize;
    let tail_start = file_len - tail_len as u64;
    if reader.seek(std::io::SeekFrom::Start(tail_start)).is_err() {
        return;
    }
    let mut tail = vec![0u8; tail_len];
    if reader.read_exact(&mut tail).is_err() {
        return;
    }

    let mut cd_offset: Option<u64> = None;
    for i in (0..=tail.len().saturating_sub(22)).rev() {
        if tail[i..i + 4] == [0x50, 0x4b, 0x05, 0x06] {
            if let Some(off) = read_u32_le(&tail, i + 16) {
                cd_offset = Some(off as u64);
                break;
            }
        }
    }
    let Some(cd_off) = cd_offset else {
        return;
    };
    if cd_off < 32 || cd_off > file_len {
        return;
    }

    // Check 24-byte footer right before Central Directory: [u64 size][16-byte "APK Sig Block 42"]
    if reader.seek(std::io::SeekFrom::Start(cd_off - 24)).is_err() {
        return;
    }
    let mut footer = [0u8; 24];
    if reader.read_exact(&mut footer).is_err() {
        return;
    }
    if &footer[8..24] != b"APK Sig Block 42" {
        return;
    }
    let Some(block_size) = read_u64_le(&footer, 0) else {
        return;
    };
    if block_size < 24 || block_size > 16 * 1024 * 1024 || block_size + 8 > cd_off {
        return;
    }

    let pairs_start = cd_off - block_size;
    let pairs_len = (block_size - 24) as usize;
    if reader.seek(std::io::SeekFrom::Start(pairs_start)).is_err() {
        return;
    }
    let mut pairs = vec![0u8; pairs_len];
    if reader.read_exact(&mut pairs).is_err() {
        return;
    }

    let mut pos = 0usize;
    while pos + 12 <= pairs.len() {
        let Some(entry_len) = read_u64_le(&pairs, pos) else {
            break;
        };
        let entry_len = entry_len as usize;
        if entry_len < 4 || pos + 8 + entry_len > pairs.len() {
            break;
        }
        let Some(id) = read_u32_le(&pairs, pos + 8) else {
            break;
        };
        let value = &pairs[pos + 12..pos + 8 + entry_len];
        // APK Signature Scheme v2 (0x7109871a) or v3 (0xf05368c0)
        if id == 0x7109_871a || id == 0xf053_68c0 {
            parse_v2_v3_signers(value, out);
        }
        pos += 8 + entry_len;
    }
}

fn parse_v2_v3_signers(block: &[u8], out: &mut ScanResult) {
    let Some(signers_len) = read_u32_le(block, 0).map(|v| v as usize) else {
        return;
    };
    let Some(signers_slice) = block.get(4..4 + signers_len) else {
        return;
    };
    let mut s_pos = 0usize;
    while s_pos + 4 <= signers_slice.len() {
        let Some(signer_len) = read_u32_le(signers_slice, s_pos).map(|v| v as usize) else {
            break;
        };
        let Some(signer) = signers_slice.get(s_pos + 4..s_pos + 4 + signer_len) else {
            break;
        };
        s_pos += 4 + signer_len;

        // signer = [signed_data][...]
        let Some(signed_data_len) = read_u32_le(signer, 0).map(|v| v as usize) else {
            continue;
        };
        let Some(signed_data) = signer.get(4..4 + signed_data_len) else {
            continue;
        };
        // signed_data = [digests][certificates][...]
        let Some(digests_len) = read_u32_le(signed_data, 0).map(|v| v as usize) else {
            continue;
        };
        let certs_off = 4 + digests_len;
        let Some(certs_len) = read_u32_le(signed_data, certs_off).map(|v| v as usize) else {
            continue;
        };
        let Some(certs_slice) = signed_data.get(certs_off + 4..certs_off + 4 + certs_len) else {
            continue;
        };
        let mut c_pos = 0usize;
        while c_pos + 4 <= certs_slice.len() {
            let Some(cert_len) = read_u32_le(certs_slice, c_pos).map(|v| v as usize) else {
                break;
            };
            let Some(cert_der) = certs_slice.get(c_pos + 4..c_pos + 4 + cert_len) else {
                break;
            };
            if is_der_x509_certificate(cert_der, 0, cert_der.len()) {
                out.push_cert(sha1_upper_hex(cert_der));
            }
            c_pos += 4 + cert_len;
        }
    }
}

fn scan_zip_archive<R: Read + Seek>(
    reader: &mut R,
    depth: u8,
    budget: &mut ScanBudget,
    out: &mut ScanResult,
) -> Result<(), String> {
    if depth > 2 {
        return Ok(());
    }

    // Attempt APK Signature Scheme v2/v3 extraction before borrowing reader for ZipArchive
    extract_x509_sha1s_from_apk_sig_block(reader, out);
    let _ = reader.seek(std::io::SeekFrom::Start(0));

    let mut archive = ZipArchive::new(reader)
        .map_err(|_| "File không phải gói nén .apk / .xapk / .apkm / .ipa hợp lệ.".to_string())?;

    let names: Vec<String> = (0..archive.len())
        .filter_map(|idx| archive.by_index(idx).ok().map(|f| f.name().to_string()))
        .collect();

    let mut priority_entries: Vec<String> = Vec::new();
    let mut dex_entries: Vec<String> = Vec::new();
    let mut cert_entries: Vec<String> = Vec::new();
    let mut nested_apks: Vec<String> = Vec::new();

    for name in names {
        let lower = name.to_ascii_lowercase();
        if lower.ends_with("googleservice-info.plist")
            || lower.ends_with("google-services.json")
            || lower == "resources.arsc"
            || lower == "androidmanifest.xml"
            || (lower.starts_with("assets/") && lower.ends_with(".json"))
            || (lower.starts_with("payload/") && (lower.ends_with(".plist") || lower.ends_with(".json")))
        {
            priority_entries.push(name);
        } else if lower.starts_with("classes") && lower.ends_with(".dex") {
            dex_entries.push(name);
        } else if lower.starts_with("meta-inf/")
            && (lower.ends_with(".rsa") || lower.ends_with(".dsa") || lower.ends_with(".ec"))
        {
            cert_entries.push(name);
        } else if lower.ends_with(".apk") {
            nested_apks.push(name);
        }
    }

    // Prefer GoogleService-Info.plist and base.apk first
    priority_entries.sort_by_key(|n| {
        let lower = n.to_ascii_lowercase();
        if lower.ends_with("googleservice-info.plist") {
            0
        } else if lower.ends_with("google-services.json") {
            1
        } else {
            2
        }
    });
    nested_apks.sort_by_key(|n| {
        if n.to_ascii_lowercase().ends_with("base.apk") {
            0
        } else {
            1
        }
    });

    for cert_name in cert_entries {
        if let Ok(mut entry) = archive.by_name(&cert_name) {
            if entry.size() <= MAX_ZIP_CERT_BYTES as u64 {
                if let Some(buf) = read_bounded_bytes(&mut entry, MAX_ZIP_CERT_BYTES, budget)? {
                    extract_x509_sha1s_from_pkcs7(&buf, out);
                }
            }
        }
    }

    for entry_name in priority_entries.iter().chain(dex_entries.iter()) {
        if let Ok(mut entry) = archive.by_name(entry_name) {
            if entry.size() > MAX_ZIP_ENTRY_BYTES as u64 {
                continue;
            }
            if let Some(buf) = read_bounded_bytes(&mut entry, MAX_ZIP_ENTRY_BYTES, budget)? {
                collect_firebase_keys_in_bytes(&buf, out);
            }
        }
    }

    for apk_name in nested_apks {
        if let Ok(mut entry) = archive.by_name(&apk_name) {
            if entry.size() > MAX_ZIP_NESTED_APK_BYTES as u64 {
                continue;
            }
            if let Some(nested_bytes) =
                read_bounded_bytes(&mut entry, MAX_ZIP_NESTED_APK_BYTES, budget)?
            {
                let mut cursor = Cursor::new(nested_bytes);
                let _ = scan_zip_archive(&mut cursor, depth + 1, budget, out);
            }
        }
    }

    Ok(())
}

enum ProbeOutcome {
    Matched,
    Rejected,
    NetworkError(String),
}

async fn probe_project_config(
    client: &reqwest::Client,
    api_key: &str,
    headers: &[(&str, &str)],
) -> ProbeOutcome {
    let url = format!("{FIREBASE_PROJECT_CONFIG_URL}?key={api_key}");
    let mut req = client.get(&url);
    for (k, v) in headers {
        req = req.header(*k, *v);
    }
    match req.send().await {
        Ok(resp) => {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if status.is_success() && body.contains(LOCKET_FIREBASE_PROJECT_ID) {
                ProbeOutcome::Matched
            } else {
                ProbeOutcome::Rejected
            }
        }
        Err(e) => ProbeOutcome::NetworkError(e.to_string()),
    }
}

async fn verify_key_candidate(
    client: &reqwest::Client,
    api_key: &str,
    android_certs: &[String],
) -> Result<Option<FirebaseKeyConfig>, String> {
    // 1. iOS Bundle ID restriction (most common for GoogleService-Info.plist / .ipa)
    match probe_project_config(
        client,
        api_key,
        &[("X-Ios-Bundle-Identifier", LOCKET_BUNDLE_ID)],
    )
    .await
    {
        ProbeOutcome::Matched => {
            return Ok(Some(FirebaseKeyConfig {
                api_key: api_key.to_string(),
                platform: "ios".to_string(),
                android_cert_sha1: None,
            }));
        }
        ProbeOutcome::NetworkError(e) => {
            return Err(format!(
                "Không thể kết nối tới Google Firebase để xác thực khóa ({e}). Vui lòng kiểm tra mạng."
            ));
        }
        ProbeOutcome::Rejected => {}
    }

    // 2. Android Package + SHA-1 signing certificate restriction (official Play Store APK/XAPK)
    for sha1 in android_certs {
        match probe_project_config(
            client,
            api_key,
            &[
                ("X-Android-Package", LOCKET_BUNDLE_ID),
                ("X-Android-Cert", sha1.as_str()),
            ],
        )
        .await
        {
            ProbeOutcome::Matched => {
                return Ok(Some(FirebaseKeyConfig {
                    api_key: api_key.to_string(),
                    platform: "android".to_string(),
                    android_cert_sha1: Some(sha1.clone()),
                }));
            }
            ProbeOutcome::NetworkError(e) => {
                return Err(format!(
                    "Không thể kết nối tới Google Firebase để xác thực khóa ({e}). Vui lòng kiểm tra mạng."
                ));
            }
            ProbeOutcome::Rejected => {}
        }
    }

    // 3. Unrestricted key fallback (still requires matching project locket-4252a)
    match probe_project_config(client, api_key, &[]).await {
        ProbeOutcome::Matched => Ok(Some(FirebaseKeyConfig {
            api_key: api_key.to_string(),
            platform: "ios".to_string(),
            android_cert_sha1: None,
        })),
        ProbeOutcome::NetworkError(e) => Err(format!(
            "Không thể kết nối tới Google Firebase để xác thực khóa ({e}). Vui lòng kiểm tra mạng."
        )),
        ProbeOutcome::Rejected => Ok(None),
    }
}

fn write_protected_session_file(path: &Path, plaintext_json: &str) -> Result<(), String> {
    let stored = protect_session_json(plaintext_json)?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, &stored).map_err(|e| format!("Failed writing temp session: {e}"))?;
    restrict_sensitive_file_permissions(&tmp);
    std::fs::rename(&tmp, path).map_err(|e| format!("Failed saving session: {e}"))?;
    restrict_sensitive_file_permissions(path);
    Ok(())
}

fn read_protected_session_file(path: &Path) -> Result<Option<String>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let raw = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed reading session file: {e}"))?;
    let (plaintext, needs_migration) = match unprotect_session_json(&raw) {
        Ok(pair) => pair,
        Err(_) => return Ok(None),
    };
    if needs_migration {
        restrict_sensitive_file_permissions(path);
        if let Ok(protected) = protect_session_json(&plaintext) {
            if protected != raw {
                let tmp = path.with_extension("json.tmp");
                if std::fs::write(&tmp, &protected).is_ok() {
                    restrict_sensitive_file_permissions(&tmp);
                    if std::fs::rename(&tmp, path).is_ok() {
                        restrict_sensitive_file_permissions(path);
                    } else {
                        let _ = std::fs::remove_file(&tmp);
                    }
                }
            }
        }
    }
    Ok(Some(plaintext))
}

fn write_accounts_vault(base_dir: &Path, vault: &AccountsVault) -> Result<(), String> {
    let path = accounts_vault_path(base_dir);
    let serialized = serde_json::to_string_pretty(vault)
        .map_err(|e| format!("Failed serializing accounts vault: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, &serialized).map_err(|e| format!("Failed writing temp vault: {e}"))?;
    restrict_sensitive_file_permissions(&tmp);
    std::fs::rename(&tmp, &path).map_err(|e| format!("Failed saving accounts vault: {e}"))?;
    restrict_sensitive_file_permissions(&path);
    Ok(())
}

fn extract_session_identity(plaintext_json: &str) -> Option<(String, Option<String>, Option<String>)> {
    let parsed = serde_json::from_str::<serde_json::Value>(plaintext_json).ok()?;
    let uid = parsed.get("uid")?.as_str()?;
    let safe_uid = validate_safe_account_uid(uid).ok()?;
    let email = parsed
        .get("email")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let phone = parsed
        .get("phone")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    Some((safe_uid, email, phone))
}

fn load_or_migrate_vault(base_dir: &Path) -> Result<AccountsVault, String> {
    let vault_path = accounts_vault_path(base_dir);
    if vault_path.exists() {
        let raw = std::fs::read_to_string(&vault_path)
            .map_err(|e| format!("Failed reading accounts vault: {e}"))?;
        if let Ok(mut vault) = serde_json::from_str::<AccountsVault>(&raw) {
            if vault.version == 0 {
                vault.version = 1;
            }
            return Ok(vault);
        }
    }

    let mut vault = AccountsVault {
        version: 1,
        active_uid: None,
        accounts: Vec::new(),
    };

    // Seamless auto-migration from v1.0/v1.1 single-account `session.json`
    let legacy = legacy_session_path(base_dir);
    if legacy.exists() {
        if let Ok(Some(plaintext)) = read_protected_session_file(&legacy) {
            if let Some((uid, email, phone)) = extract_session_identity(&plaintext) {
                let target = account_session_path(base_dir, &uid)?;
                write_protected_session_file(&target, &plaintext)?;
                let now = now_unix_ms();
                vault.active_uid = Some(uid.clone());
                vault.accounts.push(AccountSummary {
                    uid,
                    display_name: None,
                    username: None,
                    email,
                    phone,
                    profile_picture_url: None,
                    added_at_ms: now,
                    last_used_at_ms: now,
                });
                write_accounts_vault(base_dir, &vault)?;
                let _ = std::fs::remove_file(&legacy);
            }
        }
    }

    Ok(vault)
}

fn load_active_session_in_dir(base_dir: &Path) -> Result<Option<String>, String> {
    let vault = load_or_migrate_vault(base_dir)?;
    if let Some(active_uid) = vault.active_uid.as_deref() {
        if let Ok(path) = account_session_path(base_dir, active_uid) {
            if let Some(plaintext) = read_protected_session_file(&path)? {
                return Ok(Some(plaintext));
            }
        }
    }

    if logged_out_marker(base_dir).exists() {
        return Ok(None);
    }

    #[cfg(debug_assertions)]
    if let Some(cli_session) = workspace_candidate(".keepframe-session.json") {
        let raw = std::fs::read_to_string(&cli_session)
            .map_err(|e| format!("Failed reading workspace session file: {e}"))?;
        return Ok(Some(raw));
    }

    Ok(None)
}

fn save_session_in_dir(base_dir: &Path, json: &str) -> Result<AccountsVault, String> {
    let marker = logged_out_marker(base_dir);
    if marker.exists() {
        let _ = std::fs::remove_file(&marker);
    }

    let (uid, email, phone) = extract_session_identity(json)
        .ok_or_else(|| "Phiên đăng nhập không chứa UID tài khoản hợp lệ.".to_string())?;
    let target = account_session_path(base_dir, &uid)?;
    write_protected_session_file(&target, json)?;

    let mut vault = load_or_migrate_vault(base_dir)?;
    let now = now_unix_ms();
    if let Some(existing) = vault.accounts.iter_mut().find(|a| a.uid == uid) {
        if email.is_some() {
            existing.email = email;
        }
        if phone.is_some() {
            existing.phone = phone;
        }
        existing.last_used_at_ms = now;
    } else {
        vault.accounts.push(AccountSummary {
            uid: uid.clone(),
            display_name: None,
            username: None,
            email,
            phone,
            profile_picture_url: None,
            added_at_ms: now,
            last_used_at_ms: now,
        });
    }
    vault.active_uid = Some(uid);
    vault.version = 1;
    write_accounts_vault(base_dir, &vault)?;

    let legacy = legacy_session_path(base_dir);
    if legacy.exists() {
        let _ = std::fs::remove_file(&legacy);
    }

    Ok(vault)
}

fn remove_account_in_dir(base_dir: &Path, target_uid: &str) -> Result<AccountsVault, String> {
    let safe_uid = validate_safe_account_uid(target_uid)?;
    let path = account_session_path(base_dir, &safe_uid)?;
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| format!("Failed removing account session: {e}"))?;
    }

    let mut vault = load_or_migrate_vault(base_dir)?;
    vault.accounts.retain(|a| a.uid != safe_uid);

    if vault.active_uid.as_deref() == Some(safe_uid.as_str()) {
        vault.active_uid = vault
            .accounts
            .iter()
            .max_by_key(|a| a.last_used_at_ms)
            .map(|a| a.uid.clone());
    }

    if vault.active_uid.is_none() {
        let marker = logged_out_marker(base_dir);
        let _ = std::fs::write(&marker, "1");
    }

    write_accounts_vault(base_dir, &vault)?;
    Ok(vault)
}

fn switch_account_in_dir(base_dir: &Path, target_uid: &str) -> Result<AccountsVault, String> {
    let safe_uid = validate_safe_account_uid(target_uid)?;
    let path = account_session_path(base_dir, &safe_uid)?;
    if !path.exists() {
        return Err("Không tìm thấy phiên đăng nhập đã lưu cho tài khoản này.".to_string());
    }
    let mut vault = load_or_migrate_vault(base_dir)?;
    let now = now_unix_ms();
    if let Some(entry) = vault.accounts.iter_mut().find(|a| a.uid == safe_uid) {
        entry.last_used_at_ms = now;
    } else {
        vault.accounts.push(AccountSummary {
            uid: safe_uid.clone(),
            display_name: None,
            username: None,
            email: None,
            phone: None,
            profile_picture_url: None,
            added_at_ms: now,
            last_used_at_ms: now,
        });
    }
    vault.active_uid = Some(safe_uid);
    let marker = logged_out_marker(base_dir);
    if marker.exists() {
        let _ = std::fs::remove_file(&marker);
    }
    write_accounts_vault(base_dir, &vault)?;
    Ok(vault)
}

fn upsert_account_profile_in_dir(
    base_dir: &Path,
    patch: AccountProfileUpdate,
) -> Result<AccountsVault, String> {
    let safe_uid = validate_safe_account_uid(&patch.uid)?;
    let mut vault = load_or_migrate_vault(base_dir)?;
    let now = now_unix_ms();
    if let Some(entry) = vault.accounts.iter_mut().find(|a| a.uid == safe_uid) {
        if patch.display_name.is_some() {
            entry.display_name = patch.display_name;
        }
        if patch.username.is_some() {
            entry.username = patch.username;
        }
        if patch.email.is_some() {
            entry.email = patch.email;
        }
        if patch.phone.is_some() {
            entry.phone = patch.phone;
        }
        if patch.profile_picture_url.is_some() {
            entry.profile_picture_url = patch.profile_picture_url;
        }
        entry.last_used_at_ms = now;
        write_accounts_vault(base_dir, &vault)?;
    }
    Ok(vault)
}

#[tauri::command]
pub fn load_session_json(app: AppHandle) -> Result<Option<String>, String> {
    let dir = app_dir(&app)?;
    load_active_session_in_dir(&dir)
}

#[tauri::command]
pub fn save_session_json(app: AppHandle, json: String) -> Result<(), String> {
    let dir = app_dir(&app)?;
    let _ = save_session_in_dir(&dir, &json)?;
    Ok(())
}

#[tauri::command]
pub fn clear_session_json(app: AppHandle) -> Result<(), String> {
    let dir = app_dir(&app)?;
    let vault = load_or_migrate_vault(&dir)?;
    if let Some(active_uid) = vault.active_uid {
        let _ = remove_account_in_dir(&dir, &active_uid)?;
    } else {
        let legacy = legacy_session_path(&dir);
        if legacy.exists() {
            let _ = std::fs::remove_file(&legacy);
        }
        let marker = logged_out_marker(&dir);
        std::fs::write(&marker, "1").map_err(|e| format!("Failed writing logout marker: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn list_saved_accounts(app: AppHandle) -> Result<AccountsVault, String> {
    let dir = app_dir(&app)?;
    load_or_migrate_vault(&dir)
}

#[tauri::command]
pub fn upsert_saved_account_profile(
    app: AppHandle,
    profile: AccountProfileUpdate,
) -> Result<AccountsVault, String> {
    let dir = app_dir(&app)?;
    upsert_account_profile_in_dir(&dir, profile)
}

#[tauri::command]
pub fn switch_active_account(app: AppHandle, uid: String) -> Result<AccountsVault, String> {
    let dir = app_dir(&app)?;
    switch_account_in_dir(&dir, &uid)
}

#[tauri::command]
pub fn remove_saved_account(app: AppHandle, uid: String) -> Result<AccountsVault, String> {
    let dir = app_dir(&app)?;
    remove_account_in_dir(&dir, &uid)
}

#[tauri::command]
pub fn load_account_session_json(app: AppHandle, uid: String) -> Result<Option<String>, String> {
    let dir = app_dir(&app)?;
    let safe_uid = validate_safe_account_uid(&uid)?;
    let path = account_session_path(&dir, &safe_uid)?;
    read_protected_session_file(&path)
}

#[tauri::command]
pub fn save_account_session_silent(app: AppHandle, json: String) -> Result<(), String> {
    let dir = app_dir(&app)?;
    let (uid, _, _) = extract_session_identity(&json)
        .ok_or_else(|| "Phiên đăng nhập không chứa UID tài khoản hợp lệ.".to_string())?;
    let target = account_session_path(&dir, &uid)?;
    write_protected_session_file(&target, &json)
}

#[tauri::command]
pub fn get_firebase_key_config(app: AppHandle) -> Result<Option<FirebaseKeyConfig>, String> {
    for env_name in [
        "LOCKETDESK_FIREBASE_API_KEY",
        "KEEPFRAME_FIREBASE_API_KEY",
        "LOCKET_FIREBASE_API_KEY",
    ] {
        if let Ok(val) = std::env::var(env_name) {
            let trimmed = val.trim().to_string();
            if !trimmed.is_empty() {
                return Ok(Some(FirebaseKeyConfig {
                    api_key: trimmed,
                    platform: "ios".to_string(),
                    android_cert_sha1: None,
                }));
            }
        }
    }

    if let Ok(cfg_path) = app_config_path(&app) {
        if cfg_path.exists() {
            if let Ok(raw) = std::fs::read_to_string(&cfg_path) {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(key) = parsed.get("firebaseApiKey").and_then(|v| v.as_str()) {
                        let trimmed = key.trim().to_string();
                        if !trimmed.is_empty() {
                            let platform = parsed
                                .get("firebaseKeyPlatform")
                                .and_then(|v| v.as_str())
                                .unwrap_or("ios")
                                .to_string();
                            let android_cert_sha1 = parsed
                                .get("firebaseAndroidCertSha1")
                                .and_then(|v| v.as_str())
                                .map(|s| s.trim().to_string())
                                .filter(|s| !s.is_empty());
                            return Ok(Some(FirebaseKeyConfig {
                                api_key: trimmed,
                                platform,
                                android_cert_sha1,
                            }));
                        }
                    }
                }
            }
        }
    }

    #[cfg(debug_assertions)]
    if let Some(env_path) = workspace_candidate(".env") {
        if let Ok(content) = std::fs::read_to_string(env_path) {
            for line in content.lines() {
                let trimmed = line.trim();
                for prefix in ["KEEPFRAME_FIREBASE_API_KEY=", "LOCKET_FIREBASE_API_KEY="] {
                    if let Some(rest) = trimmed.strip_prefix(prefix) {
                        let key = rest.trim().trim_matches('"').trim_matches('\'').to_string();
                        if !key.is_empty() {
                            return Ok(Some(FirebaseKeyConfig {
                                api_key: key,
                                platform: "ios".to_string(),
                                android_cert_sha1: None,
                            }));
                        }
                    }
                }
            }
        }
    }

    Ok(None)
}

#[tauri::command]
pub async fn save_firebase_api_key(
    app: AppHandle,
    http: State<'_, HttpState>,
    api_key: String,
) -> Result<FirebaseKeyConfig, String> {
    let valid = validate_firebase_api_key(&api_key)?;

    let verified = verify_key_candidate(&http.client, &valid, &[]).await?.ok_or_else(|| {
        "Khóa API này không được cấp quyền Firebase Auth cho Locket (locket-4252a). Nếu là khóa Android bị giới hạn chữ ký, hãy trích xuất trực tiếp từ file APK gốc.".to_string()
    })?;

    persist_firebase_key_config(&app, &verified)?;
    Ok(verified)
}

fn scan_local_package_file(path: &Path) -> Result<ScanResult, String> {
    let meta = std::fs::metadata(path)
        .map_err(|e| format!("Không thể kiểm tra file đã chọn: {e}"))?;
    if !meta.is_file() {
        return Err("Đường dẫn đã chọn không phải tệp hợp lệ.".to_string());
    }

    let mut out = ScanResult::default();
    let lower = path.to_string_lossy().to_ascii_lowercase();
    let is_plain_config = lower.ends_with(".plist")
        || lower.ends_with(".json")
        || lower.ends_with(".env")
        || lower.ends_with(".txt");

    if is_plain_config {
        // Check metadata length BEFORE allocating RAM to prevent OOM on large plain files.
        if meta.len() > MAX_PLAIN_CONFIG_BYTES {
            return Err("File cấu hình vượt quá dung lượng cho phép (20 MB).".to_string());
        }
        let bytes = std::fs::read(path)
            .map_err(|e| format!("Không thể đọc file cấu hình đã chọn: {e}"))?;
        collect_firebase_keys_in_bytes(&bytes, &mut out);
        return Ok(out);
    }

    let mut file = File::open(path).map_err(|e| format!("Không thể mở file đã chọn: {e}"))?;
    let mut budget = ScanBudget::new(MAX_ZIP_TOTAL_SCAN_BYTES);
    scan_zip_archive(&mut file, 0, &mut budget, &mut out)?;
    Ok(out)
}

/// Opens the native OS Open File Dialog inside Rust (eliminating arbitrary local file reads
/// via IPC), scans the user-chosen Locket package (`.apk`, `.xapk`, `.apkm`, `.ipa`) or config
/// file (`GoogleService-Info.plist`, `google-services.json`), live-verifies candidates against
/// Locket's Firebase Auth (`locket-4252a`), and persists only a verified working configuration.
#[tauri::command]
pub async fn pick_and_extract_firebase_key(
    app: AppHandle,
    http: State<'_, HttpState>,
) -> Result<Option<FirebaseKeyConfig>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Chọn gói cài đặt Locket (.apk, .xapk, .ipa) hoặc GoogleService-Info.plist")
        .add_filter(
            "Gói cài đặt & cấu hình Locket",
            &["apk", "xapk", "apkm", "ipa", "plist", "json"],
        )
        .pick_file(move |picked| {
            let _ = tx.send(picked);
        });

    let Some(picked_file) = rx
        .await
        .map_err(|_| "Hộp thoại chọn gói cài đặt đã bị hủy.".to_string())?
    else {
        return Ok(None);
    };
    let path = picked_file
        .into_path()
        .map_err(|e| format!("Không thể truy cập đường dẫn file đã chọn: {e}"))?;

    let scan = tokio::task::spawn_blocking(move || scan_local_package_file(&path))
        .await
        .map_err(|e| format!("Lỗi tác vụ đọc file: {e}"))??;

    if scan.keys.is_empty() {
        return Err(
            "Không tìm thấy Firebase API Key trong file đã chọn. Hãy chọn gói cài đặt Locket gốc (.apk, .xapk, .apkm, .ipa) hoặc GoogleService-Info.plist.".to_string(),
        );
    }

    for candidate in &scan.keys {
        if let Ok(valid_key) = validate_firebase_api_key(candidate) {
            if let Some(verified) =
                verify_key_candidate(&http.client, &valid_key, &scan.cert_sha1s).await?
            {
                persist_firebase_key_config(&app, &verified)?;
                return Ok(Some(verified));
            }
        }
    }

    Err(format!(
        "Tìm thấy {} khóa nhưng không khóa nào xác thực được với Firebase Auth của Locket. Lưu ý: file APK mod đã ký lại chữ ký khác sẽ bị Google chặn (403) — hãy dùng APK gốc (APKMirror/APKPure), file .ipa / GoogleService-Info.plist, hoặc dán khóa hợp lệ.",
        scan.keys.len()
    ))
}

#[cfg(test)]
mod tests {
    use super::{
        collect_firebase_keys_in_bytes, decrypt_aes256_gcm, encrypt_aes256_gcm,
        extract_x509_sha1s_from_pkcs7, protect_session_json, read_bounded_bytes, sha1_upper_hex,
        unprotect_session_json, validate_firebase_api_key, ScanBudget, ScanResult,
    };
    use std::io::Cursor;

    fn synthetic_test_key(suffix: &str) -> String {
        format!("{}{}{}", "AIza", "Sy_TestFixture_0123456789abcde", suffix)
    }

    #[test]
    fn validates_well_formed_key_and_rejects_invalid() {
        let key = synthetic_test_key("12345");
        assert_eq!(key.len(), 39);
        assert_eq!(validate_firebase_api_key(&format!("  {key}  ")).unwrap(), key);
        assert!(validate_firebase_api_key("short").is_err());
        assert!(validate_firebase_api_key("NOT_A_FIREBASE_KEY_01234567890123456789").is_err());
        assert!(validate_firebase_api_key("AIzaSyInvalid Space 0123456789abcdefghi").is_err());
    }

    #[test]
    fn collects_multiple_unique_keys_in_order_and_ignores_overlong() {
        let key1 = synthetic_test_key("11111");
        let key2 = synthetic_test_key("22222");
        let overlong = format!("{}EXTRA", synthetic_test_key("99999"));
        let mut payload = Vec::new();
        payload.extend_from_slice(b"\x00header\x00");
        payload.extend_from_slice(key1.as_bytes());
        payload.extend_from_slice(b"\x00dup\x00");
        payload.extend_from_slice(key1.as_bytes());
        payload.extend_from_slice(b"\x00bad\x00");
        payload.extend_from_slice(overlong.as_bytes());
        payload.extend_from_slice(b"\x00second\x00");
        payload.extend_from_slice(key2.as_bytes());
        payload.extend_from_slice(b"\x00");

        let mut scan = ScanResult::default();
        collect_firebase_keys_in_bytes(&payload, &mut scan);
        assert_eq!(scan.keys, vec![key1, key2]);
    }

    #[test]
    fn collects_utf16le_keys() {
        let key = synthetic_test_key("abcde");
        let mut payload = vec![0x00, 0x00];
        for b in key.bytes() {
            payload.push(b);
            payload.push(0x00);
        }
        payload.extend_from_slice(&[0x00, 0x00]);

        let mut scan = ScanResult::default();
        collect_firebase_keys_in_bytes(&payload, &mut scan);
        assert_eq!(scan.keys, vec![key]);
    }

    #[test]
    fn extracts_x509_sha1_from_der_pkcs7_wrapper() {
        fn der_tlv(tag: u8, content: &[u8]) -> Vec<u8> {
            let mut out = vec![tag];
            if content.len() < 128 {
                out.push(content.len() as u8);
            } else {
                let len = content.len();
                out.push(0x82);
                out.push((len >> 8) as u8);
                out.push((len & 0xFF) as u8);
            }
            out.extend_from_slice(content);
            out
        }

        let tbs = der_tlv(0x30, &[0x42u8; 70]);
        let alg = der_tlv(0x30, &[0x06, 0x03, 0x55, 0x04, 0x03]);
        let sig = der_tlv(0x03, &[0x00, 0xde, 0xad, 0xbe, 0xef]);
        let mut cert_inner = Vec::new();
        cert_inner.extend_from_slice(&tbs);
        cert_inner.extend_from_slice(&alg);
        cert_inner.extend_from_slice(&sig);
        let cert_der = der_tlv(0x30, &cert_inner);
        let expected_sha1 = sha1_upper_hex(&cert_der);

        // Wrap inside a mock PKCS#7 [0] context-specific constructed container inside a SEQUENCE
        let certs_ctx = der_tlv(0xA0, &cert_der);
        let pkcs7 = der_tlv(0x30, &certs_ctx);

        let mut scan = ScanResult::default();
        extract_x509_sha1s_from_pkcs7(&pkcs7, &mut scan);
        assert_eq!(scan.cert_sha1s, vec![expected_sha1]);
    }

    #[test]
    fn aes256_gcm_roundtrip_and_tamper_detection() {
        let key = [0x42u8; 32];
        let payload = br#"{"uid":"u1","idToken":"eyJ.secret","refreshToken":"rt_secret"}"#;
        let (nonce, mut ct) = encrypt_aes256_gcm(&key, payload).expect("encrypt");
        assert_ne!(ct.as_slice(), payload.as_slice());

        let plain = decrypt_aes256_gcm(&key, &nonce, &ct).expect("decrypt");
        assert_eq!(plain.as_slice(), payload.as_slice());

        // Flipping a single ciphertext bit must fail GCM authentication tag check
        ct[0] ^= 0x01;
        assert!(decrypt_aes256_gcm(&key, &nonce, &ct).is_err());
    }

    #[test]
    fn session_envelope_protects_and_unprotects_cleanly() {
        let sample = r#"{"uid":"u_test","idToken":"tok_123","refreshToken":"ref_456"}"#;
        let stored = protect_session_json(sample).expect("protect session");
        #[cfg(target_os = "windows")]
        {
            assert!(stored.contains("keepframe-session-enc-v1"));
            assert!(stored.contains("windows-dpapi"));
            assert!(!stored.contains("ref_456"));
        }
        let (recovered, migrated) = unprotect_session_json(&stored).expect("unprotect session");
        assert_eq!(recovered, sample);
        #[cfg(target_os = "windows")]
        assert!(!migrated);
        let _ = migrated;

        // Legacy plaintext sessions decode and signal auto-migration
        let (legacy_plain, legacy_needs_migration) =
            unprotect_session_json(sample).expect("legacy plaintext");
        assert_eq!(legacy_plain, sample);
        assert!(legacy_needs_migration);
    }

    #[test]
    fn bounded_zip_reader_blocks_oversized_and_cumulative_exhaustion() {
        let mut budget = ScanBudget::new(100);
        let mut ok_stream = Cursor::new(vec![b'A'; 40]);
        let chunk = read_bounded_bytes(&mut ok_stream, 50, &mut budget)
            .expect("ok read")
            .expect("within limit");
        assert_eq!(chunk.len(), 40);
        assert_eq!(budget.remaining_bytes, 60);

        // Exceeds per-entry limit -> returns Ok(None) without allocating unbounded memory
        let mut huge_entry = Cursor::new(vec![b'B'; 500]);
        assert!(read_bounded_bytes(&mut huge_entry, 50, &mut budget)
            .expect("skip oversized entry")
            .is_none());

        // Exceeds cumulative remaining budget (60 bytes) -> returns Err
        let mut bomb = Cursor::new(vec![b'C'; 90]);
        assert!(read_bounded_bytes(&mut bomb, 100, &mut budget).is_err());
    }

    #[test]
    fn multi_account_vault_migrates_switches_and_removes_cleanly() {
        use super::{
            legacy_session_path, load_active_session_in_dir, remove_account_in_dir,
            save_session_in_dir, switch_account_in_dir, upsert_account_profile_in_dir,
            validate_safe_account_uid, AccountProfileUpdate,
        };

        assert!(validate_safe_account_uid("validUid_123-abc").is_ok());
        assert!(validate_safe_account_uid("../evil").is_err());
        assert!(validate_safe_account_uid("uid/sub").is_err());
        assert!(validate_safe_account_uid("").is_err());

        let tmp = std::env::temp_dir().join(format!(
            "keepframe_vault_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        // 1. Seed legacy v1.1 session.json and verify automatic migration
        let s1 = r#"{"uid":"userA","email":"a@example.com","idToken":"tA","refreshToken":"rA"}"#;
        std::fs::write(legacy_session_path(&tmp), s1).unwrap();
        let loaded = load_active_session_in_dir(&tmp).unwrap().unwrap();
        assert_eq!(loaded, s1);
        assert!(!legacy_session_path(&tmp).exists());

        // 2. Add second account and enrich profile metadata
        let s2 = r#"{"uid":"userB","email":"b@example.com","idToken":"tB","refreshToken":"rB"}"#;
        let vault_after_b = save_session_in_dir(&tmp, s2).unwrap();
        assert_eq!(vault_after_b.active_uid.as_deref(), Some("userB"));
        assert_eq!(vault_after_b.accounts.len(), 2);

        let vault_prof = upsert_account_profile_in_dir(
            &tmp,
            AccountProfileUpdate {
                uid: "userB".into(),
                display_name: Some("User B".into()),
                username: Some("userb".into()),
                email: None,
                phone: None,
                profile_picture_url: None,
            },
        )
        .unwrap();
        assert_eq!(
            vault_prof
                .accounts
                .iter()
                .find(|a| a.uid == "userB")
                .and_then(|a| a.username.as_deref()),
            Some("userb")
        );

        // 3. Switch back to userA and verify session content switches atomically
        let vault_sw = switch_account_in_dir(&tmp, "userA").unwrap();
        assert_eq!(vault_sw.active_uid.as_deref(), Some("userA"));
        assert_eq!(load_active_session_in_dir(&tmp).unwrap().unwrap(), s1);

        // 4. Remove active account userA -> auto-falls back to remaining account userB
        let vault_rem = remove_account_in_dir(&tmp, "userA").unwrap();
        assert_eq!(vault_rem.active_uid.as_deref(), Some("userB"));
        assert_eq!(vault_rem.accounts.len(), 1);
        assert_eq!(load_active_session_in_dir(&tmp).unwrap().unwrap(), s2);

        // 5. Remove final account -> active_uid becomes None
        let vault_empty = remove_account_in_dir(&tmp, "userB").unwrap();
        assert!(vault_empty.active_uid.is_none());
        assert!(vault_empty.accounts.is_empty());
        assert!(load_active_session_in_dir(&tmp).unwrap().is_none());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
