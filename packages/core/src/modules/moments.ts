import { FIRESTORE_DATABASE_DEFAULT, FIRESTORE_DATABASE_LOCKET } from "../config/endpoints.ts";
import { ApiError, AuthError, FirestoreError, ValidationError } from "../errors/index.ts";
import type { LocketOverlayPayload } from "../models/caption.ts";
import {
  type FeedFetchOptions,
  type FeedPageResult,
  type MomentItem,
  normalizeMoment,
} from "../models/moment.ts";
import {
  type GetRollcallOptions,
  type RollcallFeedResult,
  type RollcallPost,
  compareIsoWeeks,
  getIsoWeekInfo,
  getIsoWeeksInYear,
  normalizeRollcallPost,
} from "../models/rollcall.ts";
import type { LocketCallableClient } from "../protocol/callable.ts";
import {
  type DecodedFirestoreDocument,
  type FirestoreClient,
  assertSafeFirestoreId,
} from "../protocol/firestore.ts";
import { parseLocketTimestamp, wrapInt64 } from "../protocol/protobuf.ts";
import type { SessionManager } from "../session/manager.ts";
import type { FriendsModule } from "./friends.ts";
import type { UserModule } from "./user.ts";

const DEFAULT_LIMIT = 20;
const DEFAULT_MAX_PAGES = 5;
const DEFAULT_FIRESTORE_PAGE_SIZE = 50;
const ROLLCALL_CACHE_TTL_MS = 60_000;
const DEFAULT_ROLLCALL_RETRY_DELAYS_MS = [700, 1400];

export interface PostMomentOptions {
  thumbnailUrl: string;
  videoUrl?: string;
  caption?: string;
  overlays?: LocketOverlayPayload[];
  recipients?: string[];
  isPrivate?: boolean;
  groupId?: string;
  updateStreak?: boolean;
}

export interface MomentViewer {
  userUid: string;
  viewedAt: Date | null;
  viewedAtIso: string | null;
}

export interface MomentReactionDetail {
  userUid: string;
  emoji: string;
  createdAt: Date | null;
  createdAtIso: string | null;
}

export interface MomentViewsResult {
  count: number;
  viewers: MomentViewer[];
  reactions: MomentReactionDetail[];
}

export class MomentsModule {
  private readonly callable: LocketCallableClient;
  private readonly firestore: FirestoreClient;
  private readonly session: SessionManager;
  private readonly friends: FriendsModule;
  private readonly user: UserModule;
  private readonly rollcallCache = new Map<
    string,
    { result: RollcallFeedResult; expiresAtMs: number }
  >();
  private readonly rollcallInFlight = new Map<string, Promise<RollcallFeedResult>>();

  constructor(
    callable: LocketCallableClient,
    firestore: FirestoreClient,
    session: SessionManager,
    friends: FriendsModule,
    user: UserModule,
  ) {
    this.callable = callable;
    this.firestore = firestore;
    this.session = session;
    this.friends = friends;
    this.user = user;
  }

  /**
   * Fetches deleted moment IDs from Firestore `(default)` `users/{uid}/deleted_moments`.
   */
  public async getDeletedMomentIds(): Promise<Set<string>> {
    const uid = await this.requireUid();
    const deleted = new Set<string>();
    let pageToken: string | undefined;

    try {
      do {
        const page = await this.firestore.listDocuments(
          FIRESTORE_DATABASE_DEFAULT,
          `users/${uid}/deleted_moments`,
          {
            pageSize: 200,
            ...(pageToken !== undefined ? { pageToken } : {}),
          },
        );
        for (const doc of page.documents) {
          const mUid = typeof doc.fields.moment_uid === "string" ? doc.fields.moment_uid : doc.id;
          if (mUid) {
            deleted.add(mUid);
          }
        }
        pageToken = page.nextPageToken;
      } while (pageToken);
    } catch {
      // Non-fatal: if deleted_moments cannot be read, continue without filtering.
    }

    return deleted;
  }

