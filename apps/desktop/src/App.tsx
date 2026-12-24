import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { AppErrorBoundary } from "./components/AppErrorBoundary.tsx";
import { AppShell, type AppTab, NAV_ITEMS } from "./components/AppShell.tsx";
import { CommandPalette, ShortcutsModal } from "./components/CommandPalette.tsx";
import { KeepframeLogo } from "./components/KeepframeLogo.tsx";
import { ToastProvider } from "./components/ToastProvider.tsx";
import { UpdateModal } from "./components/UpdateModal.tsx";
import { LocketProvider, useLocket } from "./lib/client-context.tsx";
import { isTauriRuntime, subscribeAppEvent, toggleDesktopWidget } from "./lib/runtime.ts";
import { UpdaterProvider } from "./lib/updater-context.tsx";
import { FeedView } from "./views/FeedView.tsx";
import { LoginView } from "./views/LoginView.tsx";

const RollcallView = lazy(() =>
  import("./views/RollcallView.tsx").then((m) => ({ default: m.RollcallView })),
);
const StudioView = lazy(() =>
  import("./views/StudioView.tsx").then((m) => ({ default: m.StudioView })),
);
const ChatView = lazy(() => import("./views/ChatView.tsx").then((m) => ({ default: m.ChatView })));
const FriendsView = lazy(() =>
  import("./views/FriendsView.tsx").then((m) => ({ default: m.FriendsView })),
);
const SettingsView = lazy(() =>
  import("./views/SettingsView.tsx").then((m) => ({ default: m.SettingsView })),
);
const WidgetView = lazy(() =>
  import("./views/WidgetView.tsx").then((m) => ({ default: m.WidgetView })),
);

const FALLBACK_KEYS = ["fb-1", "fb-2", "fb-3", "fb-4", "fb-5", "fb-6"];

function ViewFallback() {
  return (
    <div className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-3 p-5 sm:grid-cols-3">
      {FALLBACK_KEYS.map((key) => (
        <div
          key={key}
          className="kf-shimmer aspect-square rounded-2xl border border-[var(--border-hairline)]"
        />
      ))}
    </div>
  );
}

function BootSplash() {
  return (
    <div className="flex h-screen w-full flex-col items-center justify-center gap-4 bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="kf-aperture-pulse relative flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl">
        <KeepframeLogo className="h-11 w-11" />
      </div>
      <div className="text-center">
        <div className="font-display text-base font-bold tracking-tight">LocketDesk</div>
        <div className="mt-0.5 text-xs text-[var(--text-muted)]">Đang mở kho lưu trữ cục bộ...</div>
      </div>
    </div>
  );
}

