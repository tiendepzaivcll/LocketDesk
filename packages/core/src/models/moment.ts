import { parseLocketTimestamp } from "../protocol/protobuf.ts";
import type { UserProfile } from "./user.ts";

export interface MomentOverlay {
  overlayType: string | null;
  overlayId: string | null;
  altText: string | null;
  text: string | null;
  raw: Record<string, unknown>;
}

export type MomentSource = "firestore" | "api";

export interface MomentItem {
  momentUid: string;
  userUid: string;
  author?: UserProfile;
  thumbnailUrl: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  caption: string;
  overlays: MomentOverlay[];
  createdAt: Date | null;
  createdAtIso: string | null;
  md5: string | null;
  groupId: string | null;
  sentToAll: boolean;
  sentToSelfOnly: boolean;
  source: MomentSource;
  raw: Record<string, unknown>;
}

export interface FeedPageResult {
  items: MomentItem[];
  nextSyncToken: string | null;
  pagesFetched: number;
  exhausted: boolean;
  source: MomentSource;
  fallbackReason?: string;
}

export interface FeedFetchOptions {
  source?: "auto" | MomentSource;
  friendUid?: string;
  friendUsername?: string;
  limit?: number;
  maxPages?: number;
  pageSize?: number;
  syncToken?: string;
  hydrateAuthors?: boolean;
  deletedMomentIds?: Set<string>;
}

