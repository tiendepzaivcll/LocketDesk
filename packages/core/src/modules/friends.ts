import { FIRESTORE_DATABASE_DEFAULT } from "../config/endpoints.ts";
import { ApiError, AuthError } from "../errors/index.ts";
import type { FriendRecommendation, FriendRecord, FriendRequestsResult } from "../models/friend.ts";
import { type UserProfile, normalizeUserProfile } from "../models/user.ts";
import type { LocketCallableClient } from "../protocol/callable.ts";
import type { FirestoreClient } from "../protocol/firestore.ts";
import { wrapInt64 } from "../protocol/protobuf.ts";
import type { SessionManager } from "../session/manager.ts";
import type { UserModule } from "./user.ts";

export class FriendsModule {
  private readonly callable: LocketCallableClient;
  private readonly firestore: FirestoreClient;
  private readonly session: SessionManager;
  private readonly user: UserModule;

  constructor(
    callable: LocketCallableClient,
    firestore: FirestoreClient,
    session: SessionManager,
    user: UserModule,
  ) {
    this.callable = callable;
    this.firestore = firestore;
    this.session = session;
    this.user = user;
  }

  /**
   * Lists all friend UIDs from Firestore `(default)` `users/{myUid}/friends` with full pagination.
   */
  public async listFriendUids(): Promise<string[]> {
    const uid = await this.requireUid();
    return this.listSubcollectionIds(`users/${uid}/friends`);
  }

  /**
   * Lists all friends hydrated with full user profiles.
   */
  public async listFriends(): Promise<FriendRecord[]> {
    const friendUids = await this.listFriendUids();
    if (friendUids.length === 0) {
      return [];
    }
    const profileMap = await this.user.getProfilesBatch(friendUids);
    return friendUids.map((uid) => ({
      uid,
      profile: profileMap.get(uid) ?? null,
    }));
  }

  /**
   * Lists incoming and outgoing friend requests from Firestore `(default)` with full profiles.
   */
  public async listFriendRequests(): Promise<FriendRequestsResult> {
    const uid = await this.requireUid();
    const [incomingIds, outgoingIds] = await Promise.all([
      this.listSubcollectionIds(`users/${uid}/incoming_friend_requests`),
      this.listSubcollectionIds(`users/${uid}/outgoing_friend_requests`),
    ]);

    const allIds = Array.from(new Set([...incomingIds, ...outgoingIds]));
    const profileMap =
      allIds.length > 0 ? await this.user.getProfilesBatch(allIds) : new Map<string, UserProfile>();

    return {
      incoming: incomingIds.map((id) => ({ uid: id, profile: profileMap.get(id) ?? null })),
      outgoing: outgoingIds.map((id) => ({ uid: id, profile: profileMap.get(id) ?? null })),
    };
  }

  public async resolveInviteTokenFromUsername(username: string): Promise<string | null> {
    return this.user.resolveInviteTokenFromUsername(username);
  }

  public async fetchUserByInviteToken(inviteToken: string): Promise<UserProfile> {
    const res = await this.callable.call<Record<string, unknown>>("fetchUserForInviteToken", {
      invite_token: inviteToken,
    });
    const payload = res.data ?? res.raw;
    const userObj =
      typeof payload === "object" && payload !== null && "user" in payload
        ? (payload as { user: unknown }).user
        : payload;
    return normalizeUserProfile(userObj);
  }

