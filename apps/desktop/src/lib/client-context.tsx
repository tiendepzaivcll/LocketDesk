import {
  type ConversationSummary,
  type FriendRecord,
  type FriendRequestsResult,
  LocketClient,
  type MomentItem,
  type UserProfile,
} from "@keepframe/core";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  clearAllOfflineCache,
  clearUserOfflineCache,
  deleteCachedMoment,
  hydrateMomentDates,
  loadCachedFriends,
  loadCachedMoments,
  loadCachedProfile,
  purgePeerOfflineCache,
  saveCachedConversations,
  saveCachedFriends,
  saveCachedMoments,
  saveCachedProfile,
} from "./cache-db.ts";
import { clearSmartMediaCache, warmMediaCacheForUrls } from "./media-cache.ts";
import { toValidDate } from "./media-utils.ts";
import {
  BackgroundAccountSessionStore,
  type DesktopFirebaseKeyConfig,
  DesktopHttpTransport,
  DesktopSessionStore,
  type SavedAccountSummary,
  type WidgetSizePreset,
  broadcastAppEvent,
  disconnectChatWs,
  isTauriRuntime,
  listSavedAccounts,
  maskApiKey,
  removeSavedAccount,
  resolveDesktopFirebaseKeyConfig,
  saveDesktopFirebaseApiKey,
  sendDesktopNotification,
  subscribeAppEvent,
  switchActiveAccount,
  updateTrayAccountTooltip,
  upsertSavedAccountProfile,
} from "./runtime.ts";

export type AuthStatus = "booting" | "authenticated" | "unauthenticated";

export type FeedLayoutMode = "split" | "gallery";
export type AppThemePreset = "tet" | "obsidian" | "graphite" | "midnight";
export type WidgetPinMode = "desktop" | "floating";
export type WidgetFrameTheme = "obsidian" | "polaroid" | "ambient";
export type WidgetIdleOpacity = 100 | 85 | 70;

export interface AppSettings {
  pollIntervalSec: number;
  notificationsEnabled: boolean;
  multiAccountNotify: boolean;
  widgetAlwaysOnTop: boolean;
  widgetMode: WidgetPinMode;
  widgetLocked: boolean;
  widgetSize: WidgetSizePreset;
  widgetTheme: WidgetFrameTheme;
  widgetIdleOpacity: WidgetIdleOpacity;
  widgetZenMode: boolean;
  widgetSlideshowSec: number;
  widgetPinnedFriendByAccount: Record<string, string | null>;
  ghostMode: boolean;
  openWidgetOnStart: boolean;
  feedLayout: FeedLayoutMode;
  appTheme: AppThemePreset;
  sidebarCollapsed: boolean;
}

const WINDOW_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `win_${Math.random().toString(36).slice(2)}_${Date.now()}`;

interface MomentsUpdatedEvent {
  senderId?: string;
  moments: MomentItem[];
  replace?: boolean;
}

interface FriendsUpdatedEvent {
  senderId?: string;
  friends: FriendRecord[];
}

type SettingsUpdatedEvent =
  | {
      senderId?: string;
      settings: AppSettings;
    }
  | AppSettings;

const SETTINGS_STORAGE_KEY = "keepframe_settings_v1";
const NY2027_THEME_MIGRATION_KEY = "keepframe_ny2027_theme_v1";
/** Cap moments sent over Tauri IPC to the floating widget (keeps JSON sync payloads tiny). */
const WIDGET_IPC_MOMENT_LIMIT = 30;
const WAKE_SYNC_THRESHOLD_MS = 20_000;

import { countUnreadConversations, getLatestMessageFingerprint } from "./widget-helpers.ts";

function normalizeAppTheme(raw: unknown): AppThemePreset {
  if (raw === "obsidian" || raw === "graphite" || raw === "midnight" || raw === "tet") {
    return raw;
  }
  return "tet";
}

function normalizeWidgetSize(raw: unknown): WidgetSizePreset {
  if (raw === "sm" || raw === "lg") return raw;
  return "md";
}

function normalizeWidgetTheme(raw: unknown): WidgetFrameTheme {
  if (raw === "polaroid" || raw === "ambient") return raw;
  return "obsidian";
}

function normalizeWidgetOpacity(raw: unknown): WidgetIdleOpacity {
  if (raw === 85 || raw === 70) return raw;
  return 100;
}

function normalizePinnedMap(raw: unknown): Record<string, string | null> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim()) {
      out[k] = v.trim();
    } else if (v === null) {
      out[k] = null;
    }
  }
  return out;
}

function loadInitialSettings(): AppSettings {
  try {
    const migratedNy2027 = localStorage.getItem(NY2027_THEME_MIGRATION_KEY) === "1";
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const mode: WidgetPinMode =
        parsed.widgetMode === "floating" ||
        (parsed.widgetMode === undefined && parsed.widgetAlwaysOnTop === true)
          ? "floating"
          : "desktop";
      const feedLayout: FeedLayoutMode = parsed.feedLayout === "gallery" ? "gallery" : "split";
      const appTheme: AppThemePreset = migratedNy2027 ? normalizeAppTheme(parsed.appTheme) : "tet";
      const nextSettings: AppSettings = {
        pollIntervalSec: typeof parsed.pollIntervalSec === "number" ? parsed.pollIntervalSec : 45,
        notificationsEnabled: parsed.notificationsEnabled ?? true,
        multiAccountNotify: parsed.multiAccountNotify ?? true,
        widgetAlwaysOnTop: mode === "floating",
        widgetMode: mode,
        widgetLocked: parsed.widgetLocked ?? false,
        widgetSize: normalizeWidgetSize(parsed.widgetSize),
        widgetTheme: normalizeWidgetTheme(parsed.widgetTheme),
        widgetIdleOpacity: normalizeWidgetOpacity(parsed.widgetIdleOpacity),
        widgetZenMode: parsed.widgetZenMode ?? true,
        widgetSlideshowSec:
          typeof parsed.widgetSlideshowSec === "number" &&
          [0, 8, 15, 30].includes(parsed.widgetSlideshowSec)
            ? parsed.widgetSlideshowSec
            : 0,
        widgetPinnedFriendByAccount: normalizePinnedMap(parsed.widgetPinnedFriendByAccount),
        ghostMode: parsed.ghostMode ?? false,
        openWidgetOnStart: parsed.openWidgetOnStart ?? false,
        feedLayout,
        appTheme,
        sidebarCollapsed: parsed.sidebarCollapsed ?? false,
      };
      if (!migratedNy2027) {
        localStorage.setItem(NY2027_THEME_MIGRATION_KEY, "1");
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
      }
      return nextSettings;
    }
    localStorage.setItem(NY2027_THEME_MIGRATION_KEY, "1");
  } catch {
    // ignore
  }
  return {
    pollIntervalSec: 45,
    notificationsEnabled: true,
    multiAccountNotify: true,
    widgetAlwaysOnTop: false,
    widgetMode: "desktop",
    widgetLocked: false,
    widgetSize: "md",
    widgetTheme: "obsidian",
    widgetIdleOpacity: 100,
    widgetZenMode: true,
    widgetSlideshowSec: 0,
    widgetPinnedFriendByAccount: {},
    ghostMode: false,
    openWidgetOnStart: false,
    feedLayout: "split",
    appTheme: "tet",
    sidebarCollapsed: false,
  };
}

