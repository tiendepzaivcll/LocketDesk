import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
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

export type ToastVariant = "success" | "info" | "warning" | "error";

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  durationMs: number;
}

interface ToastContextValue {
  push: (message: string, variant?: ToastVariant, durationMs?: number) => void;
  success: (message: string, durationMs?: number) => void;
  info: (message: string, durationMs?: number) => void;
  warning: (message: string, durationMs?: number) => void;
  error: (message: string, durationMs?: number) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const MAX_TOASTS = 4;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (message: string, variant: ToastVariant = "info", durationMs = 3000) => {
      const trimmed = message.trim();
      if (!trimmed) return;
      const id = `kf-toast-${++seqRef.current}`;

      setItems((prev) => {
        // Deduplicate identical consecutive message so rapid clicks don't spam the stack.
        const deduped = prev.filter((t) => !(t.message === trimmed && t.variant === variant));
        const next = [...deduped, { id, message: trimmed, variant, durationMs }];
        if (next.length > MAX_TOASTS) {
          const evicted = next.slice(0, next.length - MAX_TOASTS);
          for (const item of evicted) {
            const oldTimer = timersRef.current.get(item.id);
            if (oldTimer !== undefined) {
              window.clearTimeout(oldTimer);
              timersRef.current.delete(item.id);
            }
          }
          return next.slice(-MAX_TOASTS);
        }
        return next;
      });

      const timer = window.setTimeout(() => {
        dismiss(id);
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      push,
      success: (msg, ms = 2800) => push(msg, "success", ms),
      info: (msg, ms = 3000) => push(msg, "info", ms),
      warning: (msg, ms = 3800) => push(msg, "warning", ms),
      error: (msg, ms = 4500) => push(msg, "error", ms),
      dismiss,
    }),
    [push, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      {items.length > 0 ? (
        <section
          aria-live="polite"
          aria-label="Thông báo nhanh"
          className="pointer-events-none fixed bottom-20 right-4 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 md:bottom-5 md:right-5"
        >
          {items.map((item) => {
            const styleByVariant: Record<ToastVariant, string> = {
              success:
                "border-emerald-400/35 bg-[var(--bg-floating)]/95 text-[var(--text-primary)]",
              info: "border-[var(--border-amber)] bg-[var(--bg-floating)]/95 text-[var(--text-primary)]",
              warning: "border-amber-400/45 bg-[var(--bg-floating)]/95 text-[var(--text-primary)]",
              error: "border-red-400/45 bg-[var(--bg-floating)]/95 text-[var(--text-primary)]",
            };
            const Icon =
              item.variant === "success"
                ? CheckCircle2
                : item.variant === "warning"
                  ? AlertTriangle
                  : item.variant === "error"
                    ? XCircle
                    : Info;
            const iconColor =
              item.variant === "success"
                ? "text-[var(--success)]"
                : item.variant === "warning"
                  ? "text-[var(--accent-amber)]"
                  : item.variant === "error"
                    ? "text-[var(--danger)]"
                    : "text-[var(--accent-amber)]";

            return (
              <div
                key={item.id}
                className={`kf-toast-in kf-floating pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs backdrop-blur-xl ${styleByVariant[item.variant]}`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
                <span className="min-w-0 flex-1 leading-relaxed text-[var(--text-primary)]">
                  {item.message}
                </span>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Đóng thông báo"
                  className="shrink-0 rounded-lg p-0.5 text-[var(--text-muted)] transition hover:bg-white/10 hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </section>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}
