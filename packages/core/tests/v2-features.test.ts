import { describe, expect, test } from "bun:test";
import { computeSquareCropRect } from "../../../apps/desktop/src/lib/media-utils.ts";
import {
  countUnreadConversations,
  filterWidgetMoments,
  getLatestMessageFingerprint,
  getNextSlideshowIndex,
  getTetCountdownLabel,
  getWidgetSizeTokens,
} from "../../../apps/desktop/src/lib/widget-helpers.ts";
import {
  type ConversationSummary,
  type MomentItem,
  buildMusicOverlay,
  buildReviewOverlay,
  buildTimeOverlay,
  extractOverlayCaption,
  isRawHexColorText,
  normalizeOverlay,
  parseReviewOverlay,
  sanitizeCaptionText,
} from "../src/index.ts";

function makeMoment(momentUid: string, userUid: string): MomentItem {
  return {
    momentUid,
    userUid,
    caption: "",
    thumbnailUrl: "https://firebasestorage.googleapis.com/v0/b/locket-img/o/t.webp",
    imageUrl: "https://firebasestorage.googleapis.com/v0/b/locket-img/o/t.webp",
    videoUrl: null,
    createdAt: new Date("2026-12-18T12:00:00Z"),
    createdAtIso: "2026-12-18T12:00:00.000Z",
    overlays: [],
    md5: null,
    groupId: null,
    sentToAll: true,
    sentToSelfOnly: false,
    source: "api",
    raw: {},
  };
}

function makeConv(
  conversationId: string,
  senderUid: string,
  isRead: boolean,
  unreadCount = isRead ? 0 : 1,
): ConversationSummary {
  return {
    conversationId,
    peerUid: senderUid === "me" ? "other" : senderUid,
    members: ["me", senderUid === "me" ? "other" : senderUid],
    unreadCount,
    isRead,
    otherLastReadAt: null,
    latestMessage: {
      text: "hello",
      senderUid,
      createdAt: new Date("2026-12-18T12:00:00Z"),
      createdAtIso: "2026-12-18T12:00:00.000Z",
    },
  };
}

