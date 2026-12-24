import { parseLocketTimestamp } from "../protocol/protobuf.ts";
import type { UserProfile } from "./user.ts";

export interface RollcallReaction {
  uid: string;
  userUid: string;
  reaction: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  postItemUid: string;
  createdAt: Date | null;
}

export interface RollcallComment {
  uid: string;
  userUid: string;
  author?: UserProfile;
  body: string;
  postItemUid: string;
  replyUserUid: string | null;
  likes: string[];
  createdAt: Date | null;
}

export interface RollcallPhotoItem {
  uid: string;
  mainUrl: string | null;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  locationName: string | null;
  creationDate: Date | null;
  reactions: RollcallReaction[];
}

export interface RollcallPost {
  uid: string;
  userUid: string;
  author?: UserProfile;
  weekOfYear: number | null;
  year: number | null;
  createdAt: Date | null;
  items: RollcallPhotoItem[];
  comments: RollcallComment[];
  taggedUsers: string[];
  raw: Record<string, unknown>;
}

export interface RollcallFeedResult {
  weekOfYear: number;
  year: number;
  posts: RollcallPost[];
  raw: Record<string, unknown>;
  unavailableReason?: string;
}

export interface GetRollcallOptions {
  weekOfYear?: number;
  year?: number;
  source?: "banner" | "feed";
  hydrateAuthors?: boolean;
  forceRefresh?: boolean;
  retryDelaysMs?: number[];
}

export interface IsoWeekInfo {
  isoYear: number;
  isoWeek: number;
}

/**
 * Computes ISO-8601 week year and week number for the given date.
 */
export function getIsoWeekInfo(date = new Date()): IsoWeekInfo {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeek = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return { isoYear, isoWeek };
}

/**
 * Returns the exact number of ISO-8601 weeks (52 or 53) in the given ISO week-numbering year.
 */
export function getIsoWeeksInYear(isoYear: number): number {
  const dec28 = new Date(isoYear, 11, 28);
  return getIsoWeekInfo(dec28).isoWeek;
}

/**
 * Computes the local Monday (`start`) and Sunday (`end`) Dates for a given ISO week/year.
 */
export function getIsoWeekDateRange(isoYear: number, isoWeek: number): { start: Date; end: Date } {
  const maxWeek = getIsoWeeksInYear(isoYear);
  const clampedWeek = Math.min(Math.max(1, Math.trunc(isoWeek)), maxWeek);
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1MondayUtcMs = jan4.getTime() - (jan4Day - 1) * 86_400_000;
  const targetMondayUtc = new Date(week1MondayUtcMs + (clampedWeek - 1) * 7 * 86_400_000);
  const start = new Date(
    targetMondayUtc.getUTCFullYear(),
    targetMondayUtc.getUTCMonth(),
    targetMondayUtc.getUTCDate(),
  );
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return { start, end };
}

/**
 * Shifts an ISO week by `deltaWeeks` while crossing 52/53-week year boundaries accurately.
 */
export function shiftIsoWeek(isoYear: number, isoWeek: number, deltaWeeks: number): IsoWeekInfo {
  const { start } = getIsoWeekDateRange(isoYear, isoWeek);
  const shifted = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + Math.trunc(deltaWeeks) * 7,
  );
  return getIsoWeekInfo(shifted);
}

/**
 * Compares two ISO weeks chronologically (`< 0`, `0`, or `> 0`).
 */
export function compareIsoWeeks(a: IsoWeekInfo, b: IsoWeekInfo): number {
  if (a.isoYear !== b.isoYear) return a.isoYear - b.isoYear;
  return a.isoWeek - b.isoWeek;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  const rec = asRecord(value);
  if (rec && "value" in rec) {
    const n = Number(rec.value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeRollcallReaction(raw: unknown): RollcallReaction | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const reaction = asString(rec.reaction);
  if (!reaction) return null;
  return {
    uid: asString(rec.uid),
    userUid: asString(rec.user),
    reaction,
    x: asNumberOrNull(rec.x) ?? 0.5,
    y: asNumberOrNull(rec.y) ?? 0.5,
    scale: asNumberOrNull(rec.scale) ?? 1,
    rotation: asNumberOrNull(rec.rotation) ?? 0,
    postItemUid: asString(rec.post_item_uid),
    createdAt: parseLocketTimestamp(rec.created_at),
  };
}

function normalizeRollcallItem(raw: unknown): RollcallPhotoItem | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const mainUrl = asString(rec.main_url) || null;
  const thumbnailUrl = asString(rec.thumbnail_url) || mainUrl;
  const metadata = asRecord(rec.metadata);
  const location = asRecord(rec.location);
  const rawReactions = Array.isArray(rec.reactions) ? rec.reactions : [];
  const reactions = rawReactions
    .map(normalizeRollcallReaction)
    .filter((r): r is RollcallReaction => r !== null);

  return {
    uid: asString(rec.uid),
    mainUrl,
    thumbnailUrl,
    width: metadata ? asNumberOrNull(metadata.width) : null,
    height: metadata ? asNumberOrNull(metadata.height) : null,
    locationName: location ? asString(location.name) || null : null,
    creationDate: parseLocketTimestamp(rec.creation_date),
    reactions,
  };
}

function normalizeRollcallComment(raw: unknown): RollcallComment | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const body = asString(rec.body);
  if (!body) return null;
  const rawLikes = Array.isArray(rec.likes) ? rec.likes : [];
  const likes = rawLikes.filter((l): l is string => typeof l === "string");

  return {
    uid: asString(rec.uid),
    userUid: asString(rec.user),
    body,
    postItemUid: asString(rec.post_item_uid),
    replyUserUid: typeof rec.reply_user_uid === "string" ? rec.reply_user_uid : null,
    likes,
    createdAt: parseLocketTimestamp(rec.created_at),
  };
}

/**
 * Normalizes a raw `RollcallTaggedPost` object from Locket Callable API.
 */
export function normalizeRollcallPost(raw: unknown): RollcallPost | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const uid = asString(rec.uid);
  const userUid = asString(rec.user);
  if (!uid && !userUid) return null;

  const rawItems = Array.isArray(rec.items) ? rec.items : [];
  const rawComments = Array.isArray(rec.comments) ? rec.comments : [];
  const rawTagged = Array.isArray(rec.tagged_users) ? rec.tagged_users : [];

  return {
    uid,
    userUid,
    weekOfYear: asNumberOrNull(rec.week_of_year),
    year: asNumberOrNull(rec.year),
    createdAt: parseLocketTimestamp(rec.created_at),
    items: rawItems.map(normalizeRollcallItem).filter((i): i is RollcallPhotoItem => i !== null),
    comments: rawComments
      .map(normalizeRollcallComment)
      .filter((c): c is RollcallComment => c !== null),
    taggedUsers: rawTagged.filter((u): u is string => typeof u === "string"),
    raw: rec,
  };
}
