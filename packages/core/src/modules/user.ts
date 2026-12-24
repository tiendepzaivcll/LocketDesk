import { LOCKET_PUBLIC_WEB_BASE } from "../config/endpoints.ts";
import { ApiError, ValidationError } from "../errors/index.ts";
import { type UserProfile, normalizeUserProfile } from "../models/user.ts";
import type { LocketCallableClient } from "../protocol/callable.ts";
import { buildUserAgent } from "../protocol/device.ts";
import type { SessionManager } from "../session/manager.ts";
import type { HttpTransport } from "../transport/types.ts";
import type { AuthModule } from "./auth.ts";
import type { StorageModule } from "./storage.ts";

const BATCH_SIZE = 50;
const FALLBACK_CONCURRENCY = 5;
const PROFILE_CACHE_TTL_MS = 5 * 60_000;

export interface UpdateProfileOptions {
  firstName?: string;
  lastName?: string;
  birthday?: string;
  profilePictureUrl?: string;
}

export class UserModule {
  private readonly callable: LocketCallableClient;
  private readonly transport: HttpTransport;
  private readonly session: SessionManager;
  private readonly auth: AuthModule;
  private readonly storage: StorageModule | undefined;
  private readonly profileCache = new Map<string, { profile: UserProfile; cachedAt: number }>();

  constructor(
    callable: LocketCallableClient,
    transport: HttpTransport,
    session: SessionManager,
    auth: AuthModule,
    storage?: StorageModule,
  ) {
    this.callable = callable;
    this.transport = transport;
    this.session = session;
    this.auth = auth;
    this.storage = storage;
  }

  /**
   * Fetches user profile by UID (defaults to the signed-in user).
   * Enriches self profile with Firebase Auth `photoUrl` and `email`.
   */
  public async getProfile(userUid?: string): Promise<UserProfile> {
    const current = await this.session.getSession();
    const targetUid = userUid ?? current?.uid;
    if (!targetUid) {
      throw new ValidationError("Cannot fetch profile: no userUid provided and not logged in.");
    }

    const res = await this.callable.call<Record<string, unknown>>("fetchUserV2", {
      user_uid: targetUid,
    });
    const profile = normalizeUserProfile(res.data ?? res.raw, targetUid);

    if (current && targetUid === current.uid) {
      try {
        const fbInfo = await this.auth.lookupFirebaseAccount();
        if (fbInfo?.photoUrl) {
          profile.profilePictureUrl = fbInfo.photoUrl;
        }
        if (fbInfo?.email) {
          profile.email = fbInfo.email;
        }
      } catch {
        // Non-fatal enrichment
      }
    }

    if (profile.uid) {
      this.profileCache.set(profile.uid, { profile, cachedAt: Date.now() });
    }

    return profile;
  }

  /**
   * Batch-fetches user profiles using APK v2.2.3 `fetchUsers`, falling back cleanly
   * to bounded-concurrency `fetchUserV2` calls if `fetchUsers` rejects or returns incompatible data.
   */
  public async getProfilesBatch(userUids: string[]): Promise<Map<string, UserProfile>> {
    const uniqueUids = Array.from(new Set(userUids.map((u) => u.trim()).filter(Boolean)));
    const results = new Map<string, UserProfile>();
    if (uniqueUids.length === 0) {
      return results;
    }

    const now = Date.now();
    const toFetch: string[] = [];
    for (const uid of uniqueUids) {
      const cached = this.profileCache.get(uid);
      if (cached && now - cached.cachedAt < PROFILE_CACHE_TTL_MS) {
        results.set(uid, cached.profile);
      } else {
        toFetch.push(uid);
      }
    }

    if (toFetch.length === 0) {
      return results;
    }

    const missing: string[] = [];
    for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
      const chunk = toFetch.slice(i, i + BATCH_SIZE);
      try {
        const res = await this.callable.call<unknown>("fetchUsers", {
          user_uids: chunk,
          include_friendship_scoped_data: true,
        });
        const items = extractFetchedUsersArray(res.data);
        if (items.length === 0) {
          missing.push(...chunk);
          continue;
        }
        const seenInChunk = new Set<string>();
        for (const item of items) {
          const profile = normalizeUserProfile(item);
          if (profile.uid) {
            results.set(profile.uid, profile);
            this.profileCache.set(profile.uid, { profile, cachedAt: Date.now() });
            seenInChunk.add(profile.uid);
          }
        }
        for (const uid of chunk) {
          if (!seenInChunk.has(uid)) {
            missing.push(uid);
          }
        }
      } catch {
        missing.push(...chunk);
      }
    }

    if (missing.length > 0) {
      await runWithConcurrency(missing, FALLBACK_CONCURRENCY, async (uid) => {
        try {
          const profile = await this.getProfile(uid);
          results.set(uid, profile);
        } catch {
          // Leave missing UID unhydrated rather than failing the entire batch
        }
      });
    }

