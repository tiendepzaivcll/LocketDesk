import { FIRESTORE_DATABASE_DEFAULT, LOCKET_WS_CHAT_URL } from "../config/endpoints.ts";
import { AuthError, ValidationError } from "../errors/index.ts";
import type {
  ChatMessage,
  ChatReaction,
  ChatWebSocketConfig,
  ConversationSummary,
} from "../models/chat.ts";
import type { LocketCallableClient } from "../protocol/callable.ts";
import { buildApiHeaders } from "../protocol/device.ts";
import {
  type DecodedFirestoreDocument,
  type FirestoreClient,
  assertSafeFirestoreId,
} from "../protocol/firestore.ts";
import { parseLocketTimestamp, wrapInt64 } from "../protocol/protobuf.ts";
import type { SessionManager } from "../session/manager.ts";
import type { UserModule } from "./user.ts";

export interface SendMessageOptions {
  receiverUid: string;
  text?: string;
  momentUid?: string;
  fromMemory?: boolean;
}

export interface MarkAsReadOptions {
  conversationUid?: string;
  otherUserId?: string;
  sendReadReceipt?: boolean;
}

export class ChatModule {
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
   * Lists all 1-1 conversations for the signed-in user from Firestore `(default)`.
   */
  public async listConversations(hydratePeers = true): Promise<ConversationSummary[]> {
    const myUid = await this.requireUid();
    const docs: DecodedFirestoreDocument[] = [];
    let pageToken: string | undefined;

    do {
      const page = await this.firestore.listDocuments(
        FIRESTORE_DATABASE_DEFAULT,
        `users/${myUid}/conversations`,
        {
          pageSize: 200,
          ...(pageToken !== undefined ? { pageToken } : {}),
        },
      );
      docs.push(...page.documents);
      pageToken = page.nextPageToken;
    } while (pageToken);

    const summaries: ConversationSummary[] = docs.map((doc) => {
      const f = doc.fields;
      const members = Array.isArray(f.members)
        ? f.members.filter((m): m is string => typeof m === "string")
        : [];
      const peerUid = members.find((m) => m !== myUid) ?? null;
      const latestMap = isRecord(f.latest_message) ? f.latest_message : {};
      const latestBody = typeof latestMap.body === "string" ? latestMap.body : "";
      const latestSender = typeof latestMap.sender === "string" ? latestMap.sender : null;
      const latestDate = parseLocketTimestamp(latestMap.created_at);

      return {
        conversationId: doc.id,
        peerUid,
        members,
        unreadCount: typeof f.unread_count === "number" ? f.unread_count : 0,
        isRead: typeof f.is_read === "boolean" ? f.is_read : true,
        otherLastReadAt: parseLocketTimestamp(f.other_last_read_at),
        latestMessage: {
          text: latestBody,
          senderUid: latestSender,
          createdAt: latestDate,
          createdAtIso: latestDate ? latestDate.toISOString() : null,
        },
      };
    });

    if (hydratePeers) {
      const peerUids = summaries.map((c) => c.peerUid).filter((u): u is string => Boolean(u));
      if (peerUids.length > 0) {
        const profiles = await this.user.getProfilesBatch(peerUids);
        for (const summary of summaries) {
          if (summary.peerUid) {
            const profile = profiles.get(summary.peerUid);
            if (profile) {
              summary.peerProfile = profile;
            }
          }
        }
      }
    }

    summaries.sort((a, b) => {
      const ta = a.latestMessage.createdAt?.getTime() ?? 0;
      const tb = b.latestMessage.createdAt?.getTime() ?? 0;
      return tb - ta;
    });

    return summaries;
  }

  public async findConversationIdWithPeer(peerUid: string): Promise<string | null> {
    const conversations = await this.listConversations(false);
    const match = conversations.find((c) => c.peerUid === peerUid || c.members.includes(peerUid));
    return match?.conversationId ?? null;
  }

