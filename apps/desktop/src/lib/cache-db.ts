import type {
  ChatMessage,
  ConversationSummary,
  FriendRecord,
  MomentItem,
  RollcallPost,
  UserProfile,
} from "@keepframe/core";
import Dexie, { type Table } from "dexie";
import { toValidDate } from "./media-utils.ts";

/** Hard LRU cap per signed-in user so local IndexedDB never grows unbounded (< 1 MB). */
export const MAX_CACHED_MOMENTS_PER_USER = 300;
export const MAX_CACHED_MESSAGE_THREADS_PER_USER = 50;
export const MAX_CACHED_MESSAGES_PER_THREAD = 80;
export const MAX_CACHED_ROLLCALL_WEEKS_PER_USER = 12;

export interface CachedMomentRow {
  momentUid: string;
  ownerUid: string;
  userUid: string;
  createdAtMs: number;
  data: MomentItem;
}

export interface CachedFriendRow {
  uid: string;
  ownerUid: string;
  displayName: string;
  data: FriendRecord;
}

export interface CachedConversationRow {
  conversationId: string;
  ownerUid: string;
  updatedAtMs: number;
  data: ConversationSummary;
}

export interface CachedMessagesRow {
  conversationId: string;
  ownerUid: string;
  updatedAtMs: number;
  messages: ChatMessage[];
}

export interface CachedRollcallRow {
  weekKey: string;
  ownerUid: string;
  updatedAtMs: number;
  posts: RollcallPost[];
}

export interface CachedMetaRow {
  key: string;
  value: unknown;
}

export interface OfflineCacheStats {
  momentCount: number;
  friendCount: number;
  conversationCount: number;
  messageThreadCount: number;
  rollcallWeekCount: number;
  estimatedKb: number;
}

class LocketCacheDatabase extends Dexie {
  public moments!: Table<CachedMomentRow, [string, string]>;
  public friends!: Table<CachedFriendRow, [string, string]>;
  public conversations!: Table<CachedConversationRow, [string, string]>;
  public messages!: Table<CachedMessagesRow, [string, string]>;
  public rollcalls!: Table<CachedRollcallRow, [string, string]>;
  public meta!: Table<CachedMetaRow, string>;

  constructor() {
    super("keepframe_cache_v2");
    // Composite primary keys guarantee strict per-account isolation when switching accounts.
    this.version(1).stores({
      moments:
        "[ownerUid+momentUid], ownerUid, [ownerUid+userUid], createdAtMs, [ownerUid+createdAtMs]",
      friends: "[ownerUid+uid], ownerUid, displayName",
      conversations: "[ownerUid+conversationId], ownerUid, updatedAtMs",
      meta: "key",
    });
    this.version(2).stores({
      moments:
        "[ownerUid+momentUid], ownerUid, [ownerUid+userUid], createdAtMs, [ownerUid+createdAtMs]",
      friends: "[ownerUid+uid], ownerUid, displayName",
      conversations: "[ownerUid+conversationId], ownerUid, updatedAtMs",
      messages: "[ownerUid+conversationId], ownerUid, [ownerUid+updatedAtMs]",
      rollcalls: "[ownerUid+weekKey], ownerUid, [ownerUid+updatedAtMs]",
      meta: "key",
    });
  }
}

export const cacheDb = new LocketCacheDatabase();

// Clean up legacy v1 database and ask OS/WebView for durable local storage once.
if (typeof indexedDB !== "undefined") {
  void Dexie.delete("keepframe_cache_v1").catch(() => undefined);
}
if (typeof navigator !== "undefined" && navigator.storage?.persist) {
  void navigator.storage.persist().catch(() => undefined);
}

/**
 * Pure helper selecting the primary keys of stale moments exceeding `maxKeep`
 * (sorted newest-first by `createdAtMs`).
 */
