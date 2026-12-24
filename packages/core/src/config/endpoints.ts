import { ConfigError } from "../errors/index.ts";

export const LOCKET_API_BASE = "https://api.locketcamera.com";
export const LOCKET_PUBLIC_WEB_BASE = "https://locket.cam";
export const FIREBASE_AUTH_BASE = "https://identitytoolkit.googleapis.com/v1/accounts";
export const FIREBASE_VERIFY_CUSTOM_TOKEN_URL =
  "https://www.googleapis.com/identitytoolkit/v3/relyingparty/verifyCustomToken";
export const FIREBASE_TOKEN_URL = "https://securetoken.googleapis.com/v1/token";
export const FIREBASE_PROJECT_ID = "locket-4252a";
export const FIRESTORE_BASE_URL = "https://firestore.googleapis.com/v1";
export const FIREBASE_IOS_APP_ID = "1:641029076083:ios:cc8eb46290d69b234fa606";
export const FIREBASE_ANDROID_APP_ID = "1:641029076083:android:eac8183b796b856d4fa606";
export const FIREBASE_STORAGE_IMG_URL = "https://firebasestorage.googleapis.com/v0/b/locket-img/o";
export const FIREBASE_STORAGE_VIDEO_URL =
  "https://firebasestorage.googleapis.com/v0/b/locket-video/o";
export const LOCKET_WS_CHAT_URL = "wss://api.locketcamera.com/wss_v2/chat";
export const LOCKET_MAX_VIDEO_BYTES = 6_291_455;
export const DEFAULT_BUNDLE_ID = "com.locket.Locket";

export const FIRESTORE_DATABASE_DEFAULT = "(default)" as const;
export const FIRESTORE_DATABASE_LOCKET = "locket" as const;

export type FirestoreDatabaseId =
  | typeof FIRESTORE_DATABASE_DEFAULT
  | typeof FIRESTORE_DATABASE_LOCKET;

/**
 * Resolves the Firebase Web/Client API key from an explicit override, `KEEPFRAME_FIREBASE_API_KEY`,
 * or legacy `LOCKET_FIREBASE_API_KEY`.
 */
export function resolveFirebaseApiKey(explicit?: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const candidate = (
    explicit ??
    proc?.env?.KEEPFRAME_FIREBASE_API_KEY ??
    proc?.env?.LOCKET_FIREBASE_API_KEY ??
    ""
  ).trim();
  if (!candidate) {
    throw new ConfigError(
      "Chưa có Firebase API key. Vui lòng thiết lập API key trong màn hình Đăng nhập hoặc biến môi trường KEEPFRAME_FIREBASE_API_KEY.",
    );
  }
  return candidate;
}
