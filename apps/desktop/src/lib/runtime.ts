import {
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  NetworkError,
  type SessionData,
  SessionDataSchema,
  type SessionStore,
  createHttpResponse,
} from "@keepframe/core";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { sanitizeTrustedMediaUrl } from "./security-sanitize.ts";

const DEV_BRIDGE_HEADERS = { "X-Keepframe-Dev": "1" } as const;

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const sub = bytes.subarray(i, i + CHUNK);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Dual-mode HttpTransport: uses Tauri Rust reqwest in native builds,
 * or Vite dev-only NodeHttps bridge in browser preview.
 */
export class DesktopHttpTransport implements HttpTransport {
  public async request(req: HttpRequest): Promise<HttpResponse> {
    const bodyText = typeof req.body === "string" ? req.body : undefined;
    const bodyBase64 = req.body instanceof Uint8Array ? uint8ToBase64(req.body) : undefined;

    if (isTauriRuntime()) {
      try {
        const res = await invoke<{
          status: number;
          headers: Record<string, string>;
          text: string;
        }>("locket_http_request", {
          req: {
            method: req.method,
            url: req.url,
            headers: req.headers ?? null,
            bodyText: bodyText ?? null,
            bodyBase64: bodyBase64 ?? null,
            timeoutMs: req.timeoutMs ?? null,
          },
        });
        return createHttpResponse(res.status, res.headers, res.text);
      } catch (err) {
        throw new NetworkError(
          `Native HTTP failed: ${err instanceof Error ? err.message : String(err)}`,
          undefined,
          undefined,
          err,
        );
      }
    }

    try {
      const response = await fetch("/__keepframe_dev/http", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...DEV_BRIDGE_HEADERS },
        body: JSON.stringify({
          method: req.method,
          url: req.url,
          ...(req.headers !== undefined ? { headers: req.headers } : {}),
          ...(bodyText !== undefined ? { bodyText } : {}),
          ...(bodyBase64 !== undefined ? { bodyBase64 } : {}),
          ...(req.timeoutMs !== undefined ? { timeoutMs: req.timeoutMs } : {}),
        }),
      });
      const json = (await response.json()) as {
        status?: number;
        headers?: Record<string, string>;
        text?: string;
        error?: string;
      };
      if (json.error) {
        throw new NetworkError(json.error);
      }
      return createHttpResponse(json.status ?? 0, json.headers ?? {}, json.text ?? "");
    } catch (err) {
      if (err instanceof NetworkError) throw err;
      throw new NetworkError(
        `Dev HTTP bridge failed: ${err instanceof Error ? err.message : String(err)}`,
        undefined,
        undefined,
        err,
      );
    }
  }
}

const LOCAL_STORAGE_SESSION_KEY = "keepframe_session_fallback";
const LOCAL_STORAGE_API_KEY = "keepframe_firebase_api_key_fallback";

export class DesktopSessionStore implements SessionStore {
  private readonly isActiveGuard: (() => boolean) | undefined;

  constructor(isActiveGuard?: () => boolean) {
    this.isActiveGuard = isActiveGuard;
  }

  public async load(): Promise<SessionData | null> {
    let raw: string | null = null;
    if (isTauriRuntime()) {
      raw = await invoke<string | null>("load_session_json");
    } else {
      try {
        const res = await fetch("/__keepframe_dev/session", { headers: DEV_BRIDGE_HEADERS });
        if (res.ok) {
          raw = await res.text();
        }
      } catch {
        raw = localStorage.getItem(LOCAL_STORAGE_SESSION_KEY);
      }
    }

    if (!raw) return null;
    try {
      const parsed = SessionDataSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return null;
      const d = parsed.data;
      return {
        uid: d.uid,
        email: d.email,
        ...(d.phone !== undefined ? { phone: d.phone } : {}),
        idToken: d.idToken,
        refreshToken: d.refreshToken,
        expiresAtMs: d.expiresAtMs,
        device: d.device,
      };
    } catch {
      return null;
    }
  }