export function selectStaleMomentUids(
  entries: readonly { momentUid: string; createdAtMs: number }[],
  maxKeep = MAX_CACHED_MOMENTS_PER_USER,
): string[] {
  if (entries.length <= maxKeep) return [];
  const sorted = [...entries].sort((a, b) => b.createdAtMs - a.createdAtMs);
  return sorted.slice(maxKeep).map((e) => e.momentUid);
}

export async function saveCachedMoments(ownerUid: string, items: MomentItem[]): Promise<void> {
  if (items.length === 0) return;
  const rows: CachedMomentRow[] = items.map((item) => {
    const valid = toValidDate(item.createdAt) ?? toValidDate(item.createdAtIso);
    return {
      momentUid: item.momentUid,
      ownerUid,
      userUid: item.userUid,
      createdAtMs: valid ? valid.getTime() : 0,
      data: item,
    };
  });
  await cacheDb.transaction("rw", cacheDb.moments, async () => {
    await cacheDb.moments.bulkPut(rows);

    // Auto-prune oldest rows beyond MAX_CACHED_MOMENTS_PER_USER using compound index
    const total = await cacheDb.moments
      .where("[ownerUid+createdAtMs]")
      .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
      .count();

    if (total > MAX_CACHED_MOMENTS_PER_USER) {
      const excess = total - MAX_CACHED_MOMENTS_PER_USER;
      const staleKeys = await cacheDb.moments
        .where("[ownerUid+createdAtMs]")
        .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
        .limit(excess)
        .primaryKeys();
      if (staleKeys.length > 0) {
        await cacheDb.moments.bulkDelete(staleKeys);
      }
    }
  });
}

export async function loadCachedMoments(ownerUid: string, limit = 120): Promise<MomentItem[]> {
  const rows = await cacheDb.moments
    .where("[ownerUid+createdAtMs]")
    .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
    .reverse()
    .limit(limit)
    .toArray();
  return rows.map((r) => hydrateMomentDates(r.data));
}

export async function deleteCachedMoment(ownerUid: string, momentUid: string): Promise<void> {
  await cacheDb.moments.delete([ownerUid, momentUid]);
}

/**
 * Purges all cached moments, friend records, and conversation summaries belonging to
 * a removed or blocked peer for the active account.
 */
export async function purgePeerOfflineCache(
  ownerUid: string,
  targetPeerUid: string,
): Promise<void> {
  await cacheDb.transaction(
    "rw",
    [cacheDb.moments, cacheDb.friends, cacheDb.conversations, cacheDb.messages],
    async () => {
      await cacheDb.moments.where("[ownerUid+userUid]").equals([ownerUid, targetPeerUid]).delete();
      await cacheDb.friends.delete([ownerUid, targetPeerUid]);

      const convRows = await cacheDb.conversations.where("ownerUid").equals(ownerUid).toArray();
      const matchingKeys = convRows
        .filter(
          (row) => row.data.peerUid === targetPeerUid || row.data.members.includes(targetPeerUid),
        )
        .map((row): [string, string] => [row.ownerUid, row.conversationId]);
      if (matchingKeys.length > 0) {
        await cacheDb.conversations.bulkDelete(matchingKeys);
        await cacheDb.messages.bulkDelete(matchingKeys);
      }
    },
  );
}

export async function saveCachedFriends(ownerUid: string, friends: FriendRecord[]): Promise<void> {
  const rows: CachedFriendRow[] = friends.map((f) => ({
    uid: f.uid,
    ownerUid,
    displayName: f.profile?.displayName ?? f.uid,
    data: f,
  }));
  await cacheDb.transaction("rw", cacheDb.friends, async () => {
    await cacheDb.friends.where("ownerUid").equals(ownerUid).delete();
    if (rows.length > 0) {
      await cacheDb.friends.bulkPut(rows);
    }
  });
}

export async function loadCachedFriends(ownerUid: string): Promise<FriendRecord[]> {
  const rows = await cacheDb.friends.where("ownerUid").equals(ownerUid).toArray();
  return rows.map((r) => r.data);
}