  /**
   * Reads chronological messages in a conversation from Firestore `(default)`.
   */
  public async getMessages(conversationId: string): Promise<ChatMessage[]> {
    const safeConvId = assertSafeFirestoreId(conversationId, "conversationId");
    const myUid = await this.requireUid();
    const docs: DecodedFirestoreDocument[] = [];
    let pageToken: string | undefined;

    do {
      const page = await this.firestore.listDocuments(
        FIRESTORE_DATABASE_DEFAULT,
        `conversations/${safeConvId}/messages`,
        {
          pageSize: 200,
          ...(pageToken !== undefined ? { pageToken } : {}),
        },
      );
      docs.push(...page.documents);
      pageToken = page.nextPageToken;
    } while (pageToken);

    const messages: ChatMessage[] = docs.map((doc) => {
      const f = doc.fields;
      const senderUid = typeof f.sender === "string" ? f.sender : "";
      const body = typeof f.body === "string" ? f.body : "";
      const createdAt = parseLocketTimestamp(f.created_at);
      const rawReactions = Array.isArray(f.reactions) ? f.reactions : [];

      const reactions: ChatReaction[] = rawReactions
        .map((r): ChatReaction | null => {
          if (!isRecord(r)) return null;
          const rSender = typeof r.sender === "string" ? r.sender : "";
          const rEmoji = typeof r.emoji === "string" ? r.emoji : "";
          if (!rEmoji) return null;
          const rDate = parseLocketTimestamp(r.created_at);
          return {
            senderUid: rSender,
            emoji: rEmoji,
            createdAt: rDate,
            createdAtIso: rDate ? rDate.toISOString() : null,
          };
        })
        .filter((r): r is ChatReaction => r !== null);

      return {
        conversationId,
        messageId: doc.id,
        clientToken: typeof f.client_token === "string" ? f.client_token : null,
        senderUid,
        isMe: senderUid === myUid,
        text: body === "\u200b" ? "" : body,
        replyMomentUid: typeof f.reply_moment === "string" ? f.reply_moment : null,
        thumbnailUrl: typeof f.thumbnail_url === "string" ? f.thumbnail_url : null,
        reactions,
        createdAt,
        createdAtIso: createdAt ? createdAt.toISOString() : null,
      };
    });

    messages.sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
    return messages;
  }

  /**
   * Sends a text message or shares/replies to a moment (`POST /sendChatMessageV2`).
   */
  public async sendMessage(options: SendMessageOptions): Promise<{
    conversationUid: string | null;
    clientToken: string;
    raw: Record<string, unknown>;
  }> {
    if (!options.receiverUid) {
      throw new ValidationError("receiverUid is required.");
    }
    const hasText = options.text !== undefined && options.text.trim().length > 0;
    if (!hasText && !options.momentUid) {
      throw new ValidationError("Either text or momentUid must be provided.");
    }

    const clientToken = crypto.randomUUID().toUpperCase();
    // Locket validates non-empty `msg` even when sharing a standalone moment; `\u200b` matches Locket iOS protocol.
    const msg = hasText ? (options.text ?? "") : "\u200b";

    const res = await this.callable.call<Record<string, unknown>>("sendChatMessageV2", {
      receiver_uid: options.receiverUid,
      msg,
      moment_uid: options.momentUid ?? null,
      from_memory: Boolean(options.fromMemory),
      intensity: wrapInt64(0),
      client_token: clientToken,
    });

    const data = res.data ?? res.raw;
    const conversationUid =
      typeof data.conversation_uid === "string" ? data.conversation_uid : null;

    return {
      conversationUid,
      clientToken,
      raw: data,
    };
  }

  public async deleteMessage(
    conversationUid: string,
    messageUid: string,
  ): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("deleteChatMessage", {
      conversation_uid: conversationUid,
      message_uid: messageUid,
    });
    return res.data ?? res.raw;
  }

  public async reactToMessage(
    conversationId: string,
    messageId: string,
    emoji: string,
  ): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("sendChatMessageReaction", {
      conversation_id: conversationId,
      message_id: messageId,
      emoji,
    });
    return res.data ?? res.raw;
  }

  public async removeMessageReaction(
    conversationId: string,
    messageId: string,
  ): Promise<Record<string, unknown>> {
    const res = await this.callable.call<Record<string, unknown>>("removeChatMessageReaction", {
      conversation_id: conversationId,
      message_id: messageId,
    });
    return res.data ?? res.raw;
  }

  /**
   * Marks a conversation as read. Pass `sendReadReceipt: false` for Ghost Mode.
   */
  public async markAsRead(options: MarkAsReadOptions): Promise<Record<string, unknown>> {
    const payload: Record<string, unknown> = {
      send_read_receipt: options.sendReadReceipt ?? true,
    };
    if (options.conversationUid) {
      payload.conversation_uid = options.conversationUid;
    }
    if (options.otherUserId) {
      payload.other_user_id = options.otherUserId;
    }

    const res = await this.callable.call<Record<string, unknown>>("markAsRead", payload);
    return res.data ?? res.raw;
  }

  /**
   * Builds the authenticated WebSocket URL and headers for `wss://api.locketcamera.com/wss_v2/chat`.
   */
  public async buildWebSocketConfig(otherUserId: string): Promise<ChatWebSocketConfig> {
    const safeOtherUid = assertSafeFirestoreId(otherUserId, "otherUserId");
    const myUid = await this.requireUid();
    const token = await this.session.getValidIdToken();
    const device = await this.session.getDevice();

    const params = new URLSearchParams({
      otherUserId: safeOtherUid,
      userId: myUid,
    });

    return {
      url: `${LOCKET_WS_CHAT_URL}?${params.toString()}`,
      headers: buildApiHeaders(device, token),
    };
  }

  private async requireUid(): Promise<string> {
    const session = await this.session.getSession();
    if (!session?.uid) {
      throw new AuthError("Not authenticated. Please login first.");
    }
    return session.uid;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
