import { z } from "zod";
import { FIREBASE_TOKEN_URL, resolveFirebaseApiKey } from "../config/endpoints.ts";
import { AuthError } from "../errors/index.ts";
import {
  type DeviceProfile,
  type FirebaseAuthClientConfig,
  buildUserAgent,
  createDefaultDeviceProfile,
} from "../protocol/device.ts";
import type { HttpTransport } from "../transport/types.ts";
import type { SessionData, SessionStore } from "./types.ts";

const REFRESH_BUFFER_MS = 60_000;

const FirebaseRefreshResponseSchema = z.object({
  id_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.union([z.string(), z.number()]),
  user_id: z.string().optional(),
});

export interface SessionManagerOptions {
  store: SessionStore;
  transport: HttpTransport;
  firebaseApiKey?: string;
  firebaseAuthConfig?: FirebaseAuthClientConfig;
  deviceProfile?: DeviceProfile;
  now?: () => number;
}

/**
 * Coordinates in-memory session state, persistence, and single-flight JWT renewal.
 */
export class SessionManager {
  private readonly store: SessionStore;
  private readonly transport: HttpTransport;
  private readonly explicitApiKey: string | undefined;
  private readonly firebaseAuthConfig: FirebaseAuthClientConfig | undefined;
  private readonly now: () => number;

  private defaultDevice: DeviceProfile;
  private current: SessionData | null = null;
  private initialized = false;
  private refreshPromise: Promise<string> | null = null;

  constructor(options: SessionManagerOptions) {
    this.store = options.store;
    this.transport = options.transport;
    this.explicitApiKey = options.firebaseApiKey;
    this.firebaseAuthConfig = options.firebaseAuthConfig;
    this.defaultDevice = options.deviceProfile ?? createDefaultDeviceProfile();
    this.now = options.now ?? (() => Date.now());
  }

  public async init(): Promise<SessionData | null> {
    if (!this.initialized) {
      this.current = await this.store.load();
      if (this.current) {
        this.defaultDevice = this.current.device;
      }
      this.initialized = true;
    }
    return this.current;
  }

  public async getSession(): Promise<SessionData | null> {
    await this.init();
    return this.current;
  }

  public async isAuthenticated(): Promise<boolean> {
    const session = await this.getSession();
    return Boolean(session?.idToken && session?.uid && session?.refreshToken);
  }

  public async getDevice(): Promise<DeviceProfile> {
    const session = await this.getSession();
    return session?.device ?? this.defaultDevice;
  }

  public async setSession(session: SessionData): Promise<void> {
    this.current = session;
    this.defaultDevice = session.device;
    this.initialized = true;
    await this.store.save(session);
  }

  public async clearSession(): Promise<void> {
    this.current = null;
    this.initialized = true;
    await this.store.clear();
  }

  /**
   * Returns a valid Firebase JWT idToken, automatically refreshing with single-flight locking
   * if within 60 seconds of expiry or when `forceRefresh` is true.
   */
  public async getValidIdToken(forceRefresh = false): Promise<string> {
    const session = await this.getSession();
    if (!session) {
      throw new AuthError("Not authenticated. Please login first.");
    }

    const needsRefresh = forceRefresh || this.now() >= session.expiresAtMs - REFRESH_BUFFER_MS;
    if (!needsRefresh) {
      return session.idToken;
    }

    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = this.performRefresh(session).finally(() => {
      this.refreshPromise = null;
    });
    return this.refreshPromise;
  }

  private async performRefresh(session: SessionData): Promise<string> {
    if (!session.refreshToken) {
      throw new AuthError("No refresh token available to renew session.");
    }

    const apiKey = resolveFirebaseApiKey(this.explicitApiKey);
    const url = `${FIREBASE_TOKEN_URL}?key=${encodeURIComponent(apiKey)}`;
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
    }).toString();

    const refreshHeaders: Record<string, string> =
      this.firebaseAuthConfig?.platform === "android" && this.firebaseAuthConfig.androidCertSha1
        ? {
            "User-Agent": buildUserAgent(session.device),
            "X-Android-Package": this.firebaseAuthConfig.androidPackage ?? session.device.bundleId,
            "X-Android-Cert": this.firebaseAuthConfig.androidCertSha1.trim().toUpperCase(),
            "Content-Type": "application/x-www-form-urlencoded",
          }
        : {
            "User-Agent": buildUserAgent(session.device),
            "X-Ios-Bundle-Identifier": session.device.bundleId,
            "Content-Type": "application/x-www-form-urlencoded",
          };

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: refreshHeaders,
      body,
    });

    let rawJson: unknown;
    try {
      rawJson = response.json();
    } catch {
      rawJson = response.text;
    }

    if (response.status !== 200) {
      const errorMsg = extractFirebaseErrorMessage(rawJson) ?? `HTTP ${response.status}`;
      throw new AuthError(`Token refresh failed: ${errorMsg}`, response.status, rawJson);
    }

    const parsed = FirebaseRefreshResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new AuthError("Unexpected token refresh response shape.", response.status, rawJson);
    }

    const expiresInSec = Number(parsed.data.expires_in);
    const updated: SessionData = {
      uid: parsed.data.user_id || session.uid,
      email: session.email,
      ...(session.phone !== undefined ? { phone: session.phone } : {}),
      idToken: parsed.data.id_token,
      refreshToken: parsed.data.refresh_token,
      expiresAtMs: this.now() + expiresInSec * 1000,
      device: session.device,
    };

    await this.setSession(updated);
    return updated.idToken;
  }
}

function extractFirebaseErrorMessage(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const err = (payload as { error?: unknown }).error;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    return typeof msg === "string" ? msg : null;
  }
  return typeof err === "string" ? err : null;
}