interface LocketContextValue {
  client: LocketClient | null;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  configureApiKey: (
    input: string | DesktopFirebaseKeyConfig,
    alreadyPersisted?: boolean,
  ) => Promise<void>;
  authStatus: AuthStatus;
  uid: string | null;
  profile: UserProfile | null;
  savedAccounts: SavedAccountSummary[];
  switchingAccount: boolean;
  addAccountOpen: boolean;
  setAddAccountOpen: (open: boolean) => void;
  friends: FriendRecord[];
  friendRequests: FriendRequestsResult;
  moments: MomentItem[];
  unreadChatCount: number;
  reportChatConversations: (conversations: ConversationSummary[]) => void;
  feedLoading: boolean;
  feedLoadingMore: boolean;
  feedExhausted: boolean;
  feedError: string | null;
  isFeedExhausted: (friendUid?: string) => boolean;
  lastSyncAt: Date | null;
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setWidgetPinnedFriend: (friendUid: string | null) => void;
  refreshSessionAndBootstrap: (
    broadcastAuth?: boolean,
    forceFreshClient?: boolean,
  ) => Promise<void>;
  refreshSavedAccounts: () => Promise<void>;
  switchAccount: (targetUid: string) => Promise<void>;
  removeAccount: (targetUid: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshFeed: (friendUid?: string) => Promise<void>;
  loadMoreFeed: (friendUid?: string) => Promise<void>;
  refreshFriends: () => Promise<void>;
  syncAll: () => Promise<void>;
  prependPostedMoment: (moment: MomentItem) => Promise<void>;
  removeMomentLocally: (momentUid: string) => Promise<void>;
  purgePeerDataLocally: (targetUserUid: string) => Promise<void>;
  logout: () => Promise<void>;
  clearCache: () => Promise<void>;
}

const LocketContext = createContext<LocketContextValue | null>(null);

export function LocketProvider({ children }: { children: ReactNode }) {
  const [client, setClient] = useState<LocketClient | null>(null);
  const [apiKeyMasked, setApiKeyMasked] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>("booting");
  const [uid, setUid] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountSummary[]>([]);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [friends, setFriends] = useState<FriendRecord[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestsResult>({
    incoming: [],
    outgoing: [],
  });
  const [moments, setMoments] = useState<MomentItem[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [exhaustedByKey, setExhaustedByKey] = useState<Record<string, boolean>>({});
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);

  const clientRef = useRef<LocketClient | null>(null);
  const keyConfigRef = useRef<DesktopFirebaseKeyConfig | undefined>(undefined);
  const accountSwitchGenRef = useRef(0);
  const cursorsByKeyRef = useRef<Map<string, string | null>>(new Map());
  const exhaustedByKeyRef = useRef<Map<string, boolean>>(new Map());
  const deletedMomentIdsRef = useRef<Set<string> | null>(null);
  const feedLoadingMoreRef = useRef(false);
  const refreshGenByKeyRef = useRef<Map<string, number>>(new Map());
  const isMountedRef = useRef(true);
  const momentsRef = useRef<MomentItem[]>([]);
  const newestUidRef = useRef<string | null>(null);
  const knownUidsRef = useRef<Set<string>>(new Set());
  const notifiedChatMsgIdsRef = useRef<Set<string>>(new Set());
  const secondaryTickCountRef = useRef(0);
  const uidRef = useRef<string | null>(null);
  const pollInFlightRef = useRef(false);
  const lastHiddenAtRef = useRef<number | null>(null);
  const lastConvsFingerprintRef = useRef<string>("");

  momentsRef.current = moments;
  const feedExhausted = Boolean(exhaustedByKey.__all__);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    knownUidsRef.current = new Set(moments.map((m) => m.momentUid));
  }, [moments]);