  /**
   * Fetches friend moments using `POST /getLatestMomentV2` with `sync_token` pagination.
   */
  public async getFeedViaApi(options: FeedFetchOptions = {}): Promise<FeedPageResult> {
    const limit = options.limit ?? DEFAULT_LIMIT;
    const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
    const targetFriendUid = await this.resolveTargetFriendUid(options);

    let excludedUsers: string[] = [];
    if (targetFriendUid) {
      const friendUids = await this.friends.listFriendUids();
      excludedUsers = friendUids.filter((id) => id !== targetFriendUid);
    }

    const items: MomentItem[] = [];
    const seen = new Set<string>();
    let currentSync = options.syncToken ?? null;
    let pagesFetched = 0;
    let exhausted = false;

    while (pagesFetched < maxPages && items.length < limit) {
      const payload: Record<string, unknown> = {
        should_count_missed_moments: true,
        include_group_moments: true,
        excluded_users: excludedUsers,
      };
      if (currentSync) {
        payload.sync_token = currentSync;
      }

      const res = await this.callable.call<unknown>("getLatestMomentV2", payload);
      pagesFetched += 1;

      if (res.status === 304) {
        exhausted = true;
        break;
      }

      const rawList = Array.isArray(res.data) ? res.data : [];
      if (rawList.length === 0) {
        exhausted = true;
        break;
      }

      let addedThisPage = 0;
      for (const entry of rawList) {
        if (typeof entry !== "object" || entry === null) continue;
        const normalized = normalizeMoment(entry as Record<string, unknown>, "api");
        if (!normalized.momentUid || seen.has(normalized.momentUid)) {
          continue;
        }
        seen.add(normalized.momentUid);
        currentSync = normalized.momentUid;
        addedThisPage += 1;

        if (!targetFriendUid || normalized.userUid === targetFriendUid) {
          items.push(normalized);
          if (items.length >= limit) {
            break;
          }
        }
      }

      if (addedThisPage === 0) {
        exhausted = true;
        break;
      }
    }

    sortMomentsDesc(items);

    return {
      items: items.slice(0, limit),
      nextSyncToken: currentSync,
      pagesFetched,
      exhausted,
      source: "api",
    };
  }

  /**
   * Fetches historical moments directly from Firestore named database `locket`
   * (`history/{uid}/entries`, ordered by `date DESC`), excluding deleted moments.
   */
  public async getFeedViaFirestore(options: FeedFetchOptions = {}): Promise<FeedPageResult> {
    const uid = await this.requireUid();
    const limit = options.limit ?? DEFAULT_LIMIT;
    const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
    const targetFriendUid = await this.resolveTargetFriendUid(options);
    const pageSize =
      options.pageSize ??
      (targetFriendUid
        ? Math.max(DEFAULT_FIRESTORE_PAGE_SIZE, limit * 2)
        : Math.min(DEFAULT_FIRESTORE_PAGE_SIZE, Math.max(limit + 5, 35)));

    const deletedIdsPromise = options.deletedMomentIds
      ? Promise.resolve(options.deletedMomentIds)
      : this.getDeletedMomentIds();

    let useServerFilter = Boolean(targetFriendUid);
    const items: MomentItem[] = [];
    const seen = new Set<string>();
    let cursorIso: string | null = options.syncToken ?? null;
    let pagesFetched = 0;
    let exhausted = false;
    let deletedIds: Set<string> | null = options.deletedMomentIds ?? null;

    while (pagesFetched < maxPages && items.length < limit) {
      const query = buildHistoryQuery({
        pageSize,
        cursorIso,
        ...(useServerFilter && targetFriendUid ? { friendUid: targetFriendUid } : {}),
      });

      let docs: DecodedFirestoreDocument[];
      try {
        if (pagesFetched === 0 && deletedIds === null) {
          const [resolvedDeleted, fetchedDocs] = await Promise.all([
            deletedIdsPromise,
            this.firestore.runQuery(FIRESTORE_DATABASE_LOCKET, `history/${uid}`, query),
          ]);
          deletedIds = resolvedDeleted;
          docs = fetchedDocs;
        } else {
          docs = await this.firestore.runQuery(FIRESTORE_DATABASE_LOCKET, `history/${uid}`, query);
        }
      } catch (err) {
        if (useServerFilter && err instanceof FirestoreError && err.statusCode === 400) {
          // Composite index on (user, date) may not exist; transparently scan ordered history.
          useServerFilter = false;
          continue;
        }
        throw err;
      }

      if (deletedIds === null) {
        deletedIds = await deletedIdsPromise;
      }

      pagesFetched += 1;
      if (docs.length === 0) {
        exhausted = true;
        break;
      }

      let lastDocDateIso: string | null = null;
      let addedThisPage = 0;
      let stoppedEarlyAtLimit = false;
      for (let i = 0; i < docs.length; i += 1) {
        const doc = docs[i];
        if (!doc) continue;
        const moment = normalizeMoment(doc.fields, "firestore", doc.id);
        if (moment.createdAtIso) {
          lastDocDateIso = moment.createdAtIso;
        }
        if (!moment.momentUid || seen.has(moment.momentUid) || deletedIds.has(moment.momentUid)) {
          continue;
        }
        seen.add(moment.momentUid);
        addedThisPage += 1;

        if (!targetFriendUid || moment.userUid === targetFriendUid) {
          items.push(moment);
          if (items.length >= limit) {
            if (i < docs.length - 1) {
              stoppedEarlyAtLimit = true;
            }
            break;
          }
        }
      }

      const hitEndOfStream = !stoppedEarlyAtLimit && docs.length < pageSize;
      const cursorStalled = !lastDocDateIso || lastDocDateIso === cursorIso;
      cursorIso = lastDocDateIso;

      if (hitEndOfStream) {
        exhausted = true;
        break;
      }
      if (cursorStalled || addedThisPage === 0) {
        break;
      }
    }

    sortMomentsDesc(items);

    return {
      items: items.slice(0, limit),
      nextSyncToken: cursorIso,
      pagesFetched,
      exhausted,
      source: "firestore",
    };
  }

