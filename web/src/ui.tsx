import { useCallback, useEffect, useRef, useState, type DependencyList, type ReactNode } from "react";
import { ApiError } from "./api";
import { statusLabel } from "./messages";
import { useLang } from "./i18n";
import type { NoticeData, NoticeDetails } from "./types";

interface LoadState<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
}

/** Load data from the API and keep loading/error state honest. */
export function useLoad<T>(loader: () => Promise<T>, deps: DependencyList): LoadState<T> & { reload: () => void } {
  const [state, setState] = useState<LoadState<T>>({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const reload = useCallback(() => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    loader().then(
      (data) => mine === seq.current && setState({ data, error: null, loading: false }),
      (error: unknown) => mine === seq.current && setState({ data: null, error, loading: false }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

/** Run a user-triggered call: disables the button while running and reports the real outcome. */
export function useAction(): {
  busy: boolean;
  notice: NoticeData | null;
  setNotice: (notice: NoticeData | null) => void;
  run: <T>(fn: () => Promise<T>, success?: string | ((result: T) => string)) => Promise<T | undefined>;
} {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<NoticeData | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>, success?: string | ((result: T) => string)): Promise<T | undefined> => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await fn();
      if (success) setNotice({ kind: "ok", text: typeof success === "function" ? success(result) : success });
      return result;
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error), code: error instanceof ApiError ? error.code : undefined, details: error instanceof ApiError ? (error.details as NoticeDetails | null) : null });
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, notice, setNotice, run };
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

export function Notice({ notice, onClose }: { notice: NoticeData | null; onClose?: () => void }): ReactNode {
  const { t } = useLang();
  if (!notice) return null;
  const details = notice.details?.errors ?? null;
  return (
    <div className={`notice notice-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      <p>{notice.text}</p>
      {notice.kind === "error" && notice.code === "STEP_UP_REQUIRED" ? (
        <p>
          <a href="#/security">{t("security.stepUpGo")}</a>
        </p>
      ) : null}
      {details ? (
        <ul>
          {details.slice(0, 8).map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      ) : null}
      {onClose ? (
        <button type="button" className="link" onClick={onClose}>
          {t("common.dismiss")}
        </button>
      ) : null}
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry?: () => void }): ReactNode {
  const { t } = useLang();
  const needsStepUp = error instanceof ApiError && error.code === "STEP_UP_REQUIRED";
  return (
    <div className="notice notice-error" role="alert">
      <p>{errorText(error)}</p>
      {needsStepUp ? (
        <p>
          <a href="#/security">{t("security.stepUpGo")}</a>
        </p>
      ) : null}
      {onRetry ? (
        <button type="button" className="link" onClick={onRetry}>
          {t("common.retry")}
        </button>
      ) : null}
    </div>
  );
}

export function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id: string }): ReactNode {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function Status({ value }: { value: string }): ReactNode {
  const tone = {
    delivered: "pass",
    open: "neutral",
    closed: "quiet",
    executed: "progress",
    submitted: "progress",
    draft: "quiet",
    halted: "block",
    failed: "block",
    cancelled: "quiet",
  }[value] ?? "neutral";
  return <span className={`status status-${tone}`}>{statusLabel(value)}</span>;
}

export function SyntheticTag(): ReactNode {
  const { t } = useLang();
  return (
    <span className="synthetic" title={t("common.syntheticTitle")}>
      {t("common.synthetic")}
    </span>
  );
}

/** A hash or key ID, shortened for reading, full value on hover and for copying. */
export function Hash({ value, length = 12 }: { value: string | null | undefined; length?: number }): ReactNode {
  if (!value) return <span className="hash">—</span>;
  return (
    <code className="hash" title={value}>
      {value.length > length + 2 ? `${value.slice(0, length)}…` : value}
    </code>
  );
}

export function Empty({ children }: { children: ReactNode }): ReactNode {
  return <p className="empty">{children}</p>;
}

/**
 * The console's loading affordance (walkthrough fix, 2026-12-30): a
 * visible spinner beside the label, announced politely. Lists and detail
 * pages previously sat on a bare "Loading…" line for seconds with no
 * sign that work was in progress.
 */
export function Loading({ label }: { label: string }): ReactNode {
  return (
    <p className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </p>
  );
}

export interface Tab {
  id: string;
  label: string;
  count?: number;
}

export function Tabs({ tabs, current, onChange }: { tabs: Tab[]; current: string; onChange: (id: string) => void }): ReactNode {
  // ARIA tabs pattern: roving tabindex (only the selected tab is in the tab
  // order) and arrow keys move between tabs. Panels are rendered by the caller
  // with role="tabpanel", id={`panel-${id}`} and aria-labelledby={`tab-${id}`}.
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: React.KeyboardEvent, index: number): void => {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next === null) return;
    e.preventDefault();
    onChange(tabs[next]!.id);
    refs.current[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={current === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={current === t.id ? 0 : -1}
          className={current === t.id ? "tab tab-current" : "tab"}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          {t.label}
          {t.count !== undefined ? <span className="count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
