import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Hash,
  ImageUp,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { etb } from "@/lib/format";
import { submitVerifiedRecharge } from "@/lib/recharge-server";
import { PageHeader } from "@/components/cas/AppShell";
import { supabase } from "@/lib/supabase";
import {
  depositAccount as defaultDepositAccount,
  rewardRules,
} from "@/lib/mock-data";
import { usePlatformSettings, useProfile, useSessionUser } from "@/lib/queries";
import cbeLogo from "@/assets/cbe-logo.png";

const hasValidPhone = (value: unknown): boolean => {
  const phone = String(value ?? "").replace(/[^\d+]/g, "");
  return (
    /^\+251[79]\d{8}$/.test(phone) ||
    /^251[79]\d{8}$/.test(phone) ||
    /^0[79]\d{8}$/.test(phone)
  );
};

const validRechargeAmount = (value: unknown): number => {
  const amount = Number(value);
  return Number.isFinite(amount) &&
    amount >= rewardRules.minimumDeposit &&
    amount <= rewardRules.maximumDeposit &&
    amount === Math.floor(amount)
    ? amount
    : 0;
};

const ACCEPTED_PROOF_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

type Feedback = { tone: "approved" | "review" | "error"; text: string };
type Phase =
  "blocked" | "checking" | "ready" | "idle" | "approved" | "review" | "error";

export const Route = createFileRoute("/recharge_/payment")({
  validateSearch: (search: Record<string, unknown>) => ({
    amount: validRechargeAmount(search["amount"]),
    method: String(search["method"] ?? "CBE"),
  }),
  head: () => ({
    meta: [
      { title: "Complete payment — CAS" },
      {
        name: "description",
        content: "Send your recharge amount and submit your payment proof.",
      },
      { property: "og:title", content: "Complete payment — CAS" },
      {
        property: "og:description",
        content: "Send your recharge amount and submit your payment proof.",
      },
    ],
  }),
  component: Page,
});