  public async save(data: SessionData): Promise<void> {
    if (this.isActiveGuard && !this.isActiveGuard()) {
      return;
    }
    const serialized = `${JSON.stringify(data, null, 2)}\n`;
    if (isTauriRuntime()) {
      await invoke("save_session_json", { json: serialized });
      return;
    }
    try {
      await fetch("/__keepframe_dev/session", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...DEV_BRIDGE_HEADERS },
        body: serialized,
      });
    } catch {
      localStorage.setItem(LOCAL_STORAGE_SESSION_KEY, serialized);
    }
  }

  public async clear(): Promise<void> {
    if (this.isActiveGuard && !this.isActiveGuard()) {
      return;
    }
    if (isTauriRuntime()) {
      await invoke("clear_session_json");
      return;
    }
    try {
      await fetch("/__keepframe_dev/session", {
        method: "DELETE",
        headers: DEV_BRIDGE_HEADERS,
      });
    } catch {
      localStorage.removeItem(LOCAL_STORAGE_SESSION_KEY);
    }
  }
}

export class BackgroundAccountSessionStore implements SessionStore {
  private readonly targetUid: string;

  constructor(targetUid: string) {
    this.targetUid = targetUid;
  }

  public async load(): Promise<SessionData | null> {
    if (!isTauriRuntime()) return null;
    try {
      const raw = await invoke<string | null>("load_account_session_json", {
        uid: this.targetUid,
      });
      if (!raw) return null;
      const parsed = SessionDataSchema.safeParse(JSON.parse(raw));
      if (!parsed.success || parsed.data.uid !== this.targetUid) return null;
      const d = parsed.data;
      return {
        uid: d.uid,
        email: d.email,
        ...(d.phone !== undefined ? { phone: d.phone } : {}),
        idToken: d.idToken,
        refreshToken: d.refreshToken,
        expiresAtMs: d.expiresAtMs,
        device: d.device,
      };
    } catch {
      return null;
    }
  }

  public async save(data: SessionData): Promise<void> {
    if (!isTauriRuntime() || data.uid !== this.targetUid) return;
    const serialized = `${JSON.stringify(data, null, 2)}\n`;
    await invoke("save_account_session_silent", { json: serialized }).catch(() => undefined);
  }

  public async clear(): Promise<void> {
    // Background polling never deletes a stored account session on transient errors.
  }
}

export interface DesktopFirebaseKeyConfig {
  apiKey: string;
  platform: "ios" | "android";
  androidCertSha1?: string;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 12) return "••••••••";
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export async function resolveDesktopFirebaseKeyConfig(): Promise<
  DesktopFirebaseKeyConfig | undefined
> {
  if (isTauriRuntime()) {
    const cfg = await invoke<DesktopFirebaseKeyConfig | null>("get_firebase_key_config");
    if (cfg?.apiKey) return cfg;
  } else {
    const savedLocal = localStorage.getItem(LOCAL_STORAGE_API_KEY);
    if (savedLocal?.trim()) {
      return { apiKey: savedLocal.trim(), platform: "ios" };
    }
    try {
      const res = await fetch("/__keepframe_dev/env", { headers: DEV_BRIDGE_HEADERS });
      if (res.ok) {
        const data = (await res.json()) as { firebaseApiKey?: string };
        if (data.firebaseApiKey) {
          return { apiKey: data.firebaseApiKey, platform: "ios" };
        }
      }
    } catch {
      // ignore
    }
  }
  const viteKey =
    import.meta.env.KEEPFRAME_FIREBASE_API_KEY ??
    import.meta.env.VITE_KEEPFRAME_FIREBASE_API_KEY ??
    import.meta.env.LOCKET_FIREBASE_API_KEY ??
    import.meta.env.VITE_LOCKET_FIREBASE_API_KEY;
  if (viteKey?.trim()) {
    return { apiKey: viteKey.trim(), platform: "ios" };
  }
  return undefined;
}

export async function saveDesktopFirebaseApiKey(apiKey: string): Promise<DesktopFirebaseKeyConfig> {
  const trimmed = apiKey.trim();
  if (!/^AIza[0-9A-Za-z_-]{26,60}$/.test(trimmed)) {
    throw new Error(
      "Firebase API Key không đúng định dạng (bắt đầu bằng 'AIza', thường gồm 39 ký tự).",
    );
  }
  if (isTauriRuntime()) {
    return invoke<DesktopFirebaseKeyConfig>("save_firebase_api_key", { apiKey: trimmed });
  }
  localStorage.setItem(LOCAL_STORAGE_API_KEY, trimmed);
  return { apiKey: trimmed, platform: "ios" };
}