export async function saveCachedProfile(ownerUid: string, profile: UserProfile): Promise<void> {
  await cacheDb.meta.put({ key: `profile:${ownerUid}`, value: profile });
}

export async function loadCachedProfile(ownerUid: string): Promise<UserProfile | null> {
  const row = await cacheDb.meta.get(`profile:${ownerUid}`);
  return (row?.value as UserProfile | undefined) ?? null;
}

export async function saveCachedConversations(
  ownerUid: string,
  convs: ConversationSummary[],
): Promise<void> {
  const rows: CachedConversationRow[] = convs.map((c) => {
    const valid = toValidDate(c.latestMessage.createdAt);
    return {
      conversationId: c.conversationId,
      ownerUid,
      updatedAtMs: valid ? valid.getTime() : 0,
      data: c,
    };
  });
  await cacheDb.transaction("rw", cacheDb.conversations, async () => {
    await cacheDb.conversations.where("ownerUid").equals(ownerUid).delete();
    if (rows.length > 0) {
      await cacheDb.conversations.bulkPut(rows);
    }
  });
}

export async function loadCachedConversations(ownerUid: string): Promise<ConversationSummary[]> {
  const rows = await cacheDb.conversations.where("ownerUid").equals(ownerUid).toArray();
  rows.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return rows.map((r) => ({
    ...r.data,
    latestMessage: {
      ...r.data.latestMessage,
      createdAt: toValidDate(r.data.latestMessage.createdAt),
    },
  }));
}

export async function saveCachedMessages(
  ownerUid: string,
  conversationId: string,
  messages: ChatMessage[],
): Promise<void> {
  const trimmed = messages.slice(-MAX_CACHED_MESSAGES_PER_THREAD);
  const now = Date.now();
  await cacheDb.transaction("rw", cacheDb.messages, async () => {
    await cacheDb.messages.put({
      ownerUid,
      conversationId,
      updatedAtMs: now,
      messages: trimmed,
    });
    const total = await cacheDb.messages
      .where("[ownerUid+updatedAtMs]")
      .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
      .count();
    if (total > MAX_CACHED_MESSAGE_THREADS_PER_USER) {
      const excess = total - MAX_CACHED_MESSAGE_THREADS_PER_USER;
      const stale = await cacheDb.messages
        .where("[ownerUid+updatedAtMs]")
        .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
        .limit(excess)
        .primaryKeys();
      if (stale.length > 0) {
        await cacheDb.messages.bulkDelete(stale);
      }
    }
  });
}

export async function loadCachedMessages(
  ownerUid: string,
  conversationId: string,
): Promise<ChatMessage[]> {
  const row = await cacheDb.messages.get([ownerUid, conversationId]);
  if (!row) return [];
  return row.messages.map((m) => ({
    ...m,
    createdAt: toValidDate(m.createdAt),
    reactions: m.reactions.map((r) => ({
      ...r,
      createdAt: toValidDate(r.createdAt),
    })),
  }));
}

export async function saveCachedRollcall(
  ownerUid: string,
  isoYear: number,
  isoWeek: number,
  posts: RollcallPost[],
): Promise<void> {
  const weekKey = `${isoYear}-W${String(isoWeek).padStart(2, "0")}`;
  const now = Date.now();
  await cacheDb.transaction("rw", cacheDb.rollcalls, async () => {
    await cacheDb.rollcalls.put({
      ownerUid,
      weekKey,
      updatedAtMs: now,
      posts,
    });
    const total = await cacheDb.rollcalls
      .where("[ownerUid+updatedAtMs]")
      .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
      .count();
    if (total > MAX_CACHED_ROLLCALL_WEEKS_PER_USER) {
      const excess = total - MAX_CACHED_ROLLCALL_WEEKS_PER_USER;
      const stale = await cacheDb.rollcalls
        .where("[ownerUid+updatedAtMs]")
        .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
        .limit(excess)
        .primaryKeys();
      if (stale.length > 0) {
        await cacheDb.rollcalls.bulkDelete(stale);
      }
    }
  });
}

