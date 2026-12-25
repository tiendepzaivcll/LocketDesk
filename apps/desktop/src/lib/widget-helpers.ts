import type { ConversationSummary, MomentItem } from "@keepframe/core";
import type { WidgetSizePreset } from "./runtime.ts";

/**
 * Computes total unread incoming conversations for the signed-in user.
 */
export function countUnreadConversations(
  conversations: readonly ConversationSummary[],
  myUid: string | null,
): number {
  if (!myUid) return 0;
  let count = 0;
  for (const conv of conversations) {
    const fromOther = Boolean(
      conv.latestMessage.senderUid && conv.latestMessage.senderUid !== myUid,
    );
    if (fromOther && (!conv.isRead || conv.unreadCount > 0)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Builds a deterministic fingerprint for the latest incoming chat message to deduplicate alerts.
 */
export function getLatestMessageFingerprint(conv: ConversationSummary): string | null {
  const sender = conv.latestMessage.senderUid;
  const ts = conv.latestMessage.createdAtIso ?? "";
  const text = conv.latestMessage.text ?? "";
  if (!sender && !ts && !text) return null;
  return `${conv.conversationId}:${sender ?? ""}:${ts}:${text}`;
}

/**
 * Filters moments for Widget 2.0 when a VIP friend is pinned for the active account.
 */
export function filterWidgetMoments(
  moments: readonly MomentItem[],
  pinnedFriendUid: string | null | undefined,
): MomentItem[] {
  if (!pinnedFriendUid) {
    return [...moments];
  }
  return moments.filter((m) => m.userUid === pinnedFriendUid);
}

/**
 * Computes the next cyclic slideshow index safely.
 */
export function getNextSlideshowIndex(currentIndex: number, totalCount: number): number {
  if (totalCount <= 1) return 0;
  return (Math.max(0, currentIndex) + 1) % totalCount;
}

export interface WidgetSizeTokens {
  outerRadiusClass: string;
  innerInsetRadiusClass: string;
  avatarSizeClass: string;
  reactionLimit: number;
  compactOverlay: boolean;
  isSmall: boolean;
  isLarge: boolean;
}

export function getWidgetSizeTokens(preset: WidgetSizePreset): WidgetSizeTokens {
  if (preset === "sm") {
    return {
      outerRadiusClass: "rounded-[26px]",
      innerInsetRadiusClass: "rounded-[20px]",
      avatarSizeClass: "h-6 w-6",
      reactionLimit: 4,
      compactOverlay: true,
      isSmall: true,
      isLarge: false,
    };
  }
  if (preset === "lg") {
    return {
      outerRadiusClass: "rounded-[38px]",
      innerInsetRadiusClass: "rounded-[30px]",
      avatarSizeClass: "h-8 w-8",
      reactionLimit: 5,
      compactOverlay: false,
      isSmall: false,
      isLarge: true,
    };
  }
  return {
    outerRadiusClass: "rounded-[34px]",
    innerInsetRadiusClass: "rounded-[26px]",
    avatarSizeClass: "h-7 w-7",
    reactionLimit: 5,
    compactOverlay: true,
    isSmall: false,
    isLarge: false,
  };
}

/**
 * Returns a cozy seasonal subtitle for the Noel theme Sidebar based on the local date.
 */
export function getNoelCountdownLabel(now: Date = new Date()): string {
  const month = now.getMonth(); // 0-indexed (11 = December)
  const day = now.getDate();
  if (month === 11) {
    if (day === 24 || day === 25) return "Giáng Sinh An Lành!";
    if (day < 24) return `Còn ${24 - day} ngày đến Noel`;
    return `Mùa lễ hội ${now.getFullYear()}`;
  }
  return "Chế độ Noel ấm áp";
}

/**
 * Lunar New Year dates (month is 0-indexed in Date, stored as 1-indexed here):
 * Tet 2026 = Feb 17, Tet 2027 = Feb 6, Tet 2028 = Jan 26.
 */
const TET_NEW_YEARS: readonly [year: number, month: number, day: number][] = [
  [2026, 2, 17],
  [2027, 2, 6],
  [2028, 1, 26],
];

function tetDateForYear(year: number): Date {
  const entry = TET_NEW_YEARS.find(([y]) => y === year);
  const [, month, day] = entry ?? [year, 2, 1];
  return new Date(year, month - 1, day);
}

/**
 * Returns a festive seasonal subtitle for the Tet theme Sidebar based on the local date.
 */
export function getTetCountdownLabel(now: Date = new Date()): string {
  const currentYear = now.getFullYear();
  let tet = tetDateForYear(currentYear);
  if (now.getTime() > tet.getTime() + 86400000) {
    tet = tetDateForYear(currentYear + 1);
  }
  const daysToTet = Math.round(
    (tet.setHours(0, 0, 0, 0) -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86400000,
  );
  if (daysToTet === 0) return "Chúc Mừng Năm Mới! 🧧";
  if (daysToTet > 0) {
    if (daysToTet <= 3) return `Còn ${daysToTet} ngày đến Tết ${tet.getFullYear()}`;
    return `Chào Xuân ${tet.getFullYear()} 🌸`;
  }
  const daysAfter = -daysToTet;
  if (daysAfter <= 3) return `Chúc Mừng Năm Mới ${tet.getFullYear()} 🧧`;
  if (daysAfter <= 60) return `Chào Xuân ${tet.getFullYear()} 🌸`;
  return "Không khí Xuân 🏮";
}