  /**
   * Unified historical feed fetcher.
   * In `auto` mode, queries Firestore `locket/history` first and falls back to `getLatestMomentV2`
   * if Firestore errors or returns empty.
   */
  public async getFeed(options: FeedFetchOptions = {}): Promise<FeedPageResult> {
    const mode = options.source ?? "auto";
    const resolvedFriendUid = await this.resolveTargetFriendUid(options);
    const resolvedOptions: FeedFetchOptions = {
      ...options,
      ...(resolvedFriendUid !== undefined ? { friendUid: resolvedFriendUid } : {}),
    };

    let result: FeedPageResult;

    if (mode === "firestore") {
      result = await this.getFeedViaFirestore(resolvedOptions);
    } else if (mode === "api") {
      result = await this.getFeedViaApi(resolvedOptions);
    } else {
      try {
        const fsResult = await this.getFeedViaFirestore(resolvedOptions);
        if (fsResult.items.length > 0) {
          result = fsResult;
        } else {
          const apiResult = await this.getFeedViaApi(resolvedOptions);
          result =
            apiResult.items.length > 0
              ? {
                  ...apiResult,
                  fallbackReason:
                    "Firestore history returned 0 items; fell back to getLatestMomentV2",
                }
              : fsResult;
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const apiResult = await this.getFeedViaApi(resolvedOptions);
        result = {
          ...apiResult,
          fallbackReason: `Firestore history failed (${reason}); fell back to getLatestMomentV2`,
        };
      }
    }

    if (options.hydrateAuthors !== false && result.items.length > 0) {
      await this.hydrateAuthors(result.items);
    }

    return result;
  }

  /**
   * Publishes a new photo or video moment via `POST /postMomentV2`.
   */
  public async postMoment(options: PostMomentOptions): Promise<MomentItem> {
    if (!options.thumbnailUrl) {
      throw new ValidationError("thumbnailUrl is required to post a moment.");
    }
    const uid = await this.requireUid();
    const isPrivate = Boolean(options.isPrivate);
    const recipients = options.recipients ?? [];
    const overlays = options.overlays ?? [];

    const payload: Record<string, unknown> = {
      thumbnail_url: options.thumbnailUrl,
      overlays,
      sent_to_self_only: isPrivate,
      sent_to_all: !isPrivate && recipients.length === 0 && !options.groupId,
      recipients,
      ...(options.updateStreak !== false
        ? { update_streak_for_yyyymmdd: formatLocalYyyymmdd(new Date()) }
        : {}),
      md5: `${crypto.randomUUID().replaceAll("-", "")}_${Math.floor(Date.now() / 1000)}`,
    };

    if (options.videoUrl) {
      payload.video_url = options.videoUrl;
    }
    if (options.caption && overlays.length === 0) {
      payload.caption = options.caption;
    }
    if (options.groupId) {
      payload.group = options.groupId;
    }

    const res = await this.callable.call<Record<string, unknown>>("postMomentV2", payload);
    const raw = res.data ?? res.raw;
    const normalized = normalizeMoment(raw, "api");
    if (!normalized.userUid) {
      normalized.userUid = uid;
    }
    if (!normalized.thumbnailUrl) {
      normalized.thumbnailUrl = options.thumbnailUrl;
      normalized.imageUrl = options.thumbnailUrl;
    }
    if (!normalized.videoUrl && options.videoUrl) {
      normalized.videoUrl = options.videoUrl;
    }
    if (!normalized.createdAt) {
      normalized.createdAt = new Date();
      normalized.createdAtIso = normalized.createdAt.toISOString();
    }
    return normalized;
  }

  public async reactToMoment(
    momentUid: string,
    reaction: string,
    fromMemory = false,
  ): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("reactToMoment", {
      moment_uid: momentUid,
      reaction,
      from_memory: fromMemory,
      intensity: wrapInt64(0),
    });
    return res.data ?? res.raw;
  }