function useHashIsWidget(): boolean {
  const [isWidget, setIsWidget] = useState(() => window.location.hash.startsWith("#/widget"));

  useEffect(() => {
    const sync = () => {
      const next = window.location.hash.startsWith("#/widget");
      setIsWidget(next);
      document.documentElement.classList.toggle("is-widget-route", next);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  return isWidget;
}

function DesktopRouter() {
  const isWidget = useHashIsWidget();
  const { authStatus, settings, addAccountOpen, setAddAccountOpen } = useLocket();
  const [activeTab, setActiveTab] = useState<AppTab>("feed");
  const [chatMounted, setChatMounted] = useState(false);
  const [feedFriendUid, setFeedFriendUid] = useState<string | null>(null);
  const [chatPeerUid, setChatPeerUid] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const widgetAutoOpenedRef = useRef(false);

  // Pause all continuous CSS GPU animations when the main window is unfocused, minimized, or hidden to tray
  useEffect(() => {
    if (isWidget) return;
    let trayHidden = false;
    const syncPaused = () => {
      const paused = trayHidden || document.hidden || !document.hasFocus();
      document.documentElement.classList.toggle("kf-anim-paused", paused);
    };
    const onBlur = () => document.documentElement.classList.add("kf-anim-paused");
    const onFocus = () => {
      trayHidden = false;
      syncPaused();
    };
    syncPaused();
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", syncPaused);

    let disposed = false;
    let unsubVis: (() => void) | undefined;
    void subscribeAppEvent<boolean>("app:main-visibility", (visible) => {
      trayHidden = !visible;
      syncPaused();
    }).then((fn) => {
      if (disposed) fn();
      else unsubVis = fn;
    });

    return () => {
      disposed = true;
      unsubVis?.();
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", syncPaused);
      document.documentElement.classList.remove("kf-anim-paused");
    };
  }, [isWidget]);

  // Mount ChatView lazily on first visit, then keep it warm across tab switches (0ms resume)
  useEffect(() => {
    if (activeTab === "chat" && !chatMounted) {
      setChatMounted(true);
    }
  }, [activeTab, chatMounted]);

  useEffect(() => {
    if (isWidget) return;
    let disposed = false;
    let unsub: (() => void) | undefined;
    void subscribeAppEvent<{ tab: AppTab; peerUid?: string | null }>(
      "locket:navigate-tab",
      (payload) => {
        if (payload?.tab) {
          if (payload.tab === "chat" && payload.peerUid) {
            setChatPeerUid(payload.peerUid);
            setChatMounted(true);
          } else if (payload.tab === "feed" && payload.peerUid) {
            setFeedFriendUid(payload.peerUid);
          } else if (payload.tab !== "feed") {
            setFeedFriendUid(null);
          }
          setActiveTab(payload.tab);
        }
      },
    ).then((fn) => {
      if (disposed) fn();
      else unsub = fn;
    });

    const onAccountSwitched = () => {
      setFeedFriendUid(null);
      setChatPeerUid(null);
    };
    window.addEventListener("locket:account-switched", onAccountSwitched);
    return () => {
      disposed = true;
      unsub?.();
      window.removeEventListener("locket:account-switched", onAccountSwitched);
    };
  }, [isWidget]);

  // Global desktop shortcuts: Ctrl+K (Command Palette), ? (Shortcuts), Alt+1..6 (Tabs)
  useEffect(() => {
    if (isWidget || authStatus !== "authenticated") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShortcutsOpen(false);
        setPaletteOpen((v) => !v);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditing = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable),
      );
      if (isEditing) return;

      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setPaletteOpen(false);
        setShortcutsOpen((v) => !v);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key >= "1" && e.key <= "6") {
        const targetNav = NAV_ITEMS[Number(e.key) - 1];
        if (targetNav) {
          e.preventDefault();
          if (targetNav.id !== "feed") setFeedFriendUid(null);
          setActiveTab(targetNav.id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isWidget, authStatus]);

  useEffect(() => {
    if (!addAccountOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAddAccountOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addAccountOpen, setAddAccountOpen]);

  useEffect(() => {
    if (
      !isWidget &&
      authStatus === "authenticated" &&
      settings.openWidgetOnStart &&
      isTauriRuntime() &&
      !widgetAutoOpenedRef.current
    ) {
      widgetAutoOpenedRef.current = true;
      void toggleDesktopWidget(true);
    }
  }, [isWidget, authStatus, settings.openWidgetOnStart]);

  if (isWidget) {
    return (
      <AppErrorBoundary variant="widget">
        <Suspense fallback={null}>
          <WidgetView />
        </Suspense>
      </AppErrorBoundary>
    );
  }

  if (authStatus === "booting") {
    return <BootSplash />;
  }

  if (authStatus === "unauthenticated") {
    return (
      <>
        <LoginView />
        <UpdateModal />
      </>
    );
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab !== "feed") setFeedFriendUid(null);
          setActiveTab(tab);
        }}
        onOpenCommandPalette={() => {
          setShortcutsOpen(false);
          setPaletteOpen(true);
        }}
        onOpenShortcuts={() => {
          setPaletteOpen(false);
          setShortcutsOpen(true);
        }}
      >
        {/* Keep-Alive FeedView: preserves scroll position, filter, and warm images across tab switches */}
        <div className={activeTab === "feed" ? "contents" : "hidden"}>
          <FeedView initialFriendUid={feedFriendUid} isActive={activeTab === "feed"} />
        </div>

        {/* Keep-Alive ChatView: mounts on first visit, preserves active thread & WebSocket state */}
        {chatMounted ? (
          <div className={activeTab === "chat" ? "contents" : "hidden"}>
            <Suspense fallback={<ViewFallback />}>
              <ChatView initialPeerUid={chatPeerUid} isActive={activeTab === "chat"} />
            </Suspense>
          </div>
        ) : null}

        <Suspense fallback={<ViewFallback />}>
          {activeTab === "rollcall" ? <RollcallView /> : null}
          {activeTab === "studio" ? <StudioView onPosted={() => setActiveTab("feed")} /> : null}
          {activeTab === "friends" ? (
            <FriendsView
              onOpenFeedForFriend={(friendUid) => {
                setFeedFriendUid(friendUid);
                setActiveTab("feed");
              }}
              onOpenChatWithFriend={(peerUid) => {
                setChatPeerUid(peerUid);
                setChatMounted(true);
                setActiveTab("chat");
              }}
            />
          ) : null}
          {activeTab === "settings" ? <SettingsView /> : null}
        </Suspense>
      </AppShell>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelectTab={(tab) => {
          if (tab !== "feed") setFeedFriendUid(null);
          setActiveTab(tab);
        }}
        onOpenFeedForFriend={(friendUid) => {
          setFeedFriendUid(friendUid);
          setActiveTab("feed");
        }}
        onOpenChatWithFriend={(peerUid) => {
          setChatPeerUid(peerUid);
          setChatMounted(true);
          setActiveTab("chat");
        }}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {addAccountOpen ? (
        <dialog
          open
          aria-label="Thêm tài khoản Locket"
          className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 bg-transparent p-4"
        >
          <button
            type="button"
            aria-label="Đóng cửa sổ thêm tài khoản"
            onClick={() => setAddAccountOpen(false)}
            className="fixed inset-0 bg-black/78 backdrop-blur-sm"
          />
          <div className="locket-modal-in relative z-10 w-full max-w-md">
            <LoginView
              variant="add-account"
              onCancel={() => setAddAccountOpen(false)}
              onSuccess={() => setAddAccountOpen(false)}
            />
          </div>
        </dialog>
      ) : null}

      <UpdateModal />
    </>
  );
}

export function App() {
  return (
    <AppErrorBoundary variant="main">
      <ToastProvider>
        <UpdaterProvider>
          <LocketProvider>
            <DesktopRouter />
          </LocketProvider>
        </UpdaterProvider>
      </ToastProvider>
    </AppErrorBoundary>
  );
}