export async function loadCachedRollcall(
  ownerUid: string,
  isoYear: number,
  isoWeek: number,
): Promise<RollcallPost[] | null> {
  const weekKey = `${isoYear}-W${String(isoWeek).padStart(2, "0")}`;
  const row = await cacheDb.rollcalls.get([ownerUid, weekKey]);
  if (!row) return null;
  return row.posts.map((p) => ({
    ...p,
    createdAt: toValidDate(p.createdAt),
    comments: p.comments.map((c) => ({
      ...c,
      createdAt: toValidDate(c.createdAt),
    })),
  }));
}

export async function getOfflineCacheStats(ownerUid: string): Promise<OfflineCacheStats> {
  const [momentCount, friendCount, conversationCount, messageThreadCount, rollcallWeekCount] =
    await Promise.all([
      cacheDb.moments
        .where("[ownerUid+createdAtMs]")
        .between([ownerUid, Dexie.minKey], [ownerUid, Dexie.maxKey])
        .count(),
      cacheDb.friends.where("ownerUid").equals(ownerUid).count(),
      cacheDb.conversations.where("ownerUid").equals(ownerUid).count(),
      cacheDb.messages.where("ownerUid").equals(ownerUid).count(),
      cacheDb.rollcalls.where("ownerUid").equals(ownerUid).count(),
    ]);
  // ~1.4 KB per cached moment metadata, ~0.5 KB per friend, ~0.8 KB per conversation, ~6 KB per thread, ~8 KB per rollcall week
  const estimatedKb = Math.round(
    momentCount * 1.4 +
      friendCount * 0.5 +
      conversationCount * 0.8 +
      messageThreadCount * 6 +
      rollcallWeekCount * 8,
  );
  return {
    momentCount,
    friendCount,
    conversationCount,
    messageThreadCount,
    rollcallWeekCount,
    estimatedKb,
  };
}

export async function clearUserOfflineCache(ownerUid: string): Promise<void> {
  await cacheDb.transaction(
    "rw",
    [
      cacheDb.moments,
      cacheDb.friends,
      cacheDb.conversations,
      cacheDb.messages,
      cacheDb.rollcalls,
      cacheDb.meta,
    ],
    async () => {
      await cacheDb.moments.where("ownerUid").equals(ownerUid).delete();
      await cacheDb.friends.where("ownerUid").equals(ownerUid).delete();
      await cacheDb.conversations.where("ownerUid").equals(ownerUid).delete();
      await cacheDb.messages.where("ownerUid").equals(ownerUid).delete();
      await cacheDb.rollcalls.where("ownerUid").equals(ownerUid).delete();
      await cacheDb.meta.delete(`profile:${ownerUid}`);
    },
  );
}

export async function clearAllOfflineCache(): Promise<void> {
  await cacheDb.transaction(
    "rw",
    [
      cacheDb.moments,
      cacheDb.friends,
      cacheDb.conversations,
      cacheDb.messages,
      cacheDb.rollcalls,
      cacheDb.meta,
    ],
    async () => {
      await cacheDb.moments.clear();
      await cacheDb.friends.clear();
      await cacheDb.conversations.clear();
      await cacheDb.messages.clear();
      await cacheDb.rollcalls.clear();
      await cacheDb.meta.clear();
    },
  );
}

/**
 * Re-hydrates JSON-serialized `MomentItem` dates back into real `Date` instances.
 */
export function hydrateMomentDates(item: MomentItem): MomentItem {
  const createdAt = toValidDate(item.createdAt) ?? toValidDate(item.createdAtIso);
  return {
    ...item,
    createdAt,
    createdAtIso: item.createdAtIso ?? (createdAt ? createdAt.toISOString() : null),
  };
}