  public async markAsViewed(momentUid: string): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("markMomentAsViewed", {
      moment_uid: momentUid,
    });
    return res.data ?? res.raw;
  }

  public async getMomentViews(momentUid: string): Promise<MomentViewsResult> {
    const safeMomentUid = assertSafeFirestoreId(momentUid, "momentUid");
    const [viewsRes, reactionDocs] = await Promise.all([
      this.callable.call<Record<string, unknown>>("getMomentViews", {
        moment_uid: safeMomentUid,
      }),
      this.firestore
        .listDocuments(FIRESTORE_DATABASE_DEFAULT, `moments/${safeMomentUid}/reactions`, {
          pageSize: 200,
        })
        .catch(() => ({ documents: [], nextPageToken: undefined })),
    ]);

    const rawData = viewsRes.data ?? viewsRes.raw;
    const rawViewers = Array.isArray(rawData.moment_views) ? rawData.moment_views : [];
    const viewers: MomentViewer[] = rawViewers
      .map((entry): MomentViewer | null => {
        if (typeof entry !== "object" || entry === null) return null;
        const rec = entry as Record<string, unknown>;
        const userUid = typeof rec.user === "string" ? rec.user : "";
        if (!userUid) return null;
        const viewedAt = parseLocketTimestamp(rec.viewed_at);
        return {
          userUid,
          viewedAt,
          viewedAtIso: viewedAt ? viewedAt.toISOString() : null,
        };
      })
      .filter((v): v is MomentViewer => v !== null);

    const reactions: MomentReactionDetail[] = reactionDocs.documents
      .map((doc): MomentReactionDetail | null => {
        const userUid = typeof doc.fields.user === "string" ? doc.fields.user : "";
        const emoji = typeof doc.fields.string === "string" ? doc.fields.string : "";
        if (!userUid && !emoji) return null;
        const createdAt = parseLocketTimestamp(doc.fields.created_at);
        return {
          userUid,
          emoji,
          createdAt,
          createdAtIso: createdAt ? createdAt.toISOString() : null,
        };
      })
      .filter((r): r is MomentReactionDetail => r !== null);

    const count = typeof rawData.count === "number" ? rawData.count : Math.max(viewers.length, 0);

    return { count, viewers, reactions };
  }

  public async deleteMoment(momentUid: string, ownerUid?: string): Promise<void> {
    const uid = ownerUid ?? (await this.requireUid());
    await this.callable.call("deleteMomentV2", {
      moment_uid: momentUid,
      canonical_uid: momentUid,
      owner_uid: uid,
      delete_globally: true,
    });
  }

  /**
   * Fetches weekly Rollcall posts (`POST /getRollcallPosts`) with future-week clamping,
   * single-flight deduplication, TTL cache, transient 5xx/429 retry backoff, and author hydration.
   */
  public async getRollcallPosts(options: GetRollcallOptions = {}): Promise<RollcallFeedResult> {
    const currentIso = getIsoWeekInfo();
    const rawYear =
      typeof options.year === "number" && Number.isFinite(options.year)
        ? Math.trunc(options.year)
        : currentIso.isoYear;
    const rawWeek =
      typeof options.weekOfYear === "number" && Number.isFinite(options.weekOfYear)
        ? Math.trunc(options.weekOfYear)
        : currentIso.isoWeek;

    const maxWeeksInRawYear = getIsoWeeksInYear(rawYear);
    const boundedWeek = Math.min(Math.max(1, rawWeek), maxWeeksInRawYear);
    const clampedTarget =
      compareIsoWeeks({ isoYear: rawYear, isoWeek: boundedWeek }, currentIso) > 0
        ? currentIso
        : { isoYear: rawYear, isoWeek: boundedWeek };

    const weekOfYear = clampedTarget.isoWeek;
    const year = clampedTarget.isoYear;
    const source = options.source ?? "banner";
    const cacheKey = `${year}w${weekOfYear}:${source}`;
    const now = Date.now();
    const cached = this.rollcallCache.get(cacheKey);

    if (!options.forceRefresh && cached && cached.expiresAtMs > now) {
      return cached.result;
    }

    const inFlight = this.rollcallInFlight.get(cacheKey);
    if (inFlight && !options.forceRefresh) {
      return inFlight;
    }

    const promise = this.fetchRollcallPostsWithRetry({
      weekOfYear,
      year,
      source,
      hydrateAuthors: options.hydrateAuthors !== false,
      retryDelaysMs: options.retryDelaysMs ?? DEFAULT_ROLLCALL_RETRY_DELAYS_MS,
      staleFallback: cached?.result,
      cacheKey,
    }).finally(() => {
      if (this.rollcallInFlight.get(cacheKey) === promise) {
        this.rollcallInFlight.delete(cacheKey);
      }
    });

    this.rollcallInFlight.set(cacheKey, promise);
    return promise;
  }

  private async fetchRollcallPostsWithRetry(params: {
    weekOfYear: number;
    year: number;
    source: "banner" | "feed";
    hydrateAuthors: boolean;
    retryDelaysMs: number[];
    staleFallback: RollcallFeedResult | undefined;
    cacheKey: string;
  }): Promise<RollcallFeedResult> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= params.retryDelaysMs.length; attempt += 1) {
      try {
        const res = await this.callable.call<unknown>("getRollcallPosts", {
          week_of_year: wrapInt64(params.weekOfYear),
          year: wrapInt64(params.year),
          source: params.source,
        });

        const payload =
          typeof res.data === "object" && res.data !== null && !Array.isArray(res.data)
            ? (res.data as Record<string, unknown>)
            : res.raw;

        const rawList = Array.isArray(res.data)
          ? res.data
          : Array.isArray(payload.posts)
            ? payload.posts
            : Array.isArray(payload.rollcall_posts)
              ? payload.rollcall_posts
              : [];

        const posts = rawList
          .map(normalizeRollcallPost)
          .filter((p): p is RollcallPost => p !== null);

        if (params.hydrateAuthors && posts.length > 0) {
          await this.hydrateRollcallAuthors(posts);
        }

        const result: RollcallFeedResult = {
          weekOfYear: params.weekOfYear,
          year: params.year,
          posts,
          raw: payload,
        };
        this.rollcallCache.set(params.cacheKey, {
          result,
          expiresAtMs: Date.now() + ROLLCALL_CACHE_TTL_MS,
        });
        return result;
      } catch (err) {
        lastError = err;
        const isTransientGateway =
          err instanceof ApiError &&
          err.statusCode !== undefined &&
          (err.statusCode >= 500 || err.statusCode === 429);
        const delayMs = params.retryDelaysMs[attempt];
        if (isTransientGateway && delayMs !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        break;
      }
    }

    if (params.staleFallback) {
      return params.staleFallback;
    }

    if (lastError instanceof ApiError && lastError.statusCode && lastError.statusCode >= 500) {
      throw new ApiError(
        `Máy chủ Rollcall của Locket đang tạm gián đoạn (HTTP ${lastError.statusCode}). Vui lòng thử lại sau ít giây.`,
        lastError.statusCode,
        lastError.details,
      );
    }

    throw lastError instanceof Error
      ? lastError
      : new ApiError("Không thể tải Rollcall từ máy chủ Locket.");
  }

  public async getRollcallPost(postUid: string, postUserUid: string): Promise<RollcallPost | null> {
    const res = await this.callable.call<Record<string, unknown>>("getRollcallPost", {
      post_uid: postUid,
      post_user_uid: postUserUid,
    });
    const payload = res.data ?? res.raw;
    const rawPost =
      typeof payload === "object" && payload !== null && "post" in payload
        ? (payload as { post: unknown }).post
        : payload;
    const post = normalizeRollcallPost(rawPost);
    if (post) {
      await this.hydrateRollcallAuthors([post]);
    }
    return post;
  }

  public async postRollcallComment(options: {
    postUid: string;
    postUserUid: string;
    postItemUid: string;
    body: string;
    replyUserUid?: string;
  }): Promise<Record<string, unknown>> {
    if (!options.body.trim()) {
      throw new ValidationError("Comment body must not be empty.");
    }
    const payload: Record<string, unknown> = {
      post_uid: options.postUid,
      post_user_uid: options.postUserUid,
      post_item_uid: options.postItemUid,
      body: options.body.trim(),
    };
    if (options.replyUserUid) {
      payload.reply_user_uid = options.replyUserUid;
    }
    const res = await this.callable.call<Record<string, unknown>>("postRollcallComment", payload);
    this.rollcallCache.clear();
    return res.data ?? res.raw;
  }

  public async postRollcallReaction(options: {
    postUid: string;
    postUserUid: string;
    postItemUid: string;
    reaction: string;
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
  }): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("postRollcallReaction", {
      post_uid: options.postUid,
      post_user_uid: options.postUserUid,
      post_item_uid: options.postItemUid,
      reaction: options.reaction,
      x: options.x ?? 0.5,
      y: options.y ?? 0.5,
      scale: options.scale ?? 1,
      rotation: options.rotation ?? 0,
    });
    this.rollcallCache.clear();
    return res.data ?? res.raw;
  }

  public async likeRollcallComment(options: {
    postUid: string;
    postUserUid: string;
    commentId: string;
    like: boolean;
  }): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("likeRollcallComment", {
      post_uid: options.postUid,
      post_user_uid: options.postUserUid,
      post_comment_id: options.commentId,
      like: options.like,
    });
    this.rollcallCache.clear();
    return res.data ?? res.raw;
  }

  public async deleteRollcall(postUid: string): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("deleteRollcall", {
      post_uid: postUid,
    });
    this.rollcallCache.clear();
    return res.data ?? res.raw;
  }

  private async hydrateRollcallAuthors(posts: RollcallPost[]): Promise<void> {
    const uids = new Set<string>();
    for (const post of posts) {
      if (post.userUid) uids.add(post.userUid);
      for (const comment of post.comments) {
        if (comment.userUid) uids.add(comment.userUid);
      }
    }
    if (uids.size === 0) return;

    const profiles = await this.user.getProfilesBatch(Array.from(uids));
    for (const post of posts) {
      const author = profiles.get(post.userUid);
      if (author) post.author = author;
      for (const comment of post.comments) {
        const cAuthor = profiles.get(comment.userUid);
        if (cAuthor) comment.author = cAuthor;
      }
    }
  }

  private async hydrateAuthors(items: MomentItem[]): Promise<void> {
    const authorUids = items.map((item) => item.userUid).filter(Boolean);
    if (authorUids.length === 0) return;

    const profiles = await this.user.getProfilesBatch(authorUids);
    for (const item of items) {
      const profile = profiles.get(item.userUid);
      if (profile) {
        item.author = profile;
      }
    }
  }

  private async resolveTargetFriendUid(options: FeedFetchOptions): Promise<string | undefined> {
    if (options.friendUid) {
      return options.friendUid.trim();
    }
    if (options.friendUsername) {
      const profile = await this.user.getByUsername(options.friendUsername);
      return profile.uid;
    }
    return undefined;
  }

  private async requireUid(): Promise<string> {
    const session = await this.session.getSession();
    if (!session?.uid) {
      throw new AuthError("Not authenticated. Please login first.");
    }
    return session.uid;
  }
}

function buildHistoryQuery(params: {
  pageSize: number;
  cursorIso: string | null;
  friendUid?: string;
}): Record<string, unknown> {
  const query: Record<string, unknown> = {
    from: [{ collectionId: "entries" }],
    orderBy: [{ field: { fieldPath: "date" }, direction: "DESCENDING" }],
    limit: params.pageSize,
  };

  if (params.friendUid) {
    query.where = {
      fieldFilter: {
        field: { fieldPath: "user" },
        op: "EQUAL",
        value: { stringValue: params.friendUid },
      },
    };
  }

  if (params.cursorIso) {
    query.startAt = {
      values: [{ timestampValue: params.cursorIso }],
      before: false,
    };
  }

  return query;
}

function sortMomentsDesc(items: MomentItem[]): void {
  items.sort((a, b) => {
    const ta = a.createdAt ? a.createdAt.getTime() : 0;
    const tb = b.createdAt ? b.createdAt.getTime() : 0;
    return tb - ta;
  });
}

function formatLocalYyyymmdd(date: Date): number {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return Number(`${y}${m}${d}`);
}
