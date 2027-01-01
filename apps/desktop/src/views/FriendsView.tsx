import type { FriendRecommendation, FriendRecord, UserProfile } from "@keepframe/core";
import {
  Ban,
  Check,
  Copy,
  EyeOff,
  Link2,
  MessageCircle,
  Pin,
  Search,
  Sparkles,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { QrCodeSvg } from "../components/QrCodeSvg.tsx";
import { SmartMediaImage } from "../components/SmartMediaImage.tsx";
import {
  TetBlossomCorner,
  TetBlossomMark,
  TetCardConfetti,
} from "../components/TetDecorations.tsx";
import { useToast } from "../components/ToastProvider.tsx";
import { useLocket } from "../lib/client-context.tsx";
import { formatRelativeTimeVi, sanitizeTrustedMediaUrl, toValidDate } from "../lib/media-utils.ts";

interface FriendsViewProps {
  onOpenFeedForFriend: (uid: string) => void;
  onOpenChatWithFriend: (uid: string) => void;
}

type FriendsSubTab = "friends" | "requests" | "discover" | "blocked";

export function FriendsView({ onOpenFeedForFriend, onOpenChatWithFriend }: FriendsViewProps) {
  const {
    client,
    uid: activeUid,
    profile,
    friends,
    moments,
    friendRequests,
    settings,
    setWidgetPinnedFriend,
    refreshFeed,
    refreshFriends,
    purgePeerDataLocally,
  } = useLocket();
  const toast = useToast();
  const isTet = settings.appTheme === "tet";
  const [subTab, setSubTab] = useState<FriendsSubTab>("friends");
  const [sortMode, setSortMode] = useState<"recent" | "name">("recent");
  const [query, setQuery] = useState("");
  const [lookupUsername, setLookupUsername] = useState("");
  const [searchingUser, setSearchingUser] = useState(false);
  const [foundUser, setFoundUser] = useState<UserProfile | null>(null);
  const [foundStatus, setFoundStatus] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<FriendRecommendation[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recsNotice, setRecsNotice] = useState<string | null>(null);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [blockedUsers, setBlockedUsers] = useState<FriendRecord[]>([]);

  const pinnedWidgetFriendUid = activeUid
    ? (settings.widgetPinnedFriendByAccount[activeUid] ?? null)
    : null;

  // Map each friend UID to their latest cached moment (zero extra API calls)
  const latestMomentByFriend = useMemo(() => {
    const map = new Map<string, { thumb: string | null; ts: number; date: Date | null }>();
    for (const m of moments) {
      const d = toValidDate(m.createdAt);
      const ts = d?.getTime() ?? 0;
      const existing = map.get(m.userUid);
      if (!existing || ts > existing.ts) {
        map.set(m.userUid, {
          thumb: sanitizeTrustedMediaUrl(m.thumbnailUrl ?? m.imageUrl),
          ts,
          date: d,
        });
      }
    }
    return map;
  }, [moments]);

  const incomingCount = friendRequests.incoming.length;
  const requestsTotal = friendRequests.incoming.length + friendRequests.outgoing.length;

  const loadBlocked = useCallback(async () => {
    if (!client) return;
    try {
      const list = await client.friends.listBlockedUsers();
      setBlockedUsers(list);
    } catch {
      // Non-fatal
    }
  }, [client]);

  const loadRecommendations = useCallback(async () => {
    if (!client) return;
    setLoadingRecs(true);
    setRecsNotice(null);
    try {
      const recs = await client.friends.getFriendRecommendations();
      setRecommendations(recs);
    } catch (err) {
      setRecsNotice(
        err instanceof Error ? err.message : "Không thể tải gợi ý từ bạn chung lúc này.",
      );
    } finally {
      setLoadingRecs(false);
    }
  }, [client]);

  useEffect(() => {
    void loadBlocked();
  }, [loadBlocked]);

  useEffect(() => {
    if (subTab === "discover" && recommendations.length === 0) {
      void loadRecommendations();
    }
  }, [subTab, recommendations.length, loadRecommendations]);

  const filteredFriends = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? [...friends]
      : friends.filter((f) => {
          const name = f.profile?.displayName.toLowerCase() ?? "";
          const username = f.profile?.username?.toLowerCase() ?? "";
          return name.includes(q) || username.includes(q) || f.uid.toLowerCase().includes(q);
        });
    list.sort((a, b) => {
      if (sortMode === "recent") {
        const tsA = latestMomentByFriend.get(a.uid)?.ts ?? 0;
        const tsB = latestMomentByFriend.get(b.uid)?.ts ?? 0;
        if (tsA !== tsB) return tsB - tsA;
      }
      const nameA = a.profile?.displayName ?? a.uid;
      const nameB = b.profile?.displayName ?? b.uid;
      return nameA.localeCompare(nameB, "vi");
    });
    return list;
  }, [friends, query, sortMode, latestMomentByFriend]);

  async function handleLookupUsername(e: FormEvent) {
    e.preventDefault();
    if (!client || !lookupUsername.trim()) return;
    setFoundUser(null);
    setFoundStatus(null);
    setSearchingUser(true);
    try {
      const found = await client.user.getByUsername(lookupUsername.trim());
      setFoundUser(found);
      if (found.uid) {
        const st = await client.friends.getFriendshipStatus(found.uid).catch(() => null);
        setFoundStatus(st ?? found.friendshipStatus);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSearchingUser(false);
    }
  }

  async function handleCopyInviteLink() {
    if (!client) return;
    let link = profile?.username ? `https://locket.cam/${profile.username}` : "";
    if (!link) {
      const tok = inviteToken ?? (await client.friends.generateInviteToken().catch(() => null));
      if (tok) {
        setInviteToken(tok);
        link = `https://locket.camera/invites/${tok}`;
      }
    }
    if (!link) {
      toast.error("Không tìm thấy username hoặc invite token để tạo link mời.");
      return;
    }
    await navigator.clipboard.writeText(link);
    setCopiedLink(true);
    toast.success("Đã sao chép link mời kết bạn!");
    window.setTimeout(() => setCopiedLink(false), 2200);
  }

  async function runAction(uid: string, action: () => Promise<unknown>, okText: string) {
    setBusyUid(uid);
    try {
      await action();
      toast.success(okText);
      await Promise.all([refreshFriends(), loadBlocked()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUid(null);
    }
  }

  function handleTogglePinWidget(friendUid: string, friendName: string) {
    const next = pinnedWidgetFriendUid === friendUid ? null : friendUid;
    setWidgetPinnedFriend(next);
    if (next) {
      void refreshFeed(next);
      toast.success(`Đã ghim ${friendName} lên Desktop Widget!`);
    } else {
      toast.info("Đã bỏ ghim VIP trên Desktop Widget.");
    }
  }

  const personalInviteUrl = profile?.username
    ? `https://locket.cam/${profile.username}`
    : inviteToken
      ? `https://locket.camera/invites/${inviteToken}`
      : "";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
      {/* Sub-Tabs Strip (Zero horizontal overflow on narrow viewports) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 whitespace-nowrap">
        <button
          type="button"
          onClick={() => setSubTab("friends")}
          className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
            subTab === "friends"
              ? isTet
                ? "border-[var(--border-amber)] bg-[linear-gradient(180deg,#FFE28A_0%,#FFD166_100%)] text-[#1F060A] shadow-[0_4px_14px_rgba(255,209,102,0.22)]"
                : "border-[var(--border-amber)] bg-[var(--accent-amber)] text-[var(--accent-ink)]"
              : isTet
                ? "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-amber)] hover:text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>Bạn bè ({friends.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab("requests")}
          className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
            subTab === "requests"
              ? isTet
                ? "border-[var(--border-amber)] bg-[linear-gradient(180deg,#FFE28A_0%,#FFD166_100%)] text-[#1F060A] shadow-[0_4px_14px_rgba(255,209,102,0.22)]"
                : "border-[var(--border-amber)] bg-[var(--accent-amber)] text-[var(--accent-ink)]"
              : isTet
                ? "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-amber)] hover:text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>Lời mời ({requestsTotal})</span>
          {incomingCount > 0 ? (
            <span
              className={`rounded-full px-1.5 py-0.5 text-xs font-bold ${
                subTab === "requests"
                  ? "bg-black/20 text-[var(--accent-ink)]"
                  : "bg-[var(--accent-amber)] text-[var(--accent-ink)]"
              }`}
            >
              {incomingCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setSubTab("discover")}
          className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
            subTab === "discover"
              ? isTet
                ? "border-[var(--border-amber)] bg-[linear-gradient(180deg,#FFE28A_0%,#FFD166_100%)] text-[#1F060A] shadow-[0_4px_14px_rgba(255,209,102,0.22)]"
                : "border-[var(--border-amber)] bg-[var(--accent-amber)] text-[var(--accent-ink)]"
              : isTet
                ? "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-amber)] hover:text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Kết bạn & Gợi ý</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab("blocked")}
          className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
            subTab === "blocked"
              ? isTet
                ? "border-[var(--border-amber)] bg-[linear-gradient(180deg,#FFE28A_0%,#FFD166_100%)] text-[#1F060A] shadow-[0_4px_14px_rgba(255,209,102,0.22)]"
                : "border-[var(--border-amber)] bg-[var(--accent-amber)] text-[var(--accent-ink)]"
              : isTet
                ? "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-amber)] hover:text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Ban className="h-3.5 w-3.5" />
          <span>Đã chặn ({blockedUsers.length})</span>
        </button>
      </div>

      {/* TAB 1: Friends List */}
      {subTab === "friends" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className={`flex min-w-[220px] flex-1 items-center gap-2 rounded-2xl border bg-[var(--bg-surface)] px-4 py-2.5 ${
                isTet
                  ? "border-[var(--border-strong)] shadow-[inset_0_1px_0_rgba(255,236,185,0.12)]"
                  : "border-[var(--border-hairline)]"
              }`}
            >
              <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Tìm trong ${friends.length} bạn bè...`}
                className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>

            <div
              className={`inline-flex items-center rounded-xl border bg-[var(--bg-surface)] p-1 text-xs ${
                isTet ? "border-[var(--border-strong)]" : "border-[var(--border-hairline)]"
              }`}
            >
              <button
                type="button"
                onClick={() => setSortMode("recent")}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  sortMode === "recent"
                    ? isTet
                      ? "bg-[var(--accent-amber)] text-[var(--accent-ink)]"
                      : "bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Mới đăng
              </button>
              <button
                type="button"
                onClick={() => setSortMode("name")}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  sortMode === "name"
                    ? isTet
                      ? "bg-[var(--accent-amber)] text-[var(--accent-ink)]"
                      : "bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Tên A–Z
              </button>
            </div>
          </div>

          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredFriends.map((f) => {
              const latest = latestMomentByFriend.get(f.uid);
              const isPinned = pinnedWidgetFriendUid === f.uid;
              const friendName = f.profile?.displayName ?? f.uid;
              return (
                <div key={f.uid} className="relative">
                  {isTet && isPinned ? (
                    <TetCardConfetti
                      insetClass="inset-x-4 w-[calc(100%-32px)]"
                      svgHeight={4.6}
                      opacity={0.9}
                    />
                  ) : null}
                  <div
                    className={`kf-surface relative flex h-full flex-col justify-between gap-3 overflow-hidden rounded-2xl border p-4 transition ${
                      isPinned
                        ? isTet
                          ? "border-[var(--border-amber)] bg-[linear-gradient(145deg,rgba(255,209,102,0.15)_0%,rgba(43,7,15,0.96)_58%)] shadow-[0_0_24px_rgba(255,209,102,0.16),inset_0_1px_0_rgba(255,244,208,0.24)]"
                          : "border-[var(--border-amber)] bg-[var(--bg-panel)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    {isTet && isPinned ? <TetBlossomCorner /> : null}
                    <div className="relative z-10 flex items-center gap-3">
                      {sanitizeTrustedMediaUrl(f.profile?.profilePictureUrl) ? (
                        <img
                          src={sanitizeTrustedMediaUrl(f.profile?.profilePictureUrl) ?? ""}
                          alt={friendName}
                          referrerPolicy="no-referrer"
                          className="h-11 w-11 shrink-0 rounded-full border border-[var(--border-hairline)] object-cover"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-sm font-bold text-[var(--accent-amber)]">
                          {friendName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-display text-sm font-bold">
                            {friendName}
                          </span>
                          {isPinned ? (
                            <span className="shrink-0 rounded-full bg-[var(--accent-amber-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--accent-amber)]">
                              VIP
                            </span>
                          ) : null}
                        </div>
                        <div className="truncate text-xs text-[var(--text-muted)]">
                          {f.profile?.username ? `@${f.profile.username}` : f.uid.slice(0, 10)}
                          {latest?.date ? ` · ${formatRelativeTimeVi(latest.date)}` : ""}
                        </div>
                      </div>

                      {latest?.thumb ? (
                        <button
                          type="button"
                          onClick={() => onOpenFeedForFriend(f.uid)}
                          title="Xem khoảnh khắc gần nhất"
                          className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--border-strong)] transition hover:scale-105 hover:border-[var(--accent-amber)]"
                        >
                          <SmartMediaImage
                            src={latest.thumb}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ) : null}
                    </div>

                    <div className="relative z-10 flex items-center justify-between gap-1.5 border-t border-[var(--border-hairline)] pt-3">
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenFeedForFriend(f.uid)}
                          className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium transition hover:border-[var(--border-amber)]"
                        >
                          Xem Feed
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenChatWithFriend(f.uid)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-amber-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)]"
                        >
                          <MessageCircle className="h-3 w-3" />
                          <span>Nhắn tin</span>
                        </button>
                      </div>

                      <div className="flex gap-1">
                        <button
                          type="button"
                          title={
                            isPinned
                              ? "Bỏ ghim VIP trên Desktop Widget"
                              : "Ghim VIP lên Desktop Widget"
                          }
                          aria-label={isPinned ? "Bỏ ghim Widget" : "Ghim lên Widget"}
                          onClick={() => handleTogglePinWidget(f.uid, friendName)}
                          className={`rounded-lg p-1.5 transition ${
                            isPinned
                              ? "bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent-amber)]"
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Ẩn / Hiện khỏi bảng tin"
                          aria-label="Ẩn hoặc hiện bạn bè"
                          disabled={busyUid === f.uid || !client}
                          onClick={() =>
                            client &&
                            void runAction(
                              f.uid,
                              () => client.friends.toggleFriendHidden(f.uid),
                              "Đã đổi trạng thái ẩn/hiện bạn bè.",
                            )
                          }
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Xóa bạn"
                          aria-label="Xóa bạn"
                          disabled={busyUid === f.uid || !client}
                          onClick={() =>
                            client &&
                            void runAction(
                              f.uid,
                              async () => {
                                await client.friends.removeFriend(f.uid);
                                await purgePeerDataLocally(f.uid);
                              },
                              "Đã hủy kết bạn và dọn dữ liệu bộ đệm.",
                            )
                          }
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--danger)]"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Chặn"
                          aria-label="Chặn người dùng"
                          disabled={busyUid === f.uid || !client}
                          onClick={() =>
                            client &&
                            void runAction(
                              f.uid,
                              async () => {
                                await client.friends.blockUser(f.uid);
                                await purgePeerDataLocally(f.uid);
                              },
                              "Đã chặn người dùng và xóa khỏi bộ đệm.",
                            )
                          }
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--danger)]"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      ) : null}

      {/* TAB 2: Friend Requests (Incoming & Outgoing) */}
      {subTab === "requests" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <h2 className="font-display text-sm font-bold text-[var(--accent-amber)]">
              Lời mời đến ({friendRequests.incoming.length})
            </h2>
            {friendRequests.incoming.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Hiện chưa có lời mời kết bạn nào gửi đến bạn.
              </p>
            ) : (
              <div className="space-y-2">
                {friendRequests.incoming.map((req) => (
                  <div
                    key={req.uid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {sanitizeTrustedMediaUrl(req.profile?.profilePictureUrl) ? (
                        <img
                          src={sanitizeTrustedMediaUrl(req.profile?.profilePictureUrl) ?? ""}
                          alt={req.profile?.displayName ?? req.uid}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded-full object-cover"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-xs font-bold text-[var(--accent-amber)]">
                          {(req.profile?.displayName ?? "?").slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {req.profile?.displayName ?? req.uid}
                        </div>
                        <div className="truncate text-xs text-[var(--text-muted)]">
                          {req.profile?.username ? `@${req.profile.username}` : "Muốn kết bạn"}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        aria-label="Chấp nhận kết bạn"
                        disabled={busyUid === req.uid || !client}
                        onClick={() =>
                          client &&
                          void runAction(
                            req.uid,
                            () => client.friends.acceptFriendRequest(req.uid),
                            "Đã chấp nhận lời mời kết bạn!",
                          )
                        }
                        className="rounded-lg bg-[var(--accent-amber)] p-1.5 text-[var(--accent-ink)]"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Từ chối lời mời"
                        disabled={busyUid === req.uid || !client}
                        onClick={() =>
                          client &&
                          void runAction(
                            req.uid,
                            () => client.friends.deleteFriendRequest(req.uid, "incoming"),
                            "Đã từ chối lời mời.",
                          )
                        }
                        className="rounded-lg bg-[var(--bg-elevated)] p-1.5 text-[var(--danger)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <h2 className="font-display text-sm font-bold">
              Lời mời đã gửi ({friendRequests.outgoing.length})
            </h2>
            {friendRequests.outgoing.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Bạn chưa có lời mời kết bạn nào đang chờ phản hồi.
              </p>
            ) : (
              <div className="space-y-2">
                {friendRequests.outgoing.map((req) => (
                  <div
                    key={req.uid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">
                        {req.profile?.displayName ?? req.uid}
                      </div>
                      <div className="truncate text-xs text-[var(--text-muted)]">
                        {req.profile?.username ? `@${req.profile.username}` : "Đang chờ chấp nhận"}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyUid === req.uid || !client}
                      onClick={() =>
                        client &&
                        void runAction(
                          req.uid,
                          () => client.friends.deleteFriendRequest(req.uid, "outgoing"),
                          "Đã hủy lời mời đã gửi.",
                        )
                      }
                      className="shrink-0 rounded-lg border border-[var(--border-strong)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--danger)]"
                    >
                      Hủy lời mời
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* TAB 3: Discover — Username Search + Preview, Personal Invite Link, Mutual Recommendations */}
      {subTab === "discover" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Search by @username with profile preview before sending */}
            <section className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <h2 className="font-display text-sm font-bold text-[var(--accent-amber)]">
                Tìm & gửi lời mời kết bạn
              </h2>
              <form onSubmit={(e) => void handleLookupUsername(e)} className="flex gap-2">
                <input
                  type="text"
                  value={lookupUsername}
                  onChange={(e) => setLookupUsername(e.target.value)}
                  placeholder="Nhập @username bạn bè..."
                  className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={searchingUser || !lookupUsername.trim()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-amber)] px-3.5 py-2 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>{searchingUser ? "Đang tìm..." : "Tìm"}</span>
                </button>
              </form>

              {foundUser ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-amber)] bg-[var(--bg-canvas)] p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {sanitizeTrustedMediaUrl(foundUser.profilePictureUrl) ? (
                      <img
                        src={sanitizeTrustedMediaUrl(foundUser.profilePictureUrl) ?? ""}
                        alt={foundUser.displayName}
                        referrerPolicy="no-referrer"
                        className="h-11 w-11 shrink-0 rounded-full object-cover"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-sm font-bold text-[var(--accent-amber)]">
                        {foundUser.displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold">{foundUser.displayName}</div>
                      <div className="truncate text-xs text-[var(--text-muted)]">
                        {foundUser.username ? `@${foundUser.username}` : foundUser.uid} ·{" "}
                        {foundStatus ?? "Chưa kết bạn"}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {foundUser.username ? (
                      <button
                        type="button"
                        onClick={() => {
                          const url = `https://locket.cam/${foundUser.username}`;
                          void navigator.clipboard.writeText(url);
                          toast.success(`Đã sao chép link hồ sơ ${url}`);
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Chép link</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busyUid === foundUser.uid || foundStatus === "friends" || !client}
                      onClick={() =>
                        client &&
                        void runAction(
                          foundUser.uid,
                          () => client.friends.sendFriendRequest(foundUser.uid),
                          `Đã gửi lời mời kết bạn tới ${foundUser.displayName}!`,
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-amber)] px-3 py-1.5 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>{foundStatus === "friends" ? "Đã là bạn" : "Gửi kết bạn"}</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Personal Invite Link + Offline Scannable QR Card */}
            <div className="relative">
              {isTet ? (
                <TetCardConfetti
                  insetClass="inset-x-5 w-[calc(100%-40px)]"
                  svgHeight={6}
                  opacity={0.9}
                />
              ) : null}
              <section className="kf-surface relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4">
                {isTet ? <TetBlossomCorner /> : null}
                <div className="relative z-10 flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <h2 className="inline-flex items-center gap-1.5 font-display text-sm font-bold">
                      {isTet ? <TetBlossomMark className="h-3.5 w-3.5 text-[#ffe9b3]/80" /> : null}
                      <span>Mã QR &amp; Link mời kết bạn cá nhân</span>
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      Đưa mã QR cho bạn bè quét bằng camera điện thoại hoặc sao chép link gửi trực
                      tiếp để thêm bạn trên Locket.
                    </p>
                  </div>
                  {personalInviteUrl ? (
                    <QrCodeSvg value={personalInviteUrl} size={92} className="shrink-0" />
                  ) : null}
                </div>
                <div className="relative z-10 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <Link2 className="h-4 w-4 shrink-0 text-[var(--accent-amber)]" />
                    <span className="truncate font-mono-code">
                      {personalInviteUrl || "Tạo link mời kết bạn Locket"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyInviteLink()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent-amber)] px-3 py-1.5 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{copiedLink ? "Đã chép!" : "Sao chép"}</span>
                  </button>
                </div>
              </section>
            </div>
          </div>

          {/* Friend Recommendations */}
          <section className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold">
                Gợi ý từ bạn chung ({recommendations.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadRecommendations()}
                disabled={loadingRecs}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-medium hover:border-[var(--border-amber)]"
              >
                {loadingRecs ? "Đang tải..." : "Làm mới"}
              </button>
            </div>

            {recsNotice ? (
              <p className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                {recsNotice}
              </p>
            ) : recommendations.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {loadingRecs ? "Đang tìm gợi ý bạn bè..." : "Chưa có gợi ý bạn chung mới lúc này."}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {recommendations.map((rec) => {
                  const name = rec.profile?.displayName ?? rec.uid.slice(0, 8);
                  return (
                    <div
                      key={rec.uid}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {sanitizeTrustedMediaUrl(rec.profile?.profilePictureUrl) ? (
                          <img
                            src={sanitizeTrustedMediaUrl(rec.profile?.profilePictureUrl) ?? ""}
                            alt={name}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 shrink-0 rounded-full object-cover"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-xs font-bold text-[var(--accent-amber)]">
                            {name.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{name}</div>
                          <div className="truncate text-xs text-[var(--text-muted)]">
                            {rec.profile?.username ? `@${rec.profile.username} · ` : ""}
                            {rec.mutualFriendCount} bạn chung
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyUid === rec.uid || !client}
                        onClick={() =>
                          client &&
                          void runAction(
                            rec.uid,
                            () => client.friends.sendFriendRequest(rec.uid),
                            `Đã gửi lời mời kết bạn tới ${name}!`,
                          )
                        }
                        className="shrink-0 rounded-lg bg-[var(--accent-amber)] px-2.5 py-1.5 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
                      >
                        Kết bạn
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* TAB 4: Blocked Users */}
      {subTab === "blocked" ? (
        <section className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h2 className="font-display text-sm font-bold">
            Người dùng đã chặn ({blockedUsers.length})
          </h2>
          {blockedUsers.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)]">Bạn chưa chặn người dùng nào.</div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {blockedUsers.map((u) => (
                <div
                  key={u.uid}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">
                      {u.profile?.displayName ?? u.uid}
                    </div>
                    <div className="truncate text-xs text-[var(--text-muted)]">
                      {u.profile?.username ? `@${u.profile.username}` : u.uid}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyUid === u.uid || !client}
                    onClick={() =>
                      client &&
                      void runAction(
                        u.uid,
                        () => client.friends.unblockUser(u.uid),
                        "Đã bỏ chặn người dùng.",
                      )
                    }
                    className="shrink-0 rounded-lg border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-amber)] disabled:opacity-50"
                  >
                    Bỏ chặn
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