function VerificationStatus({
  phase,
  message,
}: {
  phase: Phase;
  message?: string | undefined;
}) {
  const config: Record<
    Phase,
    {
      box: string;
      iconBox: string;
      titleTone: string;
      chip: string;
      title: string;
      body: string;
      label: string;
      icon: typeof ShieldCheck;
      spin?: boolean;
    }
  > = {
    blocked: {
      box: "border-destructive/25 bg-destructive/5",
      iconBox: "bg-destructive/10 text-destructive",
      titleTone: "text-destructive",
      chip: "bg-destructive/10 text-destructive",
      title: "Phone number required",
      body: "Add a valid Ethiopian mobile number before depositing.",
      label: "Blocked",
      icon: AlertCircle,
    },
    checking: {
      box: "border-accent/30 bg-tint-orange",
      iconBox: "bg-accent/15 text-accent",
      titleTone: "text-primary",
      chip: "bg-accent/15 text-primary",
      title: "Verifying your payment",
      body: "We're confirming the transfer with the bank. Keep this page open.",
      label: "Checking",
      icon: Loader2,
      spin: true,
    },
    ready: {
      box: "border-success/25 bg-tint-green",
      iconBox: "bg-white text-success",
      titleTone: "text-primary",
      chip: "bg-white/70 text-success",
      title: "Ready to verify",
      body: "Submit your proof and we'll confirm the transfer with CBE.",
      label: "Ready",
      icon: ShieldCheck,
    },
    idle: {
      box: "border-border bg-surface",
      iconBox: "bg-secondary text-primary",
      titleTone: "text-primary",
      chip: "bg-secondary text-muted-foreground",
      title: "Secure verification",
      body: "We check every transfer with the bank before crediting your wallet.",
      label: "Secure",
      icon: ShieldCheck,
    },
    approved: {
      box: "border-success/25 bg-tint-green",
      iconBox: "bg-success text-success-foreground",
      titleTone: "text-success",
      chip: "bg-white/70 text-success",
      title: "Payment verified",
      body: "Your wallet is being credited now.",
      label: "Verified",
      icon: CheckCircle2,
    },
    review: {
      box: "border-warning/30 bg-warning/10",
      iconBox: "bg-warning/20 text-primary",
      titleTone: "text-primary",
      chip: "bg-warning/20 text-primary",
      title: "Proof received",
      body: "Your payment is queued for manual review.",
      label: "In review",
      icon: Clock3,
    },
    error: {
      box: "border-destructive/25 bg-destructive/5",
      iconBox: "bg-destructive/10 text-destructive",
      titleTone: "text-destructive",
      chip: "bg-destructive/10 text-destructive",
      title: "Verification failed",
      body: "Check your proof and try again.",
      label: "Retry",
      icon: AlertCircle,
    },
  };
  const current = config[phase];
  const Icon = current.icon;

  return (
    <div
      className={`flex items-start gap-3 rounded-2xl border p-3.5 ${current.box}`}
    >
      <span
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${current.iconBox}`}
      >
        <Icon
          className={`h-4 w-4 ${current.spin ? "animate-spin" : ""}`}
          strokeWidth={2.2}
        />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-extrabold ${current.titleTone}`}>
          {current.title}
        </p>
        <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
          {message || current.body}
        </p>
      </div>
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${current.chip}`}
      >
        {current.label}
      </span>
    </div>
  );
}

function Page() {
  const { amount, method } = Route.useSearch();
  const navigate = useNavigate();
  const [proof, setProof] = useState("");
  const [fileName, setFileName] = useState("");
  const [txn, setTxn] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofError, setProofError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const navTimer = useRef<number | null>(null);

  const { userId } = useSessionUser();
  const profileQuery = useProfile(userId);
  const phoneReady = hasValidPhone(profileQuery.data?.phone);
  const phoneBlocked = !profileQuery.isLoading && !phoneReady;

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset the input so picking the same file again still fires onChange.
    e.target.value = "";
    if (!file) return;

    if (!ACCEPTED_PROOF_TYPES.includes(file.type)) {
      const message = "Use a PNG, JPG or WebP image.";
      setProofError(message);
      toast.error("Unsupported file type", { description: message });
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      const message = "The screenshot must be 5 MB or smaller.";
      setProofError(message);
      toast.error("Screenshot is too large", { description: message });
      return;
    }

    setProofError("");
    setFeedback(null);
    setProof(URL.createObjectURL(file));
    setFileName(file.name);
    setProofFile(file);
  };

  const removeProof = () => {
    setProof("");
    setFileName("");
    setProofFile(null);
    setProofError("");
    setFeedback(null);
  };

  const settingsQuery = usePlatformSettings([
    "deposit_name",
    "deposit_bank",
    "deposit_account",
  ]);
  const depositAccount = useMemo(() => {
    const values = settingsQuery.data ?? {};
    return {
      name: String(values["deposit_name"] || defaultDepositAccount.name),
      bank: String(values["deposit_bank"] || defaultDepositAccount.bank),
      account: String(
        values["deposit_account"] || defaultDepositAccount.account,
      ),
    };
  }, [settingsQuery.data]);

  // Preview URLs are tab-local resources; release the previous one on change.
  useEffect(
    () => () => {
      if (proof.startsWith("blob:")) URL.revokeObjectURL(proof);
    },
    [proof],
  );

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      if (navTimer.current) window.clearTimeout(navTimer.current);
    },
    [],
  );

  const copy = async () => {
    if (!depositAccount.account) {
      toast.error("Deposit account is not available yet");
      return;
    }
    try {
      await navigator.clipboard.writeText(depositAccount.account);
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy the account number", {
        description: "Select the number and copy it manually.",
      });
    }
  };

  const doSubmit = async () => {
    if (validRechargeAmount(amount) !== amount) {
      toast.error(
        `Recharge must be ${etb(rewardRules.minimumDeposit)} – ${etb(rewardRules.maximumDeposit)}`,
        {
          description: "Enter a whole ETB amount from the package catalogue.",
        },
      );
      return;
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) {
      toast.error("Please log in first");
      return;
    }

    // The database also enforces this. Check here as well so a blocked account
    // gets a clear message before any proof is uploaded or API call is made.
    const { data: memberProfile } = await supabase
      .from("profiles")
      .select("phone")
      .eq("id", userId)
      .maybeSingle();
    if (!hasValidPhone(memberProfile?.phone)) {
      toast.error("A phone number is required to deposit", {
        description:
          "Register with a valid Ethiopian mobile number before recharging.",
      });
      return;
    }

    // The server reads the screenshot directly from links.et when the member
    // uploads one; a typed FT reference remains a valid alternative.
    const reference = txn.trim();

    if (!proofFile && !reference) {
      toast.error("Add a screenshot or transaction number");
      return;
    }

    // Upload the screenshot first; no deposit row exists yet, so a rejected
    // verification never leaves a pending deposit behind.
    let proofUrl: string | null = null;
    if (proofFile) {
      const safeName = proofFile.name.replace(/[^a-zA-Z0-9_.-]/g, "-");
      const path = `${userId}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage
        .from("recharge-proofs")
        .upload(path, proofFile, {
          upsert: false,
          contentType: proofFile.type,
        });
      if (uploadError) {
        setFeedback({
          tone: "error",
          text: "Screenshot upload failed. Please try again.",
        });
        toast.error("Screenshot upload failed", {
          description: uploadError.message,
        });
        return;
      }
      proofUrl = path;
    }

    // The browser never writes or approves a wallet row. A trusted server
    // function validates the session, verifies the CBE payment, creates the
    // ledger row and finalizes it through a service-role-only RPC.
    let result;
    try {
      result = await submitVerifiedRecharge({
        data: {
          accessToken: sessionData.session?.access_token ?? "",
          amount,
          transactionRef: reference,
          proofPath: proofUrl,
          method,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Please try again.";
      setFeedback({ tone: "error", text: message });
      toast.error("Could not submit the recharge", { description: message });
      return;
    }

    if (result.outcome === "rejected") {
      const message =
        result.message ??
        "Check the transaction number and receiving account, then try again.";
      setFeedback({ tone: "error", text: message });
      toast.error("Payment could not be verified", { description: message });
      return;
    }

    if (result.outcome === "error") {
      const message = result.message ?? "Please try again.";
      setFeedback({ tone: "error", text: message });
      toast.error("Recharge submission failed", { description: message });
      return;
    }

    if (result.outcome === "approved") {
      setFeedback({
        tone: "approved",
        text: "Payment verified — your wallet is being credited.",
      });
      toast.success("Payment verified — recharge auto-approved");
      navTimer.current = window.setTimeout(() => {
        navigate({
          to: "/recharge/success",
          search: {
            amount,
            method,
            proof: Boolean(proofFile),
            txn: result.verifiedRef ?? reference,
            approved: true,
          },
        });
      }, 700);
      return;
    }

    setFeedback({
      tone: "review",
      text:
        result.message ??
        "Your proof was received and is waiting for admin review.",
    });
    toast("Sent for manual review", {
      description:
        result.message ??
        "An admin will check your payment proof before approving it.",
    });
    navTimer.current = window.setTimeout(() => {
      navigate({
        to: "/recharge/success",
        search: {
          amount,
          method,
          proof: Boolean(proofFile),
          txn: reference,
          approved: false,
        },
      });
    }, 700);
  };

  const submit = async () => {
    if (submitting) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await doSubmit();
    } finally {
      setSubmitting(false);
    }
  };

  const hasProof = Boolean(proofFile || txn.trim());
  const locked = Boolean(feedback && feedback.tone !== "error");
  const canSubmit = hasProof && !phoneBlocked && !submitting && !locked;

  const phase: Phase = phoneBlocked
    ? "blocked"
    : submitting
      ? "checking"
      : feedback?.tone === "approved"
        ? "approved"
        : feedback?.tone === "review"
          ? "review"
          : feedback?.tone === "error"
            ? "error"
            : hasProof
              ? "ready"
              : "idle";

  const buttonLabel = phoneBlocked
    ? "Phone number required"
    : submitting
      ? "Verifying payment..."
      : feedback?.tone === "approved"
        ? "Payment verified"
        : feedback?.tone === "review"
          ? "Submitted for review"
          : feedback?.tone === "error"
            ? "Try again"
            : !hasProof
              ? "Add proof to submit"
              : "Submit payment proof";

  const buttonTone = submitting
    ? "bg-accent text-accent-foreground opacity-90"
    : feedback?.tone === "approved"
      ? "bg-success text-success-foreground"
      : feedback?.tone === "review"
        ? "bg-warning text-primary"
        : canSubmit
          ? "bg-accent text-accent-foreground shadow-[0_16px_30px_-16px_rgba(255,148,24,0.85)] hover:bg-accent/90"
          : "cursor-not-allowed bg-secondary text-muted-foreground";

  const fileSizeLabel = proofFile
    ? proofFile.size >= 1024 * 1024
      ? `${(proofFile.size / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(proofFile.size / 1024))} KB`
    : "";

  return (
    <div className="min-h-dvh bg-surface pb-10">
      <div className="mx-auto w-full max-w-md">
        <PageHeader
          title="Complete payment"
          subtitle="Send the amount, then submit your proof"
          back
        />
      </div>

      <div className="mx-auto -mt-5 w-full max-w-md space-y-4 px-5">
        <section className="relative overflow-hidden rounded-[24px] bg-primary p-5 text-primary-foreground shadow-lift">
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.10]"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
              backgroundSize: "18px 18px",
            }}
          />
          <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />

          <div className="relative flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-accent ring-1 ring-white/10">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                Amount to send
              </span>
              <p className="mt-4 flex items-baseline gap-1.5">
                <span className="text-sm font-extrabold text-accent">ETB</span>
                <span className="text-[40px] font-extrabold leading-none tracking-tight tabular-nums">
                  {amount.toLocaleString("en-US")}
                </span>
              </p>
              <p className="mt-2 text-xs text-primary-foreground/60">
                Send this exact amount via {method}
              </p>
            </div>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/10 text-accent ring-1 ring-white/15">
              <Wallet className="h-5 w-5" />
            </span>
          </div>
        </section>

        <section className="rounded-[24px] bg-card p-5 shadow-card">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white p-1.5 ring-1 ring-border">
              <img
                src={cbeLogo}
                alt=""
                aria-hidden="true"
                className="h-full w-full object-contain"
              />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
                Transfer to
              </p>
              <p className="mt-0.5 truncate text-sm font-extrabold text-primary">
                {depositAccount.bank || "Commercial Bank of Ethiopia"}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-primary">
              CBE
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3">
            <span className="text-xs text-muted-foreground">Account name</span>
            <span className="min-w-0 truncate text-right text-sm font-bold text-primary">
              {depositAccount.name || "Not configured"}
            </span>
          </div>

          <div className="mt-2 rounded-2xl bg-surface p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Account number
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <p className="min-w-0 break-all font-mono text-lg font-extrabold tracking-[0.06em] text-primary">
                {depositAccount.account || "Not configured"}
              </p>
              {depositAccount.account && (
                <button
                  type="button"
                  onClick={() => void copy()}
                  aria-label="Copy account number"
                  className={`press flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-colors ${
                    copied
                      ? "bg-success text-success-foreground"
                      : "bg-secondary text-primary hover:bg-secondary/70"
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-[24px] bg-card p-5 shadow-card">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
            How to pay
          </p>
          <h2 className="mt-1 text-lg font-extrabold tracking-tight text-primary">
            Three quick steps
          </h2>

          <ol className="mt-4">
            {[
              {
                title: "Send the exact amount",
                body: `Transfer ${etb(amount)} from your CBE account to the account above.`,
              },
              {
                title: "Keep your confirmation",
                body: "Save the SMS confirmation or take a screenshot of the receipt.",
              },
              {
                title: "Submit your proof",
                body: "Upload the screenshot or enter the FT reference below.",
              },
            ].map((step, index, all) => (
              <li
                key={step.title}
                className="relative flex gap-3 pb-4 last:pb-0"
              >
                {index < all.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-border"
                  />
                )}
                <span className="relative z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-xs font-extrabold text-primary">
                  {index + 1}
                </span>
                <div className="min-w-0 pt-0.5">
                  <p className="text-sm font-bold text-primary">{step.title}</p>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-[24px] bg-card p-5 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
                Payment proof
              </p>
              <h2 className="mt-1 text-lg font-extrabold tracking-tight text-primary">
                Confirm your transfer
              </h2>
            </div>
            {hasProof && (
              <span className="shrink-0 rounded-full bg-tint-green px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-success">
                Proof added
              </span>
            )}
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Upload a screenshot or enter the FT reference from your SMS.
          </p>

          {proof ? (
            <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-surface">
              <div className="flex items-center gap-3 p-3">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl ring-1 ring-border">
                  <img
                    src={proof}
                    alt="Payment screenshot preview"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-primary">
                    {fileName}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {fileSizeLabel}
                  </p>
                  <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-tint-green px-2 py-0.5 text-[10px] font-bold text-success">
                    <Check className="h-3 w-3" strokeWidth={3} />
                    Ready to verify
                  </span>
                </div>
                <button
                  type="button"
                  onClick={removeProof}
                  aria-label="Remove screenshot"
                  className="press grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-primary transition-colors hover:bg-secondary/70"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex items-center gap-2 border-t border-border px-3 py-2">
                <label className="press flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-secondary py-2 text-xs font-bold text-primary transition-colors hover:bg-secondary/70">
                  <RefreshCw className="h-3.5 w-3.5" />
                  Replace image
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={pick}
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  onClick={removeProof}
                  className="press flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border py-2 text-xs font-bold text-destructive transition-colors hover:bg-destructive/5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <label className="mt-3 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-accent/60 bg-tint-orange/40 p-5 text-center transition-colors hover:bg-tint-orange">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-accent text-accent-foreground shadow-sm">
                <ImageUp className="h-5 w-5" />
              </span>
              <span className="text-sm font-bold text-primary">
                Upload payment screenshot
              </span>
              <span className="text-[11px] text-muted-foreground">
                PNG, JPG or WebP · up to 5 MB
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={pick}
                className="sr-only"
              />
            </label>
          )}
          {proofError && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-destructive">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {proofError}
            </p>
          )}

          <div className="my-4 flex items-center gap-3 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            or
            <span className="h-px flex-1 bg-border" />
          </div>

          <label className="block">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-primary">
                Transaction reference
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Optional with screenshot
              </span>
            </div>
            <span className="mt-1.5 flex items-center gap-2 rounded-2xl border border-border bg-surface px-3 transition-all duration-200 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
              <Hash className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                value={txn}
                onChange={(e) => {
                  setTxn(e.target.value.toUpperCase());
                  setFeedback(null);
                }}
                maxLength={40}
                placeholder="e.g. FT26A1B2C3D4"
                className="min-w-0 flex-1 bg-transparent py-3 text-sm font-semibold uppercase tracking-wide outline-none placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-muted-foreground/70"
              />
            </span>
            <span className="mt-1.5 block text-[11px] text-muted-foreground">
              Find it in the CBE SMS confirming your transfer.
            </span>
          </label>
        </section>

        <section className="rounded-[24px] bg-card p-5 shadow-card">
          <VerificationStatus
            phase={phase}
            message={feedback?.tone === "error" ? feedback.text : undefined}
          />

          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit}
            className={`press mt-4 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-extrabold transition-all ${buttonTone}`}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : feedback?.tone === "approved" ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : feedback?.tone === "review" ? (
              <Clock3 className="h-4 w-4" />
            ) : feedback?.tone === "error" ? (
              <RefreshCw className="h-4 w-4" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {buttonLabel}
          </button>

          <p className="mt-3 flex items-start justify-center gap-1.5 text-center text-[11px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
            <span>
              Your wallet is credited only after the bank confirms this payment.
              Screenshots are stored privately.
            </span>
          </p>
        </section>
      </div>
    </div>
  );
}