const SF_SYMBOL_PREFIX_RE = /^[a-z0-9_]+(?:\.[a-z0-9_]+)+\s+/i;
const RAW_HEX_COLOR_TEXT_RE =
  /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})(?:[\s,;]+#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8}))*$/i;
const LEADING_REVIEW_TOKEN_RE =
  /^(?:[★☆⭐]+\s*(?:[0-5](?:\.\d+)?(?:\s*\/\s*5)?)?|[0-5](?:\.\d+)?\s*(?:\/\s*5)?\s*[★☆⭐]+)(?:\s+|$)/u;
const EXTRACT_REVIEW_RATING_RE =
  /^(?:[★☆⭐]+\s*([0-5](?:\.\d+)?)|([0-5](?:\.\d+)?)\s*[★☆⭐]+|(★+))/u;

/**
 * Returns `true` when a string consists solely of raw CSS hex color code(s) such as `"#6F7968"`
 * leaked from Locket color/frame overlay metadata rather than a user-written caption.
 */
export function isRawHexColorText(text: string | null | undefined): boolean {
  if (!text) return false;
  return RAW_HEX_COLOR_TEXT_RE.test(text.trim());
}

/**
 * Removes raw Apple SF Symbol identifiers prepended to iOS `alt_text` captions
 * (for example `"clock.fill 8:31 CH"` -> `"8:31 CH"`).
 */
export function stripLeadingSfSymbol(text: string): string {
  return text.replace(SF_SYMBOL_PREFIX_RE, "").trim();
}

/**
 * Cleans an overlay/moment caption string by stripping SF Symbol prefixes and suppressing
 * bare hex color codes like `"#6F7968"`.
 */
export function sanitizeCaptionText(text: string | null | undefined): string {
  if (!text) return "";
  const cleaned = stripLeadingSfSymbol(text.trim());
  if (!cleaned || isRawHexColorText(cleaned)) {
    return "";
  }
  return cleaned;
}

/**
 * Strips leading Locket review rating prefixes such as `"★5"`, `"★ 4.5"`, or `"★★★★★"`
 * so custom star rendering never duplicates stars or numbers.
 */
export function stripLeadingReviewRating(text: string | null | undefined): string {
  if (!text) return "";
  let cur = sanitizeCaptionText(text);
  // Repeatedly strip in case both stars and numeric rating appear consecutively
  for (let i = 0; i < 3; i += 1) {
    const next = cur.replace(LEADING_REVIEW_TOKEN_RE, "").trim();
    if (next === cur) break;
    cur = next;
  }
  return cur;
}

export interface ParsedReviewOverlay {
  rating: number;
  comment: string;
}

/**
 * Parses a Locket `caption:review` overlay into a normalized integer star rating (1..5)
 * and a deduplicated comment string with leading `"★5"` tokens removed.
 */
export function parseReviewOverlay(
  overlay: MomentOverlay | undefined,
  fallbackCaption?: string,
): ParsedReviewOverlay | null {
  if (!overlay) return null;
  const rawData =
    typeof overlay.raw?.data === "object" && overlay.raw.data !== null
      ? (overlay.raw.data as Record<string, unknown>)
      : {};
  const isReview = overlay.overlayId === "caption:review" || rawData.type === "review";
  if (!isReview) return null;

  const payload =
    typeof rawData.payload === "object" && rawData.payload !== null
      ? (rawData.payload as Record<string, unknown>)
      : {};

  let ratingNum: number | null = null;
  if (typeof payload.rating === "number" && Number.isFinite(payload.rating) && payload.rating > 0) {
    ratingNum = payload.rating;
  } else if (typeof payload.rating === "string") {
    const parsed = Number.parseFloat(payload.rating);
    if (Number.isFinite(parsed) && parsed > 0) ratingNum = parsed;
  }

  const rawTextCandidates = [
    typeof payload.comment === "string" ? payload.comment : "",
    typeof rawData.text === "string" ? rawData.text : "",
    overlay.text ?? "",
    overlay.altText ?? "",
    fallbackCaption ?? "",
  ];

  if (ratingNum === null) {
    for (const cand of rawTextCandidates) {
      const m = cand.trim().match(EXTRACT_REVIEW_RATING_RE);
      if (m) {
        const numeric = m[1] ?? m[2];
        if (numeric) {
          const parsed = Number.parseFloat(numeric);
          if (Number.isFinite(parsed) && parsed > 0) {
            ratingNum = parsed;
            break;
          }
        } else if (m[3]) {
          ratingNum = m[3].length;
          break;
        }
      }
    }
  }

  if (ratingNum === null || ratingNum <= 0) return null;
  const rating = Math.min(5, Math.max(1, Math.round(ratingNum)));

  let comment = "";
  for (const cand of rawTextCandidates) {
    const cleaned = stripLeadingReviewRating(cand);
    if (cleaned.length > 0) {
      comment = cleaned;
      break;
    }
  }

  return { rating, comment };
}

export function extractOverlayCaption(overlays: MomentOverlay[]): string {
  for (const ov of overlays) {
    const review = parseReviewOverlay(ov);
    if (review) {
      const stars = `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}`;
      return review.comment ? `${stars} ${review.comment}` : stars;
    }
    const textClean = sanitizeCaptionText(ov.text);
    if (textClean.length > 0) return textClean;
    const altClean = sanitizeCaptionText(ov.altText);
    if (altClean.length > 0) return altClean;
  }
  return "";
}

export function normalizeOverlay(rawInput: unknown): MomentOverlay {
  const rec =
    typeof rawInput === "object" && rawInput !== null ? (rawInput as Record<string, unknown>) : {};
  const data =
    typeof rec.data === "object" && rec.data !== null ? (rec.data as Record<string, unknown>) : {};

  return {
    overlayType: typeof rec.overlay_type === "string" ? rec.overlay_type : null,
    overlayId: typeof rec.overlay_id === "string" ? rec.overlay_id : null,
    altText: typeof rec.alt_text === "string" ? rec.alt_text : null,
    text: typeof data.text === "string" ? data.text : null,
    raw: rec,
  };
}

export function normalizeMoment(
  rawInput: Record<string, unknown>,
  source: MomentSource,
  fallbackId = "",
): MomentItem {
  const momentUid =
    readNonEmptyString(rawInput.canonical_uid) ??
    readNonEmptyString(rawInput.moment_uid) ??
    readNonEmptyString(rawInput.id) ??
    fallbackId;

  const userUid = readNonEmptyString(rawInput.user) ?? "";
  const thumbnailUrl = readNonEmptyString(rawInput.thumbnail_url);
  const imageUrl = readNonEmptyString(rawInput.image_url) ?? thumbnailUrl;
  const videoUrl = readNonEmptyString(rawInput.video_url);

  const overlaysRaw = Array.isArray(rawInput.overlays) ? rawInput.overlays : [];
  const overlays = overlaysRaw.map(normalizeOverlay);

  const rawCaption = sanitizeCaptionText(readNonEmptyString(rawInput.caption));
  const reviewOverlay = overlays.find((ov) => parseReviewOverlay(ov, rawCaption) !== null);
  const parsedReview = reviewOverlay ? parseReviewOverlay(reviewOverlay, rawCaption) : null;
  const caption = parsedReview
    ? (() => {
        const stars = `${"★".repeat(parsedReview.rating)}${"☆".repeat(5 - parsedReview.rating)}`;
        return parsedReview.comment ? `${stars} ${parsedReview.comment}` : stars;
      })()
    : rawCaption || extractOverlayCaption(overlays);

  const createdAt = parseLocketTimestamp(rawInput.date);
  const createdAtIso = createdAt ? createdAt.toISOString() : null;

  return {
    momentUid,
    userUid,
    thumbnailUrl,
    imageUrl,
    videoUrl,
    caption,
    overlays,
    createdAt,
    createdAtIso,
    md5: readNonEmptyString(rawInput.md5),
    groupId: readNonEmptyString(rawInput.group_id),
    sentToAll: Boolean(rawInput.sent_to_all),
    sentToSelfOnly: Boolean(rawInput.sent_to_self_only),
    source,
    raw: rawInput,
  };
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}