    return results;
  }

  /**
   * Updates the signed-in user's profile fields (`firstName`, `lastName`, `birthday`, `profilePictureUrl`)
   * via `POST /changeProfileInfo` and invalidates the self profile cache.
   */
  public async updateProfile(options: UpdateProfileOptions): Promise<UserProfile> {
    const payload: Record<string, unknown> = {};
    if (options.firstName !== undefined) payload.first_name = options.firstName.trim();
    if (options.lastName !== undefined) payload.last_name = options.lastName.trim();
    if (options.birthday !== undefined) payload.birthday = options.birthday.trim();
    if (options.profilePictureUrl !== undefined) {
      payload.profile_picture_url = options.profilePictureUrl.trim();
    }

    if (Object.keys(payload).length === 0) {
      throw new ValidationError("At least one profile field must be provided to updateProfile.");
    }

    await this.callable.call<Record<string, unknown>>("changeProfileInfo", payload);
    const current = await this.session.getSession();
    if (current?.uid) {
      this.profileCache.delete(current.uid);
    }
    return this.getProfile();
  }

  /**
   * Uploads a square WebP avatar, updates Firebase Auth `photoUrl`, and syncs `changeProfileInfo`.
   */
  public async updateAvatar(webpBytes: Uint8Array): Promise<UserProfile> {
    if (!this.storage) {
      throw new ValidationError("StorageModule is required to update avatar.");
    }
    const photoUrl = await this.storage.uploadAvatar(webpBytes, "image/webp");
    await this.auth.updateFirebasePhotoUrl(photoUrl);
    await this.callable
      .call<Record<string, unknown>>("changeProfileInfo", { profile_picture_url: photoUrl })
      .catch(() => undefined);

    const current = await this.session.getSession();
    if (current?.uid) {
      this.profileCache.delete(current.uid);
    }
    return this.getProfile();
  }

  /**
   * Resolves a user profile by `@username`, trying `getUserByUsername` first
   * and falling back to `locket.cam/<username>` invite token resolution.
   */
  public async getByUsername(username: string): Promise<UserProfile> {
    const clean = username.trim().replace(/^@+/, "");
    if (!clean) {
      throw new ValidationError("Username must not be empty.");
    }

    try {
      const res = await this.callable.call<Record<string, unknown>>("getUserByUsername", {
        username: clean,
      });
      const payload = res.data ?? res.raw;
      const userObj =
        typeof payload === "object" && payload !== null && "user" in payload
          ? (payload as { user: unknown }).user
          : payload;
      const profile = normalizeUserProfile(userObj);
      if (profile.uid) {
        return profile;
      }
    } catch {
      // Fall through to public invite link resolution
    }

    const token = await this.resolveInviteTokenFromUsername(clean);
    if (token) {
      const res = await this.callable.call<Record<string, unknown>>("fetchUserForInviteToken", {
        invite_token: token,
      });
      const payload = res.data ?? res.raw;
      const userObj =
        typeof payload === "object" && payload !== null && "user" in payload
          ? (payload as { user: unknown }).user
          : payload;
      const profile = normalizeUserProfile(userObj);
      if (profile.uid) {
        return profile;
      }
    }

    throw new ApiError(`User not found for username @${clean}`, 404);
  }

  public async resolveInviteTokenFromUsername(username: string): Promise<string | null> {
    const clean = username.trim().replace(/^@+/, "");
    const device = await this.session.getDevice();
    const url = `${LOCKET_PUBLIC_WEB_BASE}/${encodeURIComponent(clean)}`;

    try {
      const response = await this.transport.request({
        method: "GET",
        url,
        headers: {
          "User-Agent": buildUserAgent(device),
          Accept: "text/html,application/xhtml+xml",
        },
      });
      if (response.status >= 400) {
        return null;
      }
      const encodedMatch = response.text.match(/locket\.camera%2Finvites%2F([a-zA-Z0-9]+)/);
      if (encodedMatch?.[1]) {
        return encodedMatch[1];
      }
      const plainMatch = response.text.match(/locket\.camera\/invites\/([a-zA-Z0-9]+)/);
      return plainMatch?.[1] ?? null;
    } catch {
      return null;
    }
  }
}

function extractFetchedUsersArray(data: unknown): unknown[] {
  if (Array.isArray(data)) {
    return data;
  }
  if (typeof data === "object" && data !== null) {
    const rec = data as Record<string, unknown>;
    if (Array.isArray(rec.users)) return rec.users;
    if (Array.isArray(rec.data)) return rec.data;
  }
  return [];
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      if (current !== undefined) {
        await worker(current);
      }
    }
  });
  await Promise.all(workers);
}