export async function pickAndExtractFirebaseKeyFromApk(): Promise<DesktopFirebaseKeyConfig | null> {
  if (!isTauriRuntime()) {
    throw new Error(
      "Trích xuất trực tiếp từ gói cài đặt chỉ khả dụng trên ứng dụng Keepframe Desktop. Trên bản preview trình duyệt, vui lòng dán trực tiếp API Key.",
    );
  }
  return invoke<DesktopFirebaseKeyConfig | null>("pick_and_extract_firebase_key");
}

export interface PlatformInfo {
  os: string;
  displayServer: string;
  desktopEnvironment?: string | null;
  supportsDesktopPin: boolean;
  supportsWidgetPosition: boolean;
  isAppImage: boolean;
}

let cachedPlatformInfoPromise: Promise<PlatformInfo> | null = null;

function inferBrowserPlatformInfo(): PlatformInfo {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent.toLowerCase() : "";
  if (ua.includes("linux")) {
    return {
      os: "linux",
      displayServer: "wayland",
      desktopEnvironment: null,
      supportsDesktopPin: false,
      supportsWidgetPosition: false,
      isAppImage: false,
    };
  }
  if (ua.includes("mac")) {
    return {
      os: "macos",
      displayServer: "cocoa",
      desktopEnvironment: "macOS",
      supportsDesktopPin: false,
      supportsWidgetPosition: true,
      isAppImage: false,
    };
  }
  return {
    os: "windows",
    displayServer: "win32",
    desktopEnvironment: "Windows",
    supportsDesktopPin: true,
    supportsWidgetPosition: true,
    isAppImage: false,
  };
}

export function getPlatformInfo(): Promise<PlatformInfo> {
  if (!cachedPlatformInfoPromise) {
    if (isTauriRuntime()) {
      cachedPlatformInfoPromise = invoke<PlatformInfo>("get_platform_info").catch(() =>
        inferBrowserPlatformInfo(),
      );
    } else {
      cachedPlatformInfoPromise = Promise.resolve(inferBrowserPlatformInfo());
    }
  }
  return cachedPlatformInfoPromise;
}

export async function encodeImageToWebpNative(
  imageBytes: Uint8Array,
  quality = 0.88,
): Promise<Uint8Array> {
  const q = Math.round(Math.min(1, Math.max(0.1, quality)) * 100);
  const webpBase64 = await invoke<string>("encode_image_to_webp", {
    imageBase64: uint8ToBase64(imageBytes),
    quality: q,
  });
  return base64ToUint8(webpBase64);
}

export async function toggleDesktopWidget(visible?: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    window.open(`${window.location.pathname}#/widget`, "keepframe-widget", "width=356,height=384");
    return true;
  }
  return invoke<boolean>("toggle_widget_window", { visible: visible ?? null });
}

export async function setWidgetAlwaysOnTop(alwaysOnTop: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_widget_always_on_top", { alwaysOnTop });
}

export async function setWidgetMode(mode: "desktop" | "floating"): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_widget_mode", { mode });
}

export async function setWidgetLocked(locked: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_widget_locked", { locked });
}

export interface SavedAccountSummary {
  uid: string;
  displayName?: string | null;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  profilePictureUrl?: string | null;
  addedAtMs: number;
  lastUsedAtMs: number;
}

export interface AccountsVaultState {
  version: number;
  activeUid: string | null;
  accounts: SavedAccountSummary[];
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt?: string | null;
  installChannel: string;
  assetName?: string | null;
  assetSizeBytes?: number | null;
  canAutoInstall: boolean;
}

export interface UpdateProgressPayload {
  stage: "checking" | "downloading" | "verifying" | "applying" | string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  detail: string;
}

export interface UpdateApplyResult {
  action: "installer_launched" | "appimage_restarted" | "manual_deb" | "downloaded" | string;
  version: string;
  verifiedSha256: string;
  signatureVerified?: boolean;
  downloadedPath: string;
  manualCommand?: string | null;
  message: string;
}

export type WidgetSizePreset = "sm" | "md" | "lg";

export interface RichNotificationOptions {
  thumbnailUrl?: string | null;
  avatarUrl?: string | null;
  targetTab?: "feed" | "chat";
  peerUid?: string | null;
}

const LOCAL_STORAGE_VAULT_KEY = "keepframe_accounts_vault_v1";

function readBrowserVault(): AccountsVaultState {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_VAULT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AccountsVaultState;
      if (parsed && Array.isArray(parsed.accounts)) return parsed;
    }
  } catch {
    // ignore
  }
  return { version: 1, activeUid: null, accounts: [] };
}