  public async sendFriendRequest(
    userUid: string,
    source = "inviteCardPopup",
  ): Promise<Record<string, unknown>> {
    try {
      const res = await this.callable.call<Record<string, unknown>>("sendFriendRequest", {
        user_uid: userUid,
        source,
        platform: "iOS",
        create_ofr_for_temp_users: false,
        share_history_eligible: true,
        get_reengagement_status: false,
        prompted_reengagement: false,
        rollcall: false,
        invite_variant: wrapInt64(1002),
      });
      return res.data ?? res.raw;
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.statusCode === 401 || /unauthenticated|unauthorized/i.test(err.message))
      ) {
        throw new ApiError(
          "Locket yêu cầu xác thực thiết bị di động (Firebase App Check / reCAPTCHA) khi gửi lời mời kết bạn trực tiếp. Vui lòng chia sẻ Link mời cá nhân hoặc gửi lời mời trên ứng dụng Locket điện thoại.",
          403,
          err.details,
          err,
        );
      }
      throw err;
    }
  }

  public async sendFriendRequestByUsername(username: string): Promise<Record<string, unknown>> {
    const profile = await this.user.getByUsername(username);
    if (!profile.uid) {
      throw new ApiError(`User not found for username @${username}`, 404);
    }
    return this.sendFriendRequest(profile.uid);
  }

  public async acceptFriendRequest(userUid: string): Promise<Record<string, unknown>> {
    const device = await this.session.getDevice();
    const res = await this.callable.call<Record<string, unknown>>("acceptFriendRequest", {
      user_uid: userUid,
      during_signup: false,
      ios_version: `${device.appVersion}.${device.buildNumber}`,
    });
    return res.data ?? res.raw;
  }

  public async deleteFriendRequest(
    userUid: string,
    direction: "incoming" | "outgoing",
  ): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("deleteFriendRequest", {
      user_uid: userUid,
      direction,
    });
    return res.data ?? res.raw;
  }

  public async removeFriend(userUid: string): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("removeFriend", {
      user_uid: userUid,
    });
    return res.data ?? res.raw;
  }

  public async blockUser(userUid: string): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("blockFriend", {
      user_uid: userUid,
    });
    return res.data ?? res.raw;
  }

  public async unblockUser(userUid: string): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("unblockUser", {
      user_uid: userUid,
    });
    return res.data ?? res.raw;
  }

  /**
   * Lists blocked users from Firestore `(default)` `users/{myUid}/blocked_users` hydrated with profiles.
   */
  public async listBlockedUsers(): Promise<FriendRecord[]> {
    const uid = await this.requireUid();
    const blockedIds = await this.listSubcollectionIds(`users/${uid}/blocked_users`);
    if (blockedIds.length === 0) {
      return [];
    }
    const profileMap = await this.user.getProfilesBatch(blockedIds);
    return blockedIds.map((id) => ({
      uid: id,
      profile: profileMap.get(id) ?? null,
    }));
  }

  public async toggleFriendHidden(userUid: string): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("toggleFriendHidden", {
      user_uid: userUid,
    });
    return res.data ?? res.raw;
  }

  public async getGroupsState(): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("getGroupsState", {});
    return res.data ?? res.raw;
  }

  /**
   * Fetches mutual-friend recommendations via `POST /getFriendRecommendations`.
   */
  public async getFriendRecommendations(
    dismissedUserIds: string[] = [],
  ): Promise<FriendRecommendation[]> {
    let res: Awaited<ReturnType<LocketCallableClient["call"]>>;
    try {
      res = await this.callable.call<Record<string, unknown>>("getFriendRecommendations", {
        dismissed_user_ids: dismissedUserIds,
        version: 1,
      });
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.statusCode === 401 || /unauthenticated|unauthorized/i.test(err.message))
      ) {
        throw new ApiError(
          "Tính năng Gợi ý từ bạn chung đang được Locket bảo vệ bởi Firebase App Check (chỉ khả dụng trên app di động).",
          403,
          err.details,
          err,
        );
      }
      throw err;
    }
    const payload = (res.data ?? res.raw) as Record<string, unknown>;
    const rawList = Array.isArray(payload.recommendations) ? payload.recommendations : [];
    const entries = rawList
      .map((item): { uid: string; mutualFriendCount: number } | null => {
        if (typeof item !== "object" || item === null) return null;
        const rec = item as Record<string, unknown>;
        const uid = typeof rec.user_uid === "string" ? rec.user_uid : "";
        if (!uid) return null;
        const mutual = typeof rec.mutual_friend_count === "number" ? rec.mutual_friend_count : 0;
        return { uid, mutualFriendCount: mutual };
      })
      .filter((e): e is { uid: string; mutualFriendCount: number } => e !== null);

    if (entries.length === 0) return [];
    const profileMap = await this.user.getProfilesBatch(entries.map((e) => e.uid));
    return entries.map((e) => ({
      uid: e.uid,
      mutualFriendCount: e.mutualFriendCount,
      profile: profileMap.get(e.uid) ?? null,
    }));
  }

  /**
   * Queries current friendship status with another user (`POST /getFriendshipStatus`).
   */
  public async getFriendshipStatus(userId: string): Promise<string | null> {
    const res = await this.callable.call<Record<string, unknown>>("getFriendshipStatus", {
      user_id: userId,
    });
    const payload = res.data ?? res.raw;
    return typeof payload.status === "string"
      ? payload.status
      : typeof payload.friendship_status === "string"
        ? payload.friendship_status
        : null;
  }

  /**
   * Generates a personal invite token via `POST /generateInviteToken`.
   */
  public async generateInviteToken(): Promise<string | null> {
    const res = await this.callable.call<Record<string, unknown>>("generateInviteToken", {});
    const payload = res.data ?? res.raw;
    return typeof payload.invite_token === "string" && payload.invite_token.length > 0
      ? payload.invite_token
      : null;
  }

  private async listSubcollectionIds(collectionPath: string): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;

    do {
      const page = await this.firestore.listDocuments(FIRESTORE_DATABASE_DEFAULT, collectionPath, {
        pageSize: 200,
        ...(pageToken !== undefined ? { pageToken } : {}),
      });
      for (const doc of page.documents) {
        if (doc.id) {
          ids.push(doc.id);
        }
      }
      pageToken = page.nextPageToken;
    } while (pageToken);

    return ids;
  }

  private async requireUid(): Promise<string> {
    const session = await this.session.getSession();
    if (!session?.uid) {
      throw new AuthError("Not authenticated. Please login first.");
    }
    return session.uid;
  }
}