  const setKeyExhausted = useCallback((key: string, value: boolean) => {
    exhaustedByKeyRef.current.set(key, value);
    setExhaustedByKey((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }));
  }, []);

  const isFeedExhausted = useCallback(
    (friendUid?: string) => Boolean(exhaustedByKey[friendUid ?? "__all__"]),
    [exhaustedByKey],
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const merged = { ...prev, ...patch };
      if (patch.widgetMode !== undefined) {
        merged.widgetAlwaysOnTop = patch.widgetMode === "floating";
      } else if (patch.widgetAlwaysOnTop !== undefined) {
        merged.widgetMode = patch.widgetAlwaysOnTop ? "floating" : "desktop";
      }
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota errors
      }
      void broadcastAppEvent<SettingsUpdatedEvent>("locket:settings-updated", {
        senderId: WINDOW_ID,
        settings: merged,
      });
      return merged;
    });
  }, []);

  const setWidgetPinnedFriend = useCallback((friendUid: string | null) => {
    const activeUid = uidRef.current;
    if (!activeUid) return;
    setSettings((prev) => {
      const nextMap = { ...prev.widgetPinnedFriendByAccount, [activeUid]: friendUid };
      const merged: AppSettings = { ...prev, widgetPinnedFriendByAccount: nextMap };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore
      }
      void broadcastAppEvent<SettingsUpdatedEvent>("locket:settings-updated", {
        senderId: WINDOW_ID,
        settings: merged,
      });
      return merged;
    });
  }, []);

  const reportChatConversations = useCallback((conversations: ConversationSummary[]) => {
    setUnreadChatCount(countUnreadConversations(conversations, uidRef.current));
  }, []);

  const refreshSavedAccounts = useCallback(async () => {
    try {
      const vault = await listSavedAccounts();
      if (isMountedRef.current) {
        setSavedAccounts(vault.accounts);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const buildFreshClient = useCallback(
    (cfg?: DesktopFirebaseKeyConfig, expectedGen?: number): LocketClient => {
      const boundGen = expectedGen ?? accountSwitchGenRef.current;
      return new LocketClient({
        ...(cfg?.apiKey ? { firebaseApiKey: cfg.apiKey } : {}),
        ...(cfg
          ? {
              firebaseAuthConfig: {
                platform: cfg.platform,
                ...(cfg.androidCertSha1 ? { androidCertSha1: cfg.androidCertSha1 } : {}),
              },
            }
          : {}),
        transport: new DesktopHttpTransport(),
        sessionStore: new DesktopSessionStore(() => accountSwitchGenRef.current === boundGen),
      });
    },
    [],
  );

  const resetAccountRuntimeState = useCallback(() => {
    cursorsByKeyRef.current.clear();
    exhaustedByKeyRef.current.clear();
    refreshGenByKeyRef.current.clear();
    deletedMomentIdsRef.current = null;
    newestUidRef.current = null;
    knownUidsRef.current.clear();
    notifiedChatMsgIdsRef.current.clear();
    setExhaustedByKey({});
    setProfile(null);
    setFriends([]);
    setFriendRequests({ incoming: [], outgoing: [] });
    setMoments([]);
    setUnreadChatCount(0);
    setFeedError(null);
  }, []);

  const hydrateAndSyncUser = useCallback(
    async (sdk: LocketClient, activeUid: string, expectedGen: number) => {
      const isWidgetContext = window.location.hash.startsWith("#/widget");

      // 1. Instant local-first hydration from Dexie IndexedDB (scoped strictly to activeUid)
      const [cachedProf, cachedFriends, cachedMoments] = await Promise.all([
        loadCachedProfile(activeUid),
        loadCachedFriends(activeUid),
        loadCachedMoments(activeUid, 30),
      ]);
      if (!isMountedRef.current || accountSwitchGenRef.current !== expectedGen) return;

      if (cachedProf) setProfile(cachedProf);
      if (cachedFriends.length > 0) setFriends(cachedFriends);
      if (cachedMoments.length > 0) {
        void warmMediaCacheForUrls(
          [
            ...cachedMoments.map((m) => m.thumbnailUrl ?? m.imageUrl),
            ...cachedFriends.map((f) => f.profile?.profilePictureUrl),
          ],
          18,
        );
        setMoments((prev) => {
          if (prev.length === 0) return cachedMoments;
          const byId = new Map<string, MomentItem>();
          for (const m of prev) byId.set(m.momentUid, m);
          for (const m of cachedMoments) {
            if (!byId.has(m.momentUid)) byId.set(m.momentUid, m);
          }
          return Array.from(byId.values()).sort(
            (a, b) =>
              (toValidDate(b.createdAt)?.getTime() ?? 0) -
              (toValidDate(a.createdAt)?.getTime() ?? 0),
          );
        });
        newestUidRef.current = cachedMoments[0]?.momentUid ?? null;
      }

      // 2. Network sync in parallel (widget stays lightweight; main window hydrates friends, unread chat & vault)
      setFeedLoading(true);
      setFeedError(null);
      try {
        const deletedIds = deletedMomentIdsRef.current ?? (await sdk.moments.getDeletedMomentIds());
        if (!isMountedRef.current || accountSwitchGenRef.current !== expectedGen) return;
        deletedMomentIdsRef.current = deletedIds;

        const [liveProfile, liveFriends, liveRequests, liveFeed, liveConversations] =
          await Promise.all([
            isWidgetContext
              ? Promise.resolve(cachedProf)
              : sdk.user.getProfile(activeUid).catch(() => cachedProf),
            isWidgetContext && cachedFriends.length > 0
              ? Promise.resolve(cachedFriends)
              : sdk.friends.listFriends().catch(() => cachedFriends),
            isWidgetContext
              ? Promise.resolve<FriendRequestsResult>({ incoming: [], outgoing: [] })
              : sdk.friends.listFriendRequests().catch(() => ({ incoming: [], outgoing: [] })),
            sdk.moments.getFeed({
              source: "auto",
              limit: isWidgetContext ? 20 : 30,
              maxPages: isWidgetContext ? 1 : 2,
              deletedMomentIds: deletedIds,
            }),
            isWidgetContext
              ? Promise.resolve<ConversationSummary[] | null>(null)
              : sdk.chat.listConversations(true).catch(() => null),
          ]);
        if (!isMountedRef.current || accountSwitchGenRef.current !== expectedGen) return;

        if (liveProfile) {
          setProfile(liveProfile);
          void saveCachedProfile(activeUid, liveProfile);
          if (!isWidgetContext) {
            void upsertSavedAccountProfile({
              uid: activeUid,
              displayName: liveProfile.displayName,
              username: liveProfile.username,
              email: liveProfile.email ?? null,
              profilePictureUrl: liveProfile.profilePictureUrl ?? null,
            })
              .then((vault) => {
                if (isMountedRef.current) setSavedAccounts(vault.accounts);
              })
              .catch(() => undefined);
            const trayLabel = liveProfile.username
              ? `@${liveProfile.username}`
              : liveProfile.displayName;
            void updateTrayAccountTooltip(trayLabel);
          }
        }
        if (liveFriends && (!isWidgetContext || cachedFriends.length === 0)) {
          setFriends(liveFriends);
          if (liveFriends.length > 0) {
            void saveCachedFriends(activeUid, liveFriends);
          }
          if (!isWidgetContext) {
            void broadcastAppEvent<FriendsUpdatedEvent>("locket:friends-updated", {
              senderId: WINDOW_ID,
              friends: liveFriends,
            });
          }
        }
        if (!isWidgetContext) {
          setFriendRequests(liveRequests);
        }
        if (!isWidgetContext && liveConversations) {
          setUnreadChatCount(countUnreadConversations(liveConversations, activeUid));
          for (const c of liveConversations) {
            const fp = getLatestMessageFingerprint(c);
            if (fp) {
              notifiedChatMsgIdsRef.current.add(fp);
            }
          }
          void saveCachedConversations(activeUid, liveConversations);
        }

        cursorsByKeyRef.current.set("__all__", liveFeed.nextSyncToken);
        setKeyExhausted("__all__", liveFeed.exhausted);
        if (liveFeed.items.length > 0) {
          void warmMediaCacheForUrls(
            [
              ...liveFeed.items.map((m) => m.thumbnailUrl ?? m.imageUrl),
              ...(liveFriends ?? []).map((f) => f.profile?.profilePictureUrl),
            ],
            24,
          );
          setMoments((prev) => {
            const byId = new Map<string, MomentItem>();
            for (const m of liveFeed.items) byId.set(m.momentUid, m);
            for (const m of prev) {
              if (!deletedIds.has(m.momentUid) && !byId.has(m.momentUid)) {
                byId.set(m.momentUid, m);
              }
            }
            const merged = Array.from(byId.values()).sort(
              (a, b) =>
                (toValidDate(b.createdAt)?.getTime() ?? 0) -
                (toValidDate(a.createdAt)?.getTime() ?? 0),
            );
            newestUidRef.current = merged[0]?.momentUid ?? null;
            return merged;
          });
          void saveCachedMoments(activeUid, liveFeed.items);
          if (!isWidgetContext) {
            void broadcastAppEvent<MomentsUpdatedEvent>("locket:moments-updated", {
              senderId: WINDOW_ID,
              moments: liveFeed.items.slice(0, WIDGET_IPC_MOMENT_LIMIT),
            });
          }
        }
        setLastSyncAt(new Date());
      } catch (err) {
        if (isMountedRef.current && accountSwitchGenRef.current === expectedGen) {
          setFeedError(err instanceof Error ? err.message : "Không thể đồng bộ bảng tin.");
        }
      } finally {
        if (isMountedRef.current && accountSwitchGenRef.current === expectedGen) {
          setFeedLoading(false);
        }
      }
    },
    [setKeyExhausted],
  );

  const configureApiKey = useCallback(
    async (input: string | DesktopFirebaseKeyConfig, alreadyPersisted = false) => {
      const cfg: DesktopFirebaseKeyConfig =
        typeof input === "string"
          ? alreadyPersisted
            ? { apiKey: input.trim(), platform: "ios" }
            : await saveDesktopFirebaseApiKey(input)
          : input;

      keyConfigRef.current = cfg;
      const sdk = buildFreshClient(cfg);
      clientRef.current = sdk;
      setClient(sdk);
      setApiKeyMasked(maskApiKey(cfg.apiKey));
    },
    [buildFreshClient],
  );

  const refreshSessionAndBootstrap = useCallback(
    async (broadcastAuth = false, forceFreshClient = false) => {
      const gen = ++accountSwitchGenRef.current;
      let sdk = clientRef.current;
      if (!sdk || forceFreshClient) {
        const keyCfg = keyConfigRef.current ?? (await resolveDesktopFirebaseKeyConfig());
        keyConfigRef.current = keyCfg;
        setApiKeyMasked(keyCfg?.apiKey ? maskApiKey(keyCfg.apiKey) : null);
        sdk = buildFreshClient(keyCfg, gen);
        clientRef.current = sdk;
        setClient(sdk);
      }

      const [session, vault] = await Promise.all([
        sdk.session.getSession(),
        listSavedAccounts().catch(() => ({ version: 1, activeUid: null, accounts: [] })),
      ]);
      if (!isMountedRef.current || accountSwitchGenRef.current !== gen) return;
      setSavedAccounts(vault.accounts);

      if (!session?.uid) {
        uidRef.current = null;
        resetAccountRuntimeState();
        setAuthStatus("unauthenticated");
        setUid(null);
        void updateTrayAccountTooltip(null);
        return;
      }

      const prevUid = uidRef.current;
      if (prevUid && prevUid !== session.uid) {
        resetAccountRuntimeState();
        window.dispatchEvent(
          new CustomEvent("locket:account-switched", { detail: { uid: session.uid } }),
        );
      }

      uidRef.current = session.uid;
      setAuthStatus("authenticated");
      setUid(session.uid);
      await hydrateAndSyncUser(sdk, session.uid, gen);
      if (broadcastAuth && accountSwitchGenRef.current === gen) {
        await broadcastAppEvent("locket:auth-changed", { uid: session.uid });
      }
    },
    [buildFreshClient, hydrateAndSyncUser, resetAccountRuntimeState],
  );

  const switchAccount = useCallback(
    async (targetUid: string) => {
      if (!targetUid || targetUid === uidRef.current || switchingAccount) return;
      setSwitchingAccount(true);
      try {
        await disconnectChatWs().catch(() => undefined);
        await switchActiveAccount(targetUid);
        resetAccountRuntimeState();
        window.dispatchEvent(
          new CustomEvent("locket:account-switched", { detail: { uid: targetUid } }),
        );
        await refreshSessionAndBootstrap(true, true);
      } finally {
        if (isMountedRef.current) {
          setSwitchingAccount(false);
        }
      }
    },
    [switchingAccount, resetAccountRuntimeState, refreshSessionAndBootstrap],
  );

  const removeAccount = useCallback(
    async (targetUid: string) => {
      if (!targetUid) return;
      const removingActive = targetUid === uidRef.current;
      setSwitchingAccount(true);
      try {
        if (removingActive) {
          await disconnectChatWs().catch(() => undefined);
        }
        await clearUserOfflineCache(targetUid).catch(() => undefined);
        const vault = await removeSavedAccount(targetUid);
        if (isMountedRef.current) {
          setSavedAccounts(vault.accounts);
        }
        if (removingActive) {
          resetAccountRuntimeState();
          window.dispatchEvent(
            new CustomEvent("locket:account-switched", { detail: { uid: vault.activeUid } }),
          );
          await refreshSessionAndBootstrap(true, true);
        }
      } finally {
        if (isMountedRef.current) {
          setSwitchingAccount(false);
        }
      }
    },
    [resetAccountRuntimeState, refreshSessionAndBootstrap],
  );

  useEffect(() => {
    void refreshSessionAndBootstrap(false);
  }, [refreshSessionAndBootstrap]);

  // Listen to cross-window updates (main window <-> floating widget <-> System Tray)
  useEffect(() => {
    let disposed = false;
    let unsubAuth: (() => void) | undefined;
    let unsubMoments: (() => void) | undefined;
    let unsubFriends: (() => void) | undefined;
    let unsubSettings: (() => void) | undefined;
    let unsubTrayLock: (() => void) | undefined;

    void subscribeAppEvent<{ uid: string | null }>("locket:auth-changed", (payload) => {
      if (payload.uid !== uidRef.current) {
        void refreshSessionAndBootstrap(false, true);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unsubAuth = fn;
    });

    void subscribeAppEvent<MomentsUpdatedEvent>("locket:moments-updated", (payload) => {
      if (payload?.senderId && payload.senderId === WINDOW_ID) {
        return;
      }
      if (Array.isArray(payload?.moments)) {
        const hydrated = payload.moments.map(hydrateMomentDates);
        if (payload.replace || hydrated.length === 0) {
          setMoments(hydrated);
          newestUidRef.current = hydrated[0]?.momentUid ?? null;
        } else {
          setMoments((prev) => {
            const byId = new Map<string, MomentItem>();
            for (const m of hydrated) byId.set(m.momentUid, m);
            for (const m of prev) {
              if (!byId.has(m.momentUid)) byId.set(m.momentUid, m);
            }
            const merged = Array.from(byId.values()).sort(
              (a, b) =>
                (toValidDate(b.createdAt)?.getTime() ?? 0) -
                (toValidDate(a.createdAt)?.getTime() ?? 0),
            );
            newestUidRef.current = merged[0]?.momentUid ?? null;
            return merged;
          });
        }
      }
    }).then((fn) => {
      if (disposed) fn();
      else unsubMoments = fn;
    });

    void subscribeAppEvent<FriendsUpdatedEvent>("locket:friends-updated", (payload) => {
      if (payload?.senderId && payload.senderId === WINDOW_ID) {
        return;
      }
      if (Array.isArray(payload?.friends)) {
        setFriends(payload.friends);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unsubFriends = fn;
    });

    void subscribeAppEvent<SettingsUpdatedEvent>("locket:settings-updated", (payload) => {
      if (!payload || typeof payload !== "object") return;
      if ("settings" in payload) {
        if (payload.senderId && payload.senderId === WINDOW_ID) return;
        setSettings((prev) => ({ ...prev, ...payload.settings }));
      } else {
        setSettings((prev) => ({ ...prev, ...payload }));
      }
    }).then((fn) => {
      if (disposed) fn();
      else unsubSettings = fn;
    });

    void subscribeAppEvent<boolean>("locket:widget-lock-toggled", (locked) => {
      if (typeof locked === "boolean") {
        updateSettings({ widgetLocked: locked });
      }
    }).then((fn) => {
      if (disposed) fn();
      else unsubTrayLock = fn;
    });

    return () => {
      disposed = true;
      unsubAuth?.();
      unsubMoments?.();
      unsubFriends?.();
      unsubSettings?.();
      unsubTrayLock?.();
    };
  }, [refreshSessionAndBootstrap, updateSettings]);

  const refreshProfile = useCallback(async () => {
    if (!client || !uid) return;
    const expectedGen = accountSwitchGenRef.current;
    const liveProfile = await client.user.getProfile(uid);
    if (!isMountedRef.current || accountSwitchGenRef.current !== expectedGen) return;
    setProfile(liveProfile);
    void saveCachedProfile(uid, liveProfile);
    void upsertSavedAccountProfile({
      uid,
      displayName: liveProfile.displayName,
      username: liveProfile.username,
      email: liveProfile.email ?? null,
      profilePictureUrl: liveProfile.profilePictureUrl ?? null,
    })
      .then((vault) => {
        if (isMountedRef.current) setSavedAccounts(vault.accounts);
      })
      .catch(() => undefined);
  }, [client, uid]);

  const refreshFeed = useCallback(
    async (friendUid?: string) => {
      if (!client || !uid) return;
      const expectedGen = accountSwitchGenRef.current;
      const key = friendUid ?? "__all__";
      const nextGen = (refreshGenByKeyRef.current.get(key) ?? 0) + 1;
      refreshGenByKeyRef.current.set(key, nextGen);

      setFeedLoading(true);
      setFeedError(null);
      try {
        const deletedIds =
          deletedMomentIdsRef.current ?? (await client.moments.getDeletedMomentIds());
        deletedMomentIdsRef.current = deletedIds;

        const res = await client.moments.getFeed({
          source: "auto",
          limit: 30,
          maxPages: 3,
          deletedMomentIds: deletedIds,
          ...(friendUid ? { friendUid } : {}),
        });
        if (
          !isMountedRef.current ||
          accountSwitchGenRef.current !== expectedGen ||
          refreshGenByKeyRef.current.get(key) !== nextGen
        ) {
          return;
        }
        cursorsByKeyRef.current.set(key, res.nextSyncToken);
        setKeyExhausted(key, res.exhausted);
        if (res.items.length > 0) {
          void warmMediaCacheForUrls(
            res.items.map((m) => m.thumbnailUrl ?? m.imageUrl),
            20,
          );
        }
        if (!friendUid) {
          setMoments((prev) => {
            const byId = new Map<string, MomentItem>();
            for (const m of res.items) byId.set(m.momentUid, m);
            for (const m of prev) {
              if (!deletedIds.has(m.momentUid) && !byId.has(m.momentUid)) {
                byId.set(m.momentUid, m);
              }
            }
            const merged = Array.from(byId.values()).sort(
              (a, b) =>
                (toValidDate(b.createdAt)?.getTime() ?? 0) -
                (toValidDate(a.createdAt)?.getTime() ?? 0),
            );
            newestUidRef.current = merged[0]?.momentUid ?? null;
            return merged;
          });
          void saveCachedMoments(uid, res.items);
          void broadcastAppEvent<MomentsUpdatedEvent>("locket:moments-updated", {
            senderId: WINDOW_ID,
            moments: res.items.slice(0, WIDGET_IPC_MOMENT_LIMIT),
          });
        } else {
          setMoments((prev) => {
            const byId = new Map<string, MomentItem>();
            for (const m of res.items) byId.set(m.momentUid, m);
            for (const m of prev) {
              if (!byId.has(m.momentUid)) byId.set(m.momentUid, m);
            }
            return Array.from(byId.values()).sort(
              (a, b) =>
                (toValidDate(b.createdAt)?.getTime() ?? 0) -
                (toValidDate(a.createdAt)?.getTime() ?? 0),
            );
          });
          void saveCachedMoments(uid, res.items);
          if (res.items.length > 0) {
            void broadcastAppEvent<MomentsUpdatedEvent>("locket:moments-updated", {
              senderId: WINDOW_ID,
              moments: res.items.slice(0, WIDGET_IPC_MOMENT_LIMIT),
            });
          }
        }
        setLastSyncAt(new Date());
      } catch (err) {
        if (
          isMountedRef.current &&
          accountSwitchGenRef.current === expectedGen &&
          refreshGenByKeyRef.current.get(key) === nextGen
        ) {
          setFeedError(err instanceof Error ? err.message : "Không thể làm mới bảng tin.");
        }
      } finally {
        if (
          isMountedRef.current &&
          accountSwitchGenRef.current === expectedGen &&
          refreshGenByKeyRef.current.get(key) === nextGen
        ) {
          setFeedLoading(false);
        }
      }
    },
    [client, uid, setKeyExhausted],
  );

  const loadMoreFeed = useCallback(
    async (friendUid?: string) => {
      const key = friendUid ?? "__all__";
      if (!client || !uid || feedLoadingMoreRef.current || exhaustedByKeyRef.current.get(key)) {
        return;
      }

      const expectedGen = accountSwitchGenRef.current;
      let cursor = cursorsByKeyRef.current.get(key) ?? null;
      if (!cursor) {
        const scoped = friendUid
          ? momentsRef.current.filter((m) => m.userUid === friendUid)
          : momentsRef.current;
        const oldest = scoped[scoped.length - 1];
        cursor = oldest?.createdAtIso ?? null;
      }
      if (!cursor) return;

      feedLoadingMoreRef.current = true;
      setFeedLoadingMore(true);
      setFeedError(null);
      try {
        const res = await client.moments.getFeed({
          source: "firestore",
          limit: 30,
          maxPages: 3,
          syncToken: cursor,
          ...(deletedMomentIdsRef.current ? { deletedMomentIds: deletedMomentIdsRef.current } : {}),
          ...(friendUid ? { friendUid } : {}),
        });
        if (!isMountedRef.current || accountSwitchGenRef.current !== expectedGen) return;
        cursorsByKeyRef.current.set(key, res.nextSyncToken);
        setKeyExhausted(key, res.exhausted || res.items.length === 0);
        if (res.items.length > 0) {
          setMoments((prev) => {
            const byId = new Map<string, MomentItem>();
            for (const m of prev) byId.set(m.momentUid, m);
            for (const m of res.items) byId.set(m.momentUid, m);
            return Array.from(byId.values()).sort(
              (a, b) =>
                (toValidDate(b.createdAt)?.getTime() ?? 0) -
                (toValidDate(a.createdAt)?.getTime() ?? 0),
            );
          });
          void saveCachedMoments(uid, res.items);
        }
      } catch (err) {
        if (isMountedRef.current && accountSwitchGenRef.current === expectedGen) {
          setFeedError(err instanceof Error ? err.message : "Không thể tải thêm bảng tin.");
        }
      } finally {
        feedLoadingMoreRef.current = false;
        if (isMountedRef.current) {
          setFeedLoadingMore(false);
        }
      }
    },
    [client, uid, setKeyExhausted],
  );

  const refreshFriends = useCallback(async () => {
    if (!client || !uid) return;
    const expectedGen = accountSwitchGenRef.current;
    const [liveFriends, liveRequests] = await Promise.all([
      client.friends.listFriends(),
      client.friends.listFriendRequests(),
    ]);
    if (!isMountedRef.current || accountSwitchGenRef.current !== expectedGen) return;
    setFriends(liveFriends);
    setFriendRequests(liveRequests);
    void saveCachedFriends(uid, liveFriends);
    void broadcastAppEvent<FriendsUpdatedEvent>("locket:friends-updated", {
      senderId: WINDOW_ID,
      friends: liveFriends,
    });
  }, [client, uid]);

  const syncAll = useCallback(async () => {
    window.dispatchEvent(new CustomEvent("locket:manual-sync"));
    await Promise.all([refreshFeed(), refreshFriends().catch(() => undefined)]);
  }, [refreshFeed, refreshFriends]);

  const prependPostedMoment = useCallback(
    async (moment: MomentItem) => {
      if (!uid) return;
      const hydrated: MomentItem =
        moment.author || !profile ? moment : { ...moment, author: profile };
      setMoments((prev) => {
        const next = [hydrated, ...prev.filter((m) => m.momentUid !== hydrated.momentUid)];
        newestUidRef.current = next[0]?.momentUid ?? null;
        void saveCachedMoments(uid, [hydrated]);
        void broadcastAppEvent<MomentsUpdatedEvent>("locket:moments-updated", {
          senderId: WINDOW_ID,
          moments: next.slice(0, WIDGET_IPC_MOMENT_LIMIT),
        });
        return next;
      });
    },
    [uid, profile],
  );

  const removeMomentLocally = useCallback(
    async (momentUid: string) => {
      setMoments((prev) => {
        const next = prev.filter((m) => m.momentUid !== momentUid);
        void broadcastAppEvent<MomentsUpdatedEvent>("locket:moments-updated", {
          senderId: WINDOW_ID,
          moments: next.slice(0, WIDGET_IPC_MOMENT_LIMIT),
          replace: true,
        });
        return next;
      });
      if (uid) {
        await deleteCachedMoment(uid, momentUid);
      }
    },
    [uid],
  );

  const purgePeerDataLocally = useCallback(
    async (targetUserUid: string) => {
      if (!targetUserUid) return;
      cursorsByKeyRef.current.delete(targetUserUid);
      exhaustedByKeyRef.current.delete(targetUserUid);
      setFriends((prev) => {
        const next = prev.filter((f) => f.uid !== targetUserUid);
        void broadcastAppEvent<FriendsUpdatedEvent>("locket:friends-updated", {
          senderId: WINDOW_ID,
          friends: next,
        });
        return next;
      });
      setMoments((prev) => {
        const next = prev.filter((m) => m.userUid !== targetUserUid);
        newestUidRef.current = next[0]?.momentUid ?? null;
        void broadcastAppEvent<MomentsUpdatedEvent>("locket:moments-updated", {
          senderId: WINDOW_ID,
          moments: next.slice(0, WIDGET_IPC_MOMENT_LIMIT),
          replace: true,
        });
        return next;
      });
      if (uid) {
        if (settings.widgetPinnedFriendByAccount[uid] === targetUserUid) {
          setWidgetPinnedFriend(null);
        }
        await purgePeerOfflineCache(uid, targetUserUid).catch(() => undefined);
      }
      window.dispatchEvent(
        new CustomEvent("locket:peer-purged", { detail: { peerUid: targetUserUid } }),
      );
    },
    [uid, settings.widgetPinnedFriendByAccount, setWidgetPinnedFriend],
  );

  const logout = useCallback(async () => {
    const prevUid = uidRef.current;
    if (!prevUid) {
      setAuthStatus("unauthenticated");
      return;
    }
    await removeAccount(prevUid);
  }, [removeAccount]);

  const clearCache = useCallback(async () => {
    await Promise.all([clearAllOfflineCache(), clearSmartMediaCache()]);
    setMoments([]);
    setFriends([]);
  }, []);

  // Apply chosen Obsidian Darkroom theme preset on the root element immediately.
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = settings.appTheme;
    }
  }, [settings.appTheme]);

  // Smart adaptive background sync: fast `getLatestMomentV2` + unread chat monitor + Rich Notifications.
  // Also auto-triggers delta sync when returning online or waking from sleep/idle (> 20s).
  useEffect(() => {
    const isWidgetInTauri = isTauriRuntime() && window.location.hash.startsWith("#/widget");
    if (
      isWidgetInTauri ||
      authStatus !== "authenticated" ||
      !client ||
      !uid ||
      settings.pollIntervalSec <= 0
    ) {
      return;
    }

    const expectedGen = accountSwitchGenRef.current;

    const runDeltaSync = async () => {
      if (
        pollInFlightRef.current ||
        accountSwitchGenRef.current !== expectedGen ||
        (typeof navigator !== "undefined" && !navigator.onLine)
      ) {
        return;
      }
      pollInFlightRef.current = true;
      try {
        const [latest, convs] = await Promise.all([
          client.moments
            .getFeed({
              source: "api",
              limit: 6,
              maxPages: 1,
              hydrateAuthors: true,
            })
            .catch(() => null),
          client.chat.listConversations(true).catch(() => null),
        ]);

        if (!isMountedRef.current || accountSwitchGenRef.current !== expectedGen) return;

        if (latest && latest.items.length > 0) {
          setLastSyncAt(new Date());
          if (newestUidRef.current !== null) {
            const freshItems = latest.items.filter((m) => !knownUidsRef.current.has(m.momentUid));
            if (freshItems.length > 0) {
              for (const fm of freshItems) {
                knownUidsRef.current.add(fm.momentUid);
              }
              const topFresh = freshItems[0];
              if (topFresh) {
                newestUidRef.current = topFresh.momentUid;
              }
              setMoments((prev) => {
                const byId = new Map<string, MomentItem>();
                for (const fm of freshItems) byId.set(fm.momentUid, fm);
                for (const m of prev) {
                  if (!byId.has(m.momentUid)) byId.set(m.momentUid, m);
                }
                const merged = Array.from(byId.values()).sort(
                  (a, b) =>
                    (toValidDate(b.createdAt)?.getTime() ?? 0) -
                    (toValidDate(a.createdAt)?.getTime() ?? 0),
                );
                void broadcastAppEvent<MomentsUpdatedEvent>("locket:moments-updated", {
                  senderId: WINDOW_ID,
                  moments: merged.slice(0, WIDGET_IPC_MOMENT_LIMIT),
                });
                return merged;
              });
              void saveCachedMoments(uid, freshItems);

              const peerFresh = freshItems.filter((m) => m.userUid !== uid);
              if (settings.notificationsEnabled && peerFresh.length > 0) {
                const firstPeer = peerFresh[0];
                if (firstPeer && peerFresh.length === 1) {
                  const who = firstPeer.author?.displayName ?? "Bạn bè";
                  const body = firstPeer.caption ? firstPeer.caption : "Vừa gửi một Locket mới!";
                  void sendDesktopNotification(`${who} trên Locket`, body, {
                    thumbnailUrl: firstPeer.thumbnailUrl ?? firstPeer.imageUrl ?? null,
                    avatarUrl: firstPeer.author?.profilePictureUrl ?? null,
                    targetTab: "feed",
                    peerUid: firstPeer.userUid,
                  });
                } else if (firstPeer) {
                  const names = Array.from(
                    new Set(peerFresh.map((m) => m.author?.displayName ?? "Bạn bè")),
                  )
                    .slice(0, 3)
                    .join(", ");
                  void sendDesktopNotification(
                    `${peerFresh.length} khoảnh khắc mới trên Locket`,
                    `Từ ${names}`,
                    {
                      thumbnailUrl: firstPeer.thumbnailUrl ?? firstPeer.imageUrl ?? null,
                      avatarUrl: firstPeer.author?.profilePictureUrl ?? null,
                      targetTab: "feed",
                      peerUid: firstPeer.userUid,
                    },
                  );
                }
              }
            }
          }
        }

        if (convs) {
          const nextUnread = countUnreadConversations(convs, uid);
          setUnreadChatCount((prev) => (prev === nextUnread ? prev : nextUnread));

          // Avoid redundant IndexedDB disk writes every poll tick when conversations haven't changed
          const convsFingerprint = `${uid}:${convs.length}:${convs
            .slice(0, 15)
            .map(
              (c) =>
                `${c.conversationId}:${c.isRead ? 1 : 0}:${c.unreadCount}:${getLatestMessageFingerprint(c) ?? ""}`,
            )
            .join("|")}`;
          if (convsFingerprint !== lastConvsFingerprintRef.current) {
            lastConvsFingerprintRef.current = convsFingerprint;
            void saveCachedConversations(uid, convs);
          }

          for (const c of convs) {
            const fp = getLatestMessageFingerprint(c);
            const hasUnread = !c.isRead || c.unreadCount > 0;
            if (
              hasUnread &&
              fp &&
              c.latestMessage.senderUid &&
              c.latestMessage.senderUid !== uid &&
              !notifiedChatMsgIdsRef.current.has(fp)
            ) {
              notifiedChatMsgIdsRef.current.add(fp);
              if (settings.notificationsEnabled) {
                const senderName = c.peerProfile?.displayName ?? "Tin nhắn mới";
                const textBody = c.latestMessage.text?.trim() || "Đã gửi một khoảnh khắc mới";
                void sendDesktopNotification(`${senderName} · Tin nhắn`, textBody, {
                  avatarUrl: c.peerProfile?.profilePictureUrl ?? null,
                  targetTab: "chat",
                  peerUid: c.peerUid ?? null,
                });
              }
            }
          }
        }
        // Lightweight multi-account background unread check (runs every 2nd delta tick for saved vault accounts)
        secondaryTickCountRef.current += 1;
        if (
          isTauriRuntime() &&
          settings.notificationsEnabled &&
          settings.multiAccountNotify &&
          savedAccounts.length > 1 &&
          keyConfigRef.current?.apiKey &&
          secondaryTickCountRef.current % 2 === 0
        ) {
          const keyCfg = keyConfigRef.current;
          const inactive = savedAccounts.filter((a) => a.uid !== uid).slice(0, 3);
          for (const acc of inactive) {
            try {
              const bgClient = new LocketClient({
                transport: new DesktopHttpTransport(),
                sessionStore: new BackgroundAccountSessionStore(acc.uid),
                firebaseApiKey: keyCfg.apiKey,
                firebaseAuthConfig:
                  keyCfg.platform === "android" && keyCfg.androidCertSha1
                    ? { platform: "android", androidCertSha1: keyCfg.androidCertSha1 }
                    : { platform: "ios" },
              });
              const bgConvs = await bgClient.chat.listConversations(true).catch(() => null);
              if (!bgConvs) continue;
              const accLabel = acc.displayName ?? acc.username ?? acc.uid.slice(0, 6);
              for (const bc of bgConvs) {
                const rawFp = getLatestMessageFingerprint(bc);
                const scopedFp = rawFp ? `${acc.uid}::${rawFp}` : null;
                const unread = !bc.isRead || bc.unreadCount > 0;
                if (
                  unread &&
                  scopedFp &&
                  bc.latestMessage.senderUid &&
                  bc.latestMessage.senderUid !== acc.uid &&
                  !notifiedChatMsgIdsRef.current.has(scopedFp)
                ) {
                  notifiedChatMsgIdsRef.current.add(scopedFp);
                  const peerName = bc.peerProfile?.displayName ?? "Tin nhắn mới";
                  const msgBody = bc.latestMessage.text?.trim() || "Đã gửi một khoảnh khắc mới";
                  void sendDesktopNotification(`[${accLabel}] ${peerName}`, msgBody, {
                    avatarUrl: bc.peerProfile?.profilePictureUrl ?? null,
                    targetTab: "chat",
                  });
                }
              }
            } catch {
              // Ignore transient errors on background secondary accounts
            }
          }
        }
      } catch {
        // Silent background retry on next interval
      } finally {
        pollInFlightRef.current = false;
      }
    };

    const intervalMs = settings.pollIntervalSec * 1000;
    const timer = window.setInterval(() => {
      void runDeltaSync();
    }, intervalMs);

    const onOnline = () => {
      void runDeltaSync();
    };
    const onVisibility = () => {
      if (document.hidden) {
        lastHiddenAtRef.current = Date.now();
      } else if (
        lastHiddenAtRef.current !== null &&
        Date.now() - lastHiddenAtRef.current >= WAKE_SYNC_THRESHOLD_MS
      ) {
        lastHiddenAtRef.current = null;
        void runDeltaSync();
      }
    };

    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [
    authStatus,
    client,
    uid,
    savedAccounts,
    settings.pollIntervalSec,
    settings.notificationsEnabled,
    settings.multiAccountNotify,
  ]);

  const value = useMemo<LocketContextValue>(
    () => ({
      client,
      hasApiKey: Boolean(apiKeyMasked),
      apiKeyMasked,
      configureApiKey,
      authStatus,
      uid,
      profile,
      savedAccounts,
      switchingAccount,
      addAccountOpen,
      setAddAccountOpen,
      friends,
      friendRequests,
      moments,
      unreadChatCount,
      reportChatConversations,
      feedLoading,
      feedLoadingMore,
      feedExhausted,
      feedError,
      isFeedExhausted,
      lastSyncAt,
      settings,
      updateSettings,
      setWidgetPinnedFriend,
      refreshSessionAndBootstrap,
      refreshSavedAccounts,
      switchAccount,
      removeAccount,
      refreshProfile,
      refreshFeed,
      loadMoreFeed,
      refreshFriends,
      syncAll,
      prependPostedMoment,
      removeMomentLocally,
      purgePeerDataLocally,
      logout,
      clearCache,
    }),
    [
      client,
      apiKeyMasked,
      configureApiKey,
      authStatus,
      uid,
      profile,
      savedAccounts,
      switchingAccount,
      addAccountOpen,
      friends,
      friendRequests,
      moments,
      unreadChatCount,
      reportChatConversations,
      feedLoading,
      feedLoadingMore,
      feedExhausted,
      feedError,
      isFeedExhausted,
      lastSyncAt,
      settings,
      updateSettings,
      setWidgetPinnedFriend,
      refreshSessionAndBootstrap,
      refreshSavedAccounts,
      switchAccount,
      removeAccount,
      refreshProfile,
      refreshFeed,
      loadMoreFeed,
      refreshFriends,
      syncAll,
      prependPostedMoment,
      removeMomentLocally,
      purgePeerDataLocally,
      logout,
      clearCache,
    ],
  );

  return <LocketContext.Provider value={value}>{children}</LocketContext.Provider>;
}

export function useLocket(): LocketContextValue {
  const ctx = useContext(LocketContext);
  if (!ctx) {
    throw new Error("useLocket must be used inside <LocketProvider>");
  }
  return ctx;
}
