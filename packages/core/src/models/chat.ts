import type { UserProfile } from "./user.ts";

export const DEFAULT_QUICK_REACTIONS = ["💛", "🔥", "😍", "💕"] as const;
export const OFFICIAL_REACTION_EMOJIS = [
  "💛",
  "💖",
  "🥰",
  "😂",
  "🔥",
  "💋",
  "🫶",
  "❤️",
  "😍",
  "💕",
] as const;

export interface ChatReaction {
  senderUid: string;
  emoji: string;
  createdAt: Date | null;
  createdAtIso: string | null;
}

export interface ChatMessage {
  conversationId: string;
  messageId: string;
  clientToken: string | null;
  senderUid: string;
  isMe: boolean;
  text: string;
  replyMomentUid: string | null;
  thumbnailUrl: string | null;
  reactions: ChatReaction[];
  createdAt: Date | null;
  createdAtIso: string | null;
}

export interface ConversationSummary {
  conversationId: string;
  peerUid: string | null;
  peerProfile?: UserProfile;
  members: string[];
  unreadCount: number;
  isRead: boolean;
  otherLastReadAt: Date | null;
  latestMessage: {
    text: string;
    senderUid: string | null;
    createdAt: Date | null;
    createdAtIso: string | null;
  };
}

export interface ChatWebSocketConfig {
  url: string;
  headers: Record<string, string>;
}
