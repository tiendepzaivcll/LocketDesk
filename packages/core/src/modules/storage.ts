import {
  FIREBASE_IOS_APP_ID,
  FIREBASE_STORAGE_IMG_URL,
  FIREBASE_STORAGE_VIDEO_URL,
  LOCKET_MAX_VIDEO_BYTES,
} from "../config/endpoints.ts";
import { ApiError, AuthError, ValidationError } from "../errors/index.ts";
import { buildUserAgent } from "../protocol/device.ts";
import type { SessionManager } from "../session/manager.ts";
import type { HttpTransport } from "../transport/types.ts";

const RANDOM_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function randomStorageId(length = 20): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    const idx = (bytes[i] ?? 0) % RANDOM_ID_ALPHABET.length;
    out += RANDOM_ID_ALPHABET[idx] ?? "a";
  }
  return out;
}

/**
 * Handles media uploads to Firebase Storage buckets (`locket-img`, `locket-video`)
 * using Google's 2-step Resumable Upload protocol.
 */
export class StorageModule {
  private readonly transport: HttpTransport;
  private readonly session: SessionManager;

  constructor(transport: HttpTransport, session: SessionManager) {
    this.transport = transport;
    this.session = session;
  }

  public async uploadMomentImage(bytes: Uint8Array, contentType = "image/webp"): Promise<string> {
    if (bytes.byteLength === 0) {
      throw new ValidationError("Image bytes must not be empty.");
    }
    const uid = await this.requireUid();
    const ext = contentType.includes("png") ? "png" : contentType.includes("jpeg") ? "jpg" : "webp";
    const objectPath = `users/${uid}/moments/thumbnails/${randomStorageId(20)}.${ext}`;
    return this.resumableUpload(FIREBASE_STORAGE_IMG_URL, objectPath, bytes, contentType, uid);
  }

  public async uploadMomentVideo(bytes: Uint8Array, contentType = "video/mp4"): Promise<string> {
    if (bytes.byteLength === 0) {
      throw new ValidationError("Video bytes must not be empty.");
    }
    if (bytes.byteLength > LOCKET_MAX_VIDEO_BYTES) {
      const mb = (bytes.byteLength / (1024 * 1024)).toFixed(2);
      throw new ValidationError(
        `Video size (${mb} MB) exceeds Locket's strict 6 MB (${LOCKET_MAX_VIDEO_BYTES} bytes) limit. Please compress first.`,
      );
    }
    const uid = await this.requireUid();
    const objectPath = `users/${uid}/moments/videos/${randomStorageId(20)}.mp4`;
    return this.resumableUpload(FIREBASE_STORAGE_VIDEO_URL, objectPath, bytes, contentType, uid);
  }

  public async uploadAvatar(bytes: Uint8Array, contentType = "image/webp"): Promise<string> {
    if (bytes.byteLength === 0) {
      throw new ValidationError("Avatar bytes must not be empty.");
    }
    const uid = await this.requireUid();
    const token = await this.session.getValidIdToken();
    const device = await this.session.getDevice();
    const objectPath = `users/${uid}/public/profile_pic.webp`;
    const encodedPath = encodeURIComponent(objectPath);
    const url = `${FIREBASE_STORAGE_IMG_URL}/${encodedPath}`;

    const res = await this.transport.request({
      method: "POST",
      url,
      headers: {
        Authorization: `Firebase ${token}`,
        "Content-Type": contentType,
        "x-firebase-storage-version": "ios/12.12.1",
        "x-firebase-gmpid": FIREBASE_IOS_APP_ID,
        "User-Agent": `${buildUserAgent(device)} (GTMSUF/1)`,
      },
      body: bytes,
    });

    if (res.status < 200 || res.status >= 300) {
      throw new ApiError(`Avatar upload failed (HTTP ${res.status})`, res.status, res.text);
    }

    const dlToken = extractDownloadToken(res.text) ?? crypto.randomUUID();
    return `${FIREBASE_STORAGE_IMG_URL}/${encodedPath}?alt=media&token=${encodeURIComponent(dlToken)}`;
  }

  private async resumableUpload(
    bucketBaseUrl: string,
    objectPath: string,
    bytes: Uint8Array,
    contentType: string,
    uid: string,
  ): Promise<string> {
    const token = await this.session.getValidIdToken();
    const device = await this.session.getDevice();
    const encodedName = encodeURIComponent(objectPath);
    const initUrl = `${bucketBaseUrl}/${encodedName}?uploadType=resumable&name=${encodedName}`;

    const initResponse = await this.transport.request({
      method: "POST",
      url: initUrl,
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        Authorization: `Firebase ${token}`,
        "x-goog-upload-protocol": "resumable",
        "x-goog-upload-command": "start",
        "x-goog-upload-content-type": contentType,
        "x-goog-upload-content-length": String(bytes.byteLength),
        "x-firebase-storage-version": "ios/12.12.1",
        "x-firebase-gmpid": FIREBASE_IOS_APP_ID,
        "User-Agent": `${buildUserAgent(device)} (GTMSUF/1)`,
      },
      body: JSON.stringify({
        bucket: "",
        contentType,
        name: objectPath,
        metadata: {
          visibility: "private",
          creator: uid,
        },
        cacheControl: "public, max-age=604800",
      }),
    });

    if (initResponse.status < 200 || initResponse.status >= 300) {
      throw new ApiError(
        `Storage upload initialization failed (HTTP ${initResponse.status})`,
        initResponse.status,
        initResponse.text,
      );
    }

    const uploadUrl = getHeaderCaseInsensitive(initResponse.headers, "x-goog-upload-url");
    if (!uploadUrl) {
      throw new ApiError("Missing x-goog-upload-url header from Firebase Storage.");
    }

    const uploadResponse = await this.transport.request({
      method: "PUT",
      url: uploadUrl,
      headers: {
        "Content-Type": "application/octet-stream",
        "x-goog-upload-protocol": "resumable",
        "x-goog-upload-command": "upload, finalize",
        "x-goog-upload-offset": "0",
        "x-goog-upload-content-length": String(bytes.byteLength),
      },
      body: bytes,
      timeoutMs: 60_000,
    });

    if (uploadResponse.status < 200 || uploadResponse.status >= 300) {
      throw new ApiError(
        `Storage upload transfer failed (HTTP ${uploadResponse.status})`,
        uploadResponse.status,
        uploadResponse.text,
      );
    }

    const downloadToken = extractDownloadToken(uploadResponse.text) ?? crypto.randomUUID();
    return `${bucketBaseUrl}/${encodedName}?alt=media&token=${encodeURIComponent(downloadToken)}`;
  }

  private async requireUid(): Promise<string> {
    const session = await this.session.getSession();
    if (!session?.uid) {
      throw new AuthError("Not authenticated. Please login first.");
    }
    return session.uid;
  }
}

function getHeaderCaseInsensitive(
  headers: Record<string, string>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return v;
    }
  }
  return undefined;
}

function extractDownloadToken(responseText: string): string | undefined {
  try {
    const json = JSON.parse(responseText) as { downloadTokens?: unknown };
    if (typeof json.downloadTokens === "string" && json.downloadTokens.length > 0) {
      return json.downloadTokens.split(",")[0]?.trim();
    }
  } catch {
    // Ignore non-JSON bodies
  }
  return undefined;
}