function writeBrowserVault(vault: AccountsVaultState): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_VAULT_KEY, JSON.stringify(vault));
  } catch {
    // ignore
  }
}

export async function listSavedAccounts(): Promise<AccountsVaultState> {
  if (isTauriRuntime()) {
    return invoke<AccountsVaultState>("list_saved_accounts");
  }
  return readBrowserVault();
}

export async function upsertSavedAccountProfile(profile: {
  uid: string;
  displayName?: string | null;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  profilePictureUrl?: string | null;
}): Promise<AccountsVaultState> {
  if (isTauriRuntime()) {
    return invoke<AccountsVaultState>("upsert_saved_account_profile", {
      profile: {
        uid: profile.uid,
        displayName: profile.displayName ?? null,
        username: profile.username ?? null,
        email: profile.email ?? null,
        phone: profile.phone ?? null,
        profilePictureUrl: profile.profilePictureUrl ?? null,
      },
    });
  }
  const vault = readBrowserVault();
  const now = Date.now();
  const existing = vault.accounts.find((a) => a.uid === profile.uid);
  if (existing) {
    if (profile.displayName !== undefined) existing.displayName = profile.displayName;
    if (profile.username !== undefined) existing.username = profile.username;
    if (profile.email !== undefined) existing.email = profile.email;
    if (profile.phone !== undefined) existing.phone = profile.phone;
    if (profile.profilePictureUrl !== undefined) {
      existing.profilePictureUrl = profile.profilePictureUrl;
    }
    existing.lastUsedAtMs = now;
  } else {
    vault.accounts.push({
      uid: profile.uid,
      displayName: profile.displayName ?? null,
      username: profile.username ?? null,
      email: profile.email ?? null,
      phone: profile.phone ?? null,
      profilePictureUrl: profile.profilePictureUrl ?? null,
      addedAtMs: now,
      lastUsedAtMs: now,
    });
  }
  vault.activeUid = profile.uid;
  writeBrowserVault(vault);
  return vault;
}

export async function switchActiveAccount(uid: string): Promise<AccountsVaultState> {
  if (isTauriRuntime()) {
    return invoke<AccountsVaultState>("switch_active_account", { uid });
  }
  const vault = readBrowserVault();
  vault.activeUid = uid;
  const entry = vault.accounts.find((a) => a.uid === uid);
  if (entry) entry.lastUsedAtMs = Date.now();
  writeBrowserVault(vault);
  return vault;
}

export async function removeSavedAccount(uid: string): Promise<AccountsVaultState> {
  if (isTauriRuntime()) {
    return invoke<AccountsVaultState>("remove_saved_account", { uid });
  }
  const vault = readBrowserVault();
  vault.accounts = vault.accounts.filter((a) => a.uid !== uid);
  if (vault.activeUid === uid) {
    vault.activeUid = vault.accounts[0]?.uid ?? null;
  }
  writeBrowserVault(vault);
  return vault;
}

export async function updateTrayAccountTooltip(label: string | null): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("update_tray_account_tooltip", { label }).catch(() => undefined);
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    return {
      currentVersion: "2.1.0",
      latestVersion: "2.1.0",
      hasUpdate: false,
      releaseUrl: "https://github.com/tiendepzaivcll/LocketDesk/releases",
      releaseNotes: "",
      publishedAt: null,
      installChannel: "browser-preview",
      assetName: null,
      assetSizeBytes: null,
      canAutoInstall: false,
    };
  }
  return invoke<UpdateCheckResult>("check_for_app_update");
}

export async function downloadAndApplyUpdate(): Promise<UpdateApplyResult> {
  if (!isTauriRuntime()) {
    throw new Error("Tự động cập nhật chỉ khả dụng trên ứng dụng LocketDesk Desktop.");
  }
  return invoke<UpdateApplyResult>("download_and_apply_update");
}

export async function openUpdatesCacheFolder(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_updates_cache_folder");
}

export async function setWidgetSize(preset: WidgetSizePreset): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_widget_size", { preset });
}

export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("get_autostart_enabled");
}

export async function setAutostartEnabled(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_autostart_enabled", { enabled });
}

export async function showMainAppWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    window.location.hash = "#/";
    return;
  }
  await invoke("show_main_window");
}

export async function hideMainAppWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("hide_main_window");
}

