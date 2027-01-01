import { AlertTriangle, RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface AppErrorBoundaryProps {
  children: ReactNode;
  variant?: "main" | "widget";
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public override state: AppErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[Keepframe] UI ErrorBoundary caught render error:", error, info.componentStack);
  }

  private handleRecover = () => {
    this.setState({ error: null });
  };

  public override render() {
    const { error } = this.state;
    const { children, variant = "main" } = this.props;

    if (!error) {
      return children;
    }

    if (variant === "widget") {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-transparent p-1.5 select-none">
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-[var(--radius-widget)] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 text-center shadow-2xl">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <div className="font-display text-xs font-bold text-[var(--text-primary)]">
                Widget vừa tự phục hồi
              </div>
              <p className="line-clamp-2 text-[11px] text-[var(--text-muted)]">
                {error.message || "Lỗi hiển thị tạm thời"}
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleRecover}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-amber)] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)]"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Khôi phục Widget</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-base font-bold text-[var(--text-primary)]">
              Đã xảy ra lỗi hiển thị
            </h1>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {error.message || "Một thành phần giao diện vừa gặp sự cố tạm thời."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRecover}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-amber)] px-4 py-2 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Khôi phục giao diện</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
