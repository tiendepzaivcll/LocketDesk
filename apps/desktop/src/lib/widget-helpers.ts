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