export async function sendDesktopNotification(
  title: string,
  body: string,
  rich?: RichNotificationOptions,
): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await invoke("send_rich_notification", {
        payload: {
          title,
          body,
          thumbnailUrl: rich?.thumbnailUrl ?? null,
          avatarUrl: rich?.avatarUrl ?? null,
          targetTab: rich?.targetTab ?? "feed",
          peerUid: rich?.peerUid ?? null,
        },
      });
      return;
    } catch {
      // Fall back to standard Tauri notification plugin
    }
    let granted = await isPermissionGranted();
    if (!granted) {
      const permission = await requestPermission();
      granted = permission === "granted";
    }
    if (granted) {
      sendNotification({ title, body });
    }
    return;
  }

  if ("Notification" in window) {
    const icon = sanitizeTrustedMediaUrl(rich?.avatarUrl ?? rich?.thumbnailUrl) ?? undefined;
    if (Notification.permission === "granted") {
      new Notification(title, { body, ...(icon ? { icon } : {}) });
    } else if (Notification.permission !== "denied") {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        new Notification(title, { body, ...(icon ? { icon } : {}) });
      }
    }
  }
}

export async function saveMediaToDisk(url: string, suggestedFilename: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("pick_and_save_remote_media", {
      url,
      suggestedFilename,
    });
  }

  const safeUrl = sanitizeTrustedMediaUrl(url);
  if (!safeUrl) {
    throw new Error("Chặn tải media từ nguồn ngoài danh sách tin cậy.");
  }
  const a = document.createElement("a");
  a.href = safeUrl;
  a.download = suggestedFilename;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

export interface CompressedVideoOutput {
  videoBytes: Uint8Array;
  thumbnailBytes: Uint8Array;
  durationSec: number;
  codec: string;
}

export interface VideoTranscodeOptions {
  extHint?: string;
  priority?: "balanced" | "video" | "audio";
  trimStartSec?: number;
  trimDurationSec?: number;
}

export interface BulkExportMomentEntry {
  momentUid: string;
  url: string;
  suggestedFilename: string;
  authorName?: string | null;
  caption?: string | null;
  createdAtIso?: string | null;
  isVideo: boolean;
}

export interface BulkExportProgressPayload {
  completed: number;
  total: number;
  percent: number;
  currentLabel: string;
}

export interface BulkExportResult {
  saved: boolean;
  exportedCount: number;
  skippedCount: number;
  totalBytes: number;
  archivePath?: string | null;
}

export interface NowPlayingMedia {
  title: string;
  artist: string;
  sourceApp?: string | null;
}

export async function pickAndCompressVideoWithSidecar(
  priority: "balanced" | "video" | "audio",
  trimStartSec?: number,
  trimDurationSec?: number,
): Promise<CompressedVideoOutput | null> {
  if (!isTauriRuntime()) {
    throw new Error(
      "Nén video FFmpeg chạy native trong ứng dụng Tauri desktop. Trong chế độ preview trình duyệt, vui lòng chọn video dưới 6 MB.",
    );
  }
  const res = await invoke<{
    videoBase64: string;
    thumbnailBase64: string;
    sizeBytes: number;
    durationSec: number;
    codec: string;
  } | null>("pick_and_compress_video_for_locket", {
    priority,
    trimStartSec: trimStartSec ?? null,
    trimDurationSec: trimDurationSec ?? null,
  });

  if (!res) return null;

  return {
    videoBytes: base64ToUint8(res.videoBase64),
    thumbnailBytes: res.thumbnailBase64 ? base64ToUint8(res.thumbnailBase64) : new Uint8Array(),
    durationSec: res.durationSec,
    codec: res.codec,
  };
}

export async function transcodeVideoBytesForLocket(
  videoBytes: Uint8Array,
  options: VideoTranscodeOptions = {},
): Promise<CompressedVideoOutput> {
  if (!isTauriRuntime()) {
    throw new Error("Chuyển mã & nén video FFmpeg chỉ khả dụng trên ứng dụng LocketDesk Desktop.");
  }
  const res = await invoke<{
    videoBase64: string;
    thumbnailBase64: string;
    sizeBytes: number;
    durationSec: number;
    codec: string;
  }>("transcode_video_bytes_for_locket", {
    videoBase64: uint8ToBase64(videoBytes),
    extHint: options.extHint ?? "mp4",
    priority: options.priority ?? "balanced",
    trimStartSec: options.trimStartSec ?? null,
    trimDurationSec: options.trimDurationSec ?? null,
  });

  return {
    videoBytes: base64ToUint8(res.videoBase64),
    thumbnailBytes: res.thumbnailBase64 ? base64ToUint8(res.thumbnailBase64) : new Uint8Array(),
    durationSec: res.durationSec,
    codec: res.codec,
  };
}

