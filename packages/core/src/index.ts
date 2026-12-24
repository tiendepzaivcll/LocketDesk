export { LocketClient, type LocketClientOptions } from "./client.ts";

export {
  DEFAULT_BUNDLE_ID,
  FIREBASE_ANDROID_APP_ID,
  FIREBASE_AUTH_BASE,
  FIREBASE_IOS_APP_ID,
  FIREBASE_PROJECT_ID,
  FIREBASE_STORAGE_IMG_URL,
  FIREBASE_STORAGE_VIDEO_URL,
  FIREBASE_TOKEN_URL,
  FIREBASE_VERIFY_CUSTOM_TOKEN_URL,
  FIRESTORE_BASE_URL,
  FIRESTORE_DATABASE_DEFAULT,
  FIRESTORE_DATABASE_LOCKET,
  type FirestoreDatabaseId,
  LOCKET_API_BASE,
  LOCKET_MAX_VIDEO_BYTES,
  LOCKET_PUBLIC_WEB_BASE,
  LOCKET_WS_CHAT_URL,
  resolveFirebaseApiKey,
} from "./config/endpoints.ts";

export {
  ApiError,
  AuthError,
  ConfigError,
  FirestoreError,
  LocketError,
  type LocketErrorCode,
  type LocketErrorOptions,
  NetworkError,
  SessionError,
  ValidationError,
} from "./errors/index.ts";

export type {
  FirebaseAccountInfo,
  LoginResult,
  PhoneAuthOperation,
  SendVerificationCodeResult,
} from "./models/auth.ts";
export {
  type BuildMusicOverlayOptions,
  type BuildOverlayOptions,
  type BuildReviewOverlayOptions,
  type BuildTimeOverlayOptions,
  type CaptionPreset,
  type LocketOverlayPayload,
  buildCaptionOverlay,
  buildMusicOverlay,
  buildReviewOverlay,
  buildTimeOverlay,
  getCaptionPreset,
  getCaptionPresets,
  getCaptionSections,
} from "./models/caption.ts";
export {
  type ChatMessage,
  type ChatReaction,
  type ChatWebSocketConfig,
  type ConversationSummary,
  DEFAULT_QUICK_REACTIONS,
  OFFICIAL_REACTION_EMOJIS,
} from "./models/chat.ts";
export type {
  FriendRecommendation,
  FriendRecord,
  FriendRequestsResult,
} from "./models/friend.ts";
export {
  type FeedFetchOptions,
  type FeedPageResult,
  type MomentItem,
  type MomentOverlay,
  type MomentSource,
  type ParsedReviewOverlay,
  extractOverlayCaption,
  isRawHexColorText,
  normalizeMoment,
  normalizeOverlay,
  parseReviewOverlay,
  sanitizeCaptionText,
  stripLeadingReviewRating,
  stripLeadingSfSymbol,
} from "./models/moment.ts";
export {
  type GetRollcallOptions,
  type IsoWeekInfo,
  type RollcallComment,
  type RollcallFeedResult,
  type RollcallPhotoItem,
  type RollcallPost,
  type RollcallReaction,
  compareIsoWeeks,
  getIsoWeekDateRange,
  getIsoWeekInfo,
  getIsoWeeksInYear,
  normalizeRollcallPost,
  shiftIsoWeek,
} from "./models/rollcall.ts";
export {
  type FriendshipStatus,
  FriendshipStatusSchema,
  type UserProfile,
  normalizeUserProfile,
} from "./models/user.ts";

export {
  AuthModule,
  type SendVerificationCodeOptions,
  type VerifyPhoneCodeOptions,
} from "./modules/auth.ts";
export {
  ChatModule,
  type MarkAsReadOptions,
  type SendMessageOptions,
} from "./modules/chat.ts";
export { FriendsModule } from "./modules/friends.ts";
export {
  type MomentReactionDetail,
  type MomentViewer,
  type MomentViewsResult,
  MomentsModule,
  type PostMomentOptions,
} from "./modules/moments.ts";
export { StorageModule } from "./modules/storage.ts";
export { type UpdateProfileOptions, UserModule } from "./modules/user.ts";

export {
  type CallableEnvelope,
  LocketCallableClient,
} from "./protocol/callable.ts";
export {
  type AnalyticsPayload,
  type DevicePreset,
  type DeviceProfile,
  type FirebaseAuthClientConfig,
  IOS_DEVICE_PRESETS,
  buildAnalyticsPayload,
  buildApiHeaders,
  buildFirebaseAuthHeaders,
  buildUserAgent,
  createDefaultDeviceProfile,
} from "./protocol/device.ts";
export {
  type DecodedFirestoreDocument,
  FirestoreClient,
  type FirestoreDocument,
  type ListDocumentsOptions,
  type ListDocumentsResult,
  assertSafeFirestoreId,
  decodeDocument,
  decodeFirestoreFields,
  decodeFirestoreValue,
  encodeFirestorePath,
} from "./protocol/firestore.ts";
export {
  type LocketJwtPayload,
  decodeJwtPayload,
} from "./protocol/jwt.ts";
export { normalizePhoneNumber } from "./protocol/phone.ts";
export {
  type Int64Value,
  parseLocketTimestamp,
  unwrapInt64,
  wrapInt64,
} from "./protocol/protobuf.ts";

export { SessionManager, type SessionManagerOptions } from "./session/manager.ts";
export { MemorySessionStore } from "./session/memory-store.ts";
export {
  DeviceProfileSchema,
  type SessionData,
  SessionDataSchema,
  type SessionStore,
} from "./session/types.ts";

export { FetchHttpTransport } from "./transport/fetch-transport.ts";
export {
  type HttpMethod,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  createHttpResponse,
} from "./transport/types.ts";
