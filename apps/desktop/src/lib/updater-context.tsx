import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  type UpdateApplyResult,
  type UpdateCheckResult,
  type UpdateProgressPayload,
  checkForAppUpdate,
  downloadAndApplyUpdate,
  isTauriRuntime,
  openUpdatesCacheFolder,
  subscribeAppEvent,
} from "./runtime.ts";

const SKIPPED_VERSION_KEY = "keepframe_skipped_update_version";

interface UpdaterContextValue {
  updateInfo: UpdateCheckResult | null;
  checking: boolean;
  applying: boolean;
  progress: UpdateProgressPayload | null;
  applyResult: UpdateApplyResult | null;
  error: string | null;
  modalOpen: boolean;
  hasVisibleUpdate: boolean;
  setModalOpen: (open: boolean) => void;
  checkNow: (openModalIfFound?: boolean) => Promise<UpdateCheckResult | null>;
  applyNow: () => Promise<void>;
  skipCurrentUpdate: () => void;
  openUpdatesFolder: () => Promise<void>;
}

const UpdaterContext = createContext<UpdaterContextValue | null>(null);

export function UpdaterProvider({ children }: { children: ReactNode }) {
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState<UpdateProgressPayload | null>(null);
  const [applyResult, setApplyResult] = useState<UpdateApplyResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [skippedVersion, setSkippedVersion] = useState<string | null>(() => {
    try {
      return localStorage.getItem(SKIPPED_VERSION_KEY);
    } catch {
      return null;
    }
  });

  const checkNow = useCallback(async (openModal = false): Promise<UpdateCheckResult | null> => {
    setChecking(true);
    setError(null);
    try {
      const res = await checkForAppUpdate();
      setUpdateInfo(res);
      if (openModal) {
        setModalOpen(true);
      }
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      if (openModal) {
        setModalOpen(true);
      }
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  const applyNow = useCallback(async () => {
    setApplying(true);
    setError(null);
    setApplyResult(null);
    setProgress({
      stage: "checking",
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      detail: "Đang chuẩn bị tải gói cập nhật và SHA256SUMS.txt...",
    });
    try {
      const result = await downloadAndApplyUpdate();
      setApplyResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  }, []);

  const skipCurrentUpdate = useCallback(() => {
    if (updateInfo?.latestVersion) {
      try {
        localStorage.setItem(SKIPPED_VERSION_KEY, updateInfo.latestVersion);
      } catch {
        // ignore
      }
      setSkippedVersion(updateInfo.latestVersion);
    }
    setModalOpen(false);
  }, [updateInfo?.latestVersion]);

  const openUpdatesFolder = useCallback(async () => {
    await openUpdatesCacheFolder();
  }, []);

  // Silent background check 8 seconds after launch (main window only, native Tauri only)
  useEffect(() => {
    const isWidget = window.location.hash.startsWith("#/widget");
    if (isWidget || !isTauriRuntime()) return;
    const timer = window.setTimeout(() => {
      void checkNow(false);
    }, 8_000);
    return () => window.clearTimeout(timer);
  }, [checkNow]);

  // Subscribe to Rust updater progress & System Tray "Kiểm tra cập nhật..."
  useEffect(() => {
    const isWidget = window.location.hash.startsWith("#/widget");
    if (isWidget) return;
    let disposed = false;
    let unsubProgress: (() => void) | undefined;
    let unsubTrayCheck: (() => void) | undefined;

    void subscribeAppEvent<UpdateProgressPayload>("updater:progress", (payload) => {
      setProgress(payload);
    }).then((fn) => {
      if (disposed) fn();
      else unsubProgress = fn;
    });

    void subscribeAppEvent<boolean>("app:check-updates", () => {
      setModalOpen(true);
      void checkNow(true);
    }).then((fn) => {
      if (disposed) fn();
      else unsubTrayCheck = fn;
    });

    return () => {
      disposed = true;
      unsubProgress?.();
      unsubTrayCheck?.();
    };
  }, [checkNow]);

  const hasVisibleUpdate = Boolean(
    updateInfo?.hasUpdate && updateInfo.latestVersion !== skippedVersion,
  );

  const value = useMemo<UpdaterContextValue>(
    () => ({
      updateInfo,
      checking,
      applying,
      progress,
      applyResult,
      error,
      modalOpen,
      hasVisibleUpdate,
      setModalOpen,
      checkNow,
      applyNow,
      skipCurrentUpdate,
      openUpdatesFolder,
    }),
    [
      updateInfo,
      checking,
      applying,
      progress,
      applyResult,
      error,
      modalOpen,
      hasVisibleUpdate,
      checkNow,
      applyNow,
      skipCurrentUpdate,
      openUpdatesFolder,
    ],
  );

  return <UpdaterContext.Provider value={value}>{children}</UpdaterContext.Provider>;
}

export function useAppUpdater(): UpdaterContextValue {
  const ctx = useContext(UpdaterContext);
  if (!ctx) {
    throw new Error("useAppUpdater must be used inside <UpdaterProvider>");
  }
  return ctx;
}