describe("Keepframe v2.0.0 Widget 2.0 & Real-Time Unread helpers", () => {
  test("filterWidgetMoments isolates VIP pinned friend moments cleanly", () => {
    const items = [makeMoment("m1", "alice"), makeMoment("m2", "bob"), makeMoment("m3", "alice")];

    expect(filterWidgetMoments(items, null).map((m) => m.momentUid)).toEqual(["m1", "m2", "m3"]);
    expect(filterWidgetMoments(items, "alice").map((m) => m.momentUid)).toEqual(["m1", "m3"]);
    expect(filterWidgetMoments(items, "charlie")).toEqual([]);
  });

  test("getNextSlideshowIndex wraps cleanly across bounds", () => {
    expect(getNextSlideshowIndex(0, 0)).toBe(0);
    expect(getNextSlideshowIndex(0, 1)).toBe(0);
    expect(getNextSlideshowIndex(0, 3)).toBe(1);
    expect(getNextSlideshowIndex(2, 3)).toBe(0);
    expect(getNextSlideshowIndex(-1, 3)).toBe(1);
  });

  test("getWidgetSizeTokens tunes reaction count and layout radii per S/M/L preset", () => {
    const sm = getWidgetSizeTokens("sm");
    const md = getWidgetSizeTokens("md");
    const lg = getWidgetSizeTokens("lg");
    expect(sm.isSmall).toBe(true);
    expect(sm.reactionLimit).toBe(4);
    expect(md.reactionLimit).toBe(5);
    expect(lg.isLarge).toBe(true);
    expect(lg.compactOverlay).toBe(false);
  });

  test("countUnreadConversations counts only unread incoming threads from other users", () => {
    const convs: ConversationSummary[] = [
      makeConv("c1", "alice", false, 2), // unread incoming -> count
      makeConv("c2", "bob", true, 0), // already read -> skip
      makeConv("c3", "me", false, 1), // sent by self -> skip
      makeConv("c4", "charlie", true, 1), // unreadCount > 0 from peer -> count
    ];
    expect(countUnreadConversations(convs, "me")).toBe(2);
    expect(countUnreadConversations(convs, null)).toBe(0);
    expect(getLatestMessageFingerprint(convs[0] as ConversationSummary)).toBe(
      "c1:alice:2026-12-18T12:00:00.000Z:hello",
    );
  });

  test("sanitizeCaptionText suppresses raw hex codes (#6F7968) while preserving real hashtags and prose", () => {
    expect(isRawHexColorText("#6F7968")).toBe(true);
    expect(isRawHexColorText("#FFFFFFE6")).toBe(true);
    expect(isRawHexColorText("#6F7968, #3A4B3C")).toBe(true);
    expect(sanitizeCaptionText("#6F7968")).toBe("");
    expect(sanitizeCaptionText("  #6F7968  ")).toBe("");

    // Real hashtags and normal sentences must NOT be stripped
    expect(sanitizeCaptionText("#weekend")).toBe("#weekend");
    expect(sanitizeCaptionText("Màu #6F7968 đẹp quá")).toBe("Màu #6F7968 đẹp quá");
    expect(sanitizeCaptionText("clock.fill 8:31 CH")).toBe("8:31 CH");

    const rawHexOverlay = normalizeOverlay({
      overlay_type: "caption",
      overlay_id: "caption:color_palette",
      alt_text: "#6F7968",
      data: { type: "color_palette" },
    });
    expect(extractOverlayCaption([rawHexOverlay])).toBe("");
  });

  test("parseReviewOverlay deduplicates trailing ★5 token and preserves review comments", () => {
    const fiveStarOnly = normalizeOverlay({
      overlay_type: "caption",
      overlay_id: "caption:review",
      alt_text: "★5",
      data: {
        type: "review",
        payload: { rating: 5 },
      },
    });
    expect(parseReviewOverlay(fiveStarOnly)).toEqual({ rating: 5, comment: "" });
    expect(extractOverlayCaption([fiveStarOnly])).toBe("★★★★★");

    const fourStarWithComment = normalizeOverlay({
      overlay_type: "caption",
      overlay_id: "caption:review",
      alt_text: "★4 Trà sữa Katinat ngon",
      data: {
        type: "review",
        payload: { rating: 4 },
      },
    });
    expect(parseReviewOverlay(fourStarWithComment)).toEqual({
      rating: 4,
      comment: "Trà sữa Katinat ngon",
    });
    expect(extractOverlayCaption([fourStarWithComment])).toBe("★★★★☆ Trà sữa Katinat ngon");

    const fallbackFromAltOnly = normalizeOverlay({
      overlay_type: "caption",
      overlay_id: "caption:review",
      alt_text: "★3",
      data: { type: "review" },
    });
    expect(parseReviewOverlay(fallbackFromAltOnly)).toEqual({ rating: 3, comment: "" });
  });

  test("computeSquareCropRect calculates pixel-exact center, pan, and zoomed 1:1 bounds", () => {
    // 2000x1000 landscape centered at 1x -> 1000x1000 starting at x=500, y=0
    const centerLandscape = computeSquareCropRect(2000, 1000);
    expect(centerLandscape).toEqual({ sx: 500, sy: 0, cropSide: 1000, maxDx: 500, maxDy: 0 });

    // Panned fully left (-1) and fully right (+1)
    expect(computeSquareCropRect(2000, 1000, { offsetX: -1 })).toMatchObject({ sx: 0, sy: 0 });
    expect(computeSquareCropRect(2000, 1000, { offsetX: 1 })).toMatchObject({ sx: 1000, sy: 0 });

    // Zoomed 2x + panned bottom-right (+1, +1) -> 500x500 at (1500, 500)
    const zoomedCorner = computeSquareCropRect(2000, 1000, {
      zoom: 2,
      offsetX: 1,
      offsetY: 1,
    });
    expect(zoomedCorner).toEqual({ sx: 1500, sy: 500, cropSide: 500, maxDx: 750, maxDy: 250 });

    // Out-of-range inputs are clamped safely within image bounds
    const clamped = computeSquareCropRect(800, 1200, { zoom: 99, offsetX: -5, offsetY: 5 });
    expect(clamped.cropSide).toBe(320); // 800 / 2.5
    expect(clamped.sx).toBe(0);
    expect(clamped.sy).toBe(1200 - 320);
  });

  test("getTetCountdownLabel returns festive New Year 2027 & Tet labels across seasons", () => {
    expect(getTetCountdownLabel(new Date("2026-12-26T09:00:00"))).toBe("Chúc Mừng Năm Mới 2027 🧧");
    expect(getTetCountdownLabel(new Date("2027-01-01T08:00:00"))).toBe(
      "Chúc Mừng Năm Mới 2027! 🧧",
    );
    expect(getTetCountdownLabel(new Date("2027-01-20T10:00:00"))).toBe("Chúc Mừng Năm Mới 2027 🌸");
    expect(getTetCountdownLabel(new Date("2027-02-03T10:00:00"))).toBe(
      "Còn 3 ngày đến Tết 2027 🧧",
    );
    expect(getTetCountdownLabel(new Date("2027-02-06T08:00:00"))).toBe(
      "Chúc Mừng Năm Mới 2027! 🧧",
    );
    expect(getTetCountdownLabel(new Date("2027-02-25T10:00:00"))).toBe("Chào Xuân 2027 🌸");
  });

  test("smart studio overlays build authentic music, review, and time payloads", () => {
    const music = buildMusicOverlay({ songTitle: "Nơi Này Có Anh", artist: "Sơn Tùng M-TP" });
    expect(music.overlay_id).toBe("caption:music");
    expect(music.data.text).toBe("Nơi Này Có Anh — Sơn Tùng M-TP");
    expect(music.data.payload).toEqual({
      song_title: "Nơi Này Có Anh",
      artist: "Sơn Tùng M-TP",
    });

    const review = buildReviewOverlay({ rating: 5, comment: "Cà phê ngon xuất sắc" });
    expect(review.overlay_id).toBe("caption:review");
    const parsed = parseReviewOverlay(normalizeOverlay(review));
    expect(parsed).toEqual({ rating: 5, comment: "Cà phê ngon xuất sắc" });

    const clock = buildTimeOverlay({ date: new Date("2026-12-24T09:05:00") });
    expect(clock.overlay_id).toBe("caption:time");
    expect(clock.data.text).toBe("09:05");
  });
});
