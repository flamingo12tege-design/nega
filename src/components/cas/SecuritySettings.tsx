import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  ShieldCheck,
  KeyRound,
  X,
  Eye,
  EyeOff,
  Check,
  Trash2,
  Loader2,
  LockKeyhole,
  HelpCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useWithdrawalSecurityStatus } from "@/lib/queries";

const missingRpc = (message: string) =>
  /could not find the function|does not exist|not found/i.test(message);

type SecurityStatus = {
  hasPassword: boolean | null;
  hasKeywords: boolean | null;
  unavailable: boolean;
};

/** Cached withdrawal password and recovery keyword status for the signed-in member. */
export function useWithdrawalPasswordStatus() {
  const query = useWithdrawalSecurityStatus();
  const status: SecurityStatus = query.isLoading
    ? { hasPassword: null, hasKeywords: null, unavailable: false }
    : {
        hasPassword: query.data?.hasPassword ?? false,
        hasKeywords: query.data?.hasKeywords ?? false,
        unavailable: query.data?.unavailable ?? false,
      };

  return {
    ...status,
    refresh: async () => {
      await query.refetch();
    },
  };
}

/**
 * Profile -> Security Settings.
 * Withdrawal password is optional. Members can add 2-3 recovery keywords that
 * reset the withdrawal password if it is forgotten.
 */