export async function exportMomentsArchive(
  entries: BulkExportMomentEntry[],
  suggestedArchiveName?: string,
): Promise<BulkExportResult> {
  if (!isTauriRuntime()) {
    throw new Error("Sao lưu gói ZIP hàng loạt chỉ khả dụng trên ứng dụng LocketDesk Desktop.");
  }
  return invoke<BulkExportResult>("export_moments_archive", {
    entries: entries.map((e) => ({
      momentUid: e.momentUid,
      url: e.url,
      suggestedFilename: e.suggestedFilename,
      authorName: e.authorName ?? null,
      caption: e.caption ?? null,
      createdAtIso: e.createdAtIso ?? null,
      isVideo: e.isVideo,
    })),
    suggestedArchiveName: suggestedArchiveName ?? null,
  });
}

export async function detectNowPlayingMedia(): Promise<NowPlayingMedia | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<NowPlayingMedia | null>("detect_now_playing_media");
  } catch {
    return null;
  }
}

export interface FfmpegStatus {
  available: boolean;
  path: string;
  supportsHevc: boolean;
}

export interface MediaCacheStats {
  fileCount: number;
  totalBytes: number;
  limitMb: number;
}

export async function checkFfmpegStatus(): Promise<FfmpegStatus> {
  if (!isTauriRuntime()) {
    return { available: false, path: "", supportsHevc: false };
  }
  try {
    return await invoke<FfmpegStatus>("check_ffmpeg_status");
  } catch {
    return { available: false, path: "", supportsHevc: false };
  }
}

export function buildKfMediaUrl(key: string): string {
  const isWin =
    typeof navigator !== "undefined" && /windows|win32|win64/i.test(navigator.userAgent);
  return isWin ? `http://kfmedia.localhost/${key}` : `kfmedia://localhost/${key}`;
}

export async function lookupCachedMediaKeys(urls: string[]): Promise<(string | null)[]> {
  if (!isTauriRuntime() || urls.length === 0) {
    return urls.map(() => null);
  }
  try {
    return await invoke<(string | null)[]>("lookup_cached_media_keys", { urls });
  } catch {
    return urls.map(() => null);
  }
}

export async function cacheRemoteMedia(url: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string>("cache_remote_media", { url });
  } catch {
    return null;
  }
}

export async function getMediaCacheStats(): Promise<MediaCacheStats> {
  if (!isTauriRuntime()) {
    return { fileCount: 0, totalBytes: 0, limitMb: 200 };
  }
  try {
    return await invoke<MediaCacheStats>("get_media_cache_stats");
  } catch {
    return { fileCount: 0, totalBytes: 0, limitMb: 200 };
  }
}

export async function setMediaCacheLimitMb(limitMb: number): Promise<MediaCacheStats> {
  if (!isTauriRuntime()) {
    return { fileCount: 0, totalBytes: 0, limitMb };
  }
  return invoke<MediaCacheStats>("set_media_cache_limit_mb", { limitMb });
}

export async function clearMediaCache(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("clear_media_cache");
}

export async function connectChatWs(url: string, headers: Record<string, string>): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("chat_ws_connect", { url, headers });
}

export async function disconnectChatWs(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("chat_ws_disconnect");
}

export async function broadcastAppEvent<T>(eventName: string, payload: T): Promise<void> {
  if (isTauriRuntime()) {
    await emit(eventName, payload);
  } else if ("BroadcastChannel" in window) {
    const ch = new BroadcastChannel("keepframe_events");
    ch.postMessage({ eventName, payload });
    ch.close();
  }
}

export async function subscribeAppEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  if (isTauriRuntime()) {
    return listen<T>(eventName, (event) => handler(event.payload));
  }
  if ("BroadcastChannel" in window) {
    const ch = new BroadcastChannel("keepframe_events");
    ch.onmessage = (ev) => {
      const msg = ev.data as { eventName?: string; payload?: T } | undefined;
      if (msg?.eventName === eventName && msg.payload !== undefined) {
        handler(msg.payload);
      }
    };
    return () => ch.close();
  }
  return () => undefined;
}