export function SecuritySettings({
  open,
  onClose,
  hasPassword,
  hasKeywords,
  unavailable = false,
  refresh,
}: {
  open: boolean;
  onClose: () => void;
  hasPassword: boolean | null;
  hasKeywords: boolean | null;
  unavailable?: boolean;
  refresh: () => Promise<void>;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [keywords, setKeywords] = useState(["", "", ""]);
  const [keywordsDirty, setKeywordsDirty] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [recoverKeywords, setRecoverKeywords] = useState(["", "", ""]);
  const [recoverNext, setRecoverNext] = useState("");
  const [recoverConfirm, setRecoverConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  // Portals only exist in the browser, so wait until after hydration.
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      setCurrent("");
      setNext("");
      setConfirm("");
      setKeywords(["", "", ""]);
      setKeywordsDirty(false);
      setRecovering(false);
      setRecoverKeywords(["", "", ""]);
      setRecoverNext("");
      setRecoverConfirm("");
      setShow(false);
    }
  }, [open]);

  if (!open) return null;
  if (!mounted) return null;

  const enabled = hasPassword === true;
  const keywordsOn = hasKeywords === true;

  const keywordValues = (values: string[]) =>
    values.map((k) => k.trim()).filter(Boolean);

  const save = async () => {
    if (busy) return;
    const supplied = keywordValues(keywords);
    if (supplied.length === 1) {
      toast.error("Use at least 2 keywords, or leave them empty");
      return;
    }
    if (next && next.length < 4) {
      toast.error("Use a password of at least 4 characters");
      return;
    }
    if (next && next !== confirm) {
      toast.error("Passwords do not match");
      return;
    }

    setBusy(true);
    const { error } = await supabase.rpc("set_withdrawal_security", {
      p_password: next ? next : null,
      p_current_password: enabled ? current : null,
      // null means "keep the existing keywords" in the SQL function.
      p_keywords: keywordsDirty ? keywords : null,
    });
    setBusy(false);

    if (error) {
      toast.error(
        missingRpc(error.message)
          ? "Security settings are not available yet"
          : "Could not save security settings",
        {
          description: missingRpc(error.message)
            ? "Run WITHDRAWAL_SECURITY_UPDATE.sql in Supabase."
            : error.message,
        },
      );
      return;
    }

    setCurrent("");
    setNext("");
    setConfirm("");
    setKeywords(["", "", ""]);
    setKeywordsDirty(false);
    await refresh();
    toast.success("Security settings saved", {
      description: enabled
        ? "Your withdrawal password and keywords are up to date."
        : "Your optional recovery keywords are saved.",
    });
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_withdrawal_security", {
      p_password: "",
      p_current_password: current,
      p_keywords: null,
    });
    setBusy(false);
    if (error) {
      toast.error("Could not remove the password", {
        description: error.message,
      });
      return;
    }
    setCurrent("");
    await refresh();
    toast.success("Withdrawal password removed", {
      description: "Your keywords were kept.",
    });
  };

  const clearKeywords = async () => {
    if (busy) return;
    setBusy(true);
    // An empty array explicitly clears keywords; null would keep them.
    const { error } = await supabase.rpc("set_withdrawal_security", {
      p_password: null,
      p_current_password: null,
      p_keywords: [],
    });
    setBusy(false);
    if (error) {
      toast.error("Could not clear recovery keywords", {
        description: error.message,
      });
      return;
    }
    setKeywords(["", "", ""]);
    setKeywordsDirty(false);
    await refresh();
    toast.success("Recovery keywords cleared");
  };

  const recover = async () => {
    if (busy) return;
    const supplied = keywordValues(recoverKeywords);
    if (supplied.length < 2) {
      toast.error("Enter at least 2 recovery keywords");
      return;
    }
    if (recoverNext.length < 4) {
      toast.error("Use a password of at least 4 characters");
      return;
    }
    if (recoverNext !== recoverConfirm) {
      toast.error("Passwords do not match");
      return;
    }

    setBusy(true);
    const { error } = await supabase.rpc("recover_withdrawal_password", {
      p_keywords: recoverKeywords,
      p_new_password: recoverNext,
    });
    setBusy(false);
    if (error) {
      toast.error("Could not reset the password", {
        description: error.message,
      });
      return;
    }
    setRecovering(false);
    setRecoverKeywords(["", "", ""]);
    setRecoverNext("");
    setRecoverConfirm("");
    await refresh();
    toast.success("Withdrawal password reset", {
      description: "You can now use your new password.",
    });
  };

  const fieldClass =
    "w-full rounded-xl border border-border bg-surface px-4 py-3 text-sm outline-none transition-all duration-200 focus:border-accent focus:ring-2 focus:ring-accent/15";

  const passwordField = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    placeholder: string,
  ) => (
    <label className="block">
      <span className="text-xs font-semibold text-primary">{label}</span>
      <span className="mt-1.5 flex items-center rounded-xl border border-border bg-surface transition-all duration-200 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent px-4 py-3 text-sm outline-none placeholder:text-muted-foreground/70"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Hide passwords" : "Show passwords"}
          className="px-3.5 text-muted-foreground transition-colors hover:text-primary"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </span>
    </label>
  );

  const keywordFields = (
    values: string[],
    onChange: (index: number, value: string) => void,
  ) => (
    <div className="grid gap-2">
      {[0, 1, 2].map((i) => (
        <input
          key={i}
          value={values[i] ?? ""}
          onChange={(e) => onChange(i, e.target.value)}
          placeholder={`Keyword ${i + 1}${i === 2 ? " (optional)" : ""}`}
          className={fieldClass}
        />
      ))}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-5">
      <button
        type="button"
        aria-label="Close security settings"
        onClick={onClose}
        className="absolute inset-0 h-full w-full bg-primary/50 backdrop-blur-sm"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-title"
        className="rise relative max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-[28px] bg-card shadow-lift sm:max-w-md sm:rounded-[28px]"
      >
        <div className="flex items-start gap-3 border-b border-border px-5 pb-4 pt-5">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-accent">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="security-title"
              className="text-lg font-extrabold tracking-tight text-primary"
            >
              Security settings
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Both the password and keywords are optional.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="press grid h-9 w-9 shrink-0 place-items-center rounded-full bg-secondary text-primary transition-colors hover:bg-secondary/70"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 py-5">
          <div className="space-y-2.5">
            <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-secondary text-primary">
                <KeyRound className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-primary">
                  Withdrawal password
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {hasPassword === null
                    ? "Checking…"
                    : enabled
                      ? "Required for withdrawals"
                      : "Optional — not set"}
                </span>
              </span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${
                  enabled
                    ? "bg-tint-green text-success"
                    : "bg-secondary text-muted-foreground"
                }`}
              >
                {enabled ? "On" : "Off"}
              </span>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-secondary text-primary">
                <LockKeyhole className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-primary">
                  Recovery keywords
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {hasKeywords === null
                    ? "Checking…"
                    : keywordsOn
                      ? "Set — can reset your password"
                      : "Optional — not set"}
                </span>
              </span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${
                  keywordsOn
                    ? "bg-tint-green text-success"
                    : "bg-secondary text-muted-foreground"
                }`}
              >
                {keywordsOn ? "On" : "Off"}
              </span>
            </div>
          </div>

          {!recovering && enabled && (
            <div className="space-y-3">
              {passwordField(
                "Current withdrawal password",
                current,
                setCurrent,
                "Current password",
              )}
            </div>
          )}

          {!recovering && (
            <>
              <div className="space-y-3">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
                  Withdrawal password{" "}
                  <span className="font-semibold normal-case tracking-normal">
                    (optional)
                  </span>
                </p>
                {passwordField(
                  enabled
                    ? "New withdrawal password"
                    : "Create withdrawal password",
                  next,
                  setNext,
                  "Leave empty to keep it off",
                )}
                {passwordField(
                  "Confirm password",
                  confirm,
                  setConfirm,
                  "Repeat the password",
                )}
              </div>

              <div className="space-y-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
                  Recovery keywords{" "}
                  <span className="font-semibold normal-case tracking-normal">
                    (2 or 3, optional)
                  </span>
                </p>
                {keywordFields(keywords, (i, value) => {
                  setKeywordsDirty(true);
                  setKeywords((prev) =>
                    prev.map((k, idx) => (idx === i ? value : k)),
                  );
                })}
                <p className="text-[11px] leading-4 text-muted-foreground">
                  Used only to reset your withdrawal password if you forget it.
                  Saving without touching this field keeps your current
                  keywords.
                </p>
                {keywordsOn && (
                  <button
                    type="button"
                    onClick={() => void clearKeywords()}
                    disabled={busy}
                    className="text-xs font-bold text-destructive transition-opacity disabled:opacity-50"
                  >
                    Clear recovery keywords
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setRecovering(true)}
                className="flex items-center gap-1.5 text-xs font-bold text-accent transition-opacity hover:opacity-80"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                Forgot your withdrawal password?
              </button>
            </>
          )}

          {recovering && (
            <div className="space-y-3 rounded-2xl border border-accent/40 bg-tint-orange p-3.5">
              <p className="text-sm font-bold text-primary">
                Reset with keywords
              </p>
              {keywordFields(recoverKeywords, (i, value) =>
                setRecoverKeywords((prev) =>
                  prev.map((k, idx) => (idx === i ? value : k)),
                ),
              )}
              {passwordField(
                "New withdrawal password",
                recoverNext,
                setRecoverNext,
                "At least 4 characters",
              )}
              {passwordField(
                "Confirm new password",
                recoverConfirm,
                setRecoverConfirm,
                "Repeat the password",
              )}
              <button
                type="button"
                onClick={() => setRecovering(false)}
                className="text-xs font-bold text-muted-foreground transition-colors hover:text-primary"
              >
                Cancel
              </button>
            </div>
          )}

          <p className="flex items-start gap-2.5 rounded-2xl bg-surface p-3.5 text-[11px] leading-4 text-muted-foreground">
            <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            The password is separate from your login password and is stored only
            as a hash. If you set one, withdrawals require it. Keywords let you
            reset it without admin help.
          </p>

          {unavailable && (
            <p className="rounded-2xl border border-accent/40 bg-tint-orange p-3.5 text-[11px] font-semibold leading-4 text-primary">
              Run WITHDRAWAL_SECURITY_UPDATE.sql in Supabase to enable recovery
              keywords.
            </p>
          )}

          <div className="space-y-2">
            <button
              type="button"
              onClick={recovering ? recover : save}
              disabled={busy}
              className="press flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-accent font-extrabold text-accent-foreground shadow-[0_14px_28px_-16px_rgba(255,148,24,0.9)] transition-all disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {recovering
                ? "Reset password"
                : enabled
                  ? "Update security settings"
                  : "Save security settings"}
            </button>

            {enabled && !recovering && (
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                className="press flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-border bg-card text-sm font-bold text-destructive transition-colors hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" />
                Remove password
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
