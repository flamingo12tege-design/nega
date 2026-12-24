import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Users,
  ShoppingBag,
  Gift,
  ListChecks,
  Newspaper,
  ReceiptText,
  BarChart3,
  TicketPercent,
  Plus,
  Trash2,
  Check,
  X,
  Clock3,
  Wallet,
  TrendingUp,
  Search,
  Lock,
  Unlock,
  Ban,
  RotateCcw,
  ArrowDownRight,
  ArrowUpRight,
  ArrowLeft,
  LockKeyhole,
  Eye,
  EyeOff,
  ScrollText,
  ShieldCheck,
  Globe,
  Monitor,
  KeyRound,
  ArrowRight,
  LayoutGrid,
  Loader2,
} from "lucide-react";
import { dailyCommission } from "@/lib/referral";
import { etb, fmtDate, fmtDateTime, maskAccount } from "@/lib/format";
import { todayKey } from "@/lib/daily-income";
import { defaultNewsImage, rewardRules } from "@/lib/mock-data";
import { actions, useStore } from "@/lib/store";
import type { AdminUser, TxType } from "@/lib/mock-data";
import { Logo } from "@/components/cas/Logo";
import { StatusPill } from "@/components/cas/StatusPill";
import { supabase } from "@/lib/supabase";
import { logAdminAction } from "@/lib/admin-audit";

export const Route = createFileRoute("/casadmin")({
  head: () => ({
    meta: [
      { title: "Admin Dashboard — CAS" },
      {
        name: "description",
        content: "Manage CAS users, appliances, bonuses, tasks and news.",
      },
      { property: "og:title", content: "Admin Dashboard — CAS" },
      {
        property: "og:description",
        content: "Manage CAS users, appliances, bonuses, tasks and news.",
      },
    ],
  }),
  component: AdminRoute,
});

const tabs = [
  { k: "analytics", l: "Overview", i: BarChart3 },
  { k: "users", l: "Users", i: Users },
  { k: "appliances", l: "Packages", i: ShoppingBag },
  { k: "bonuses", l: "Bonuses", i: Gift },
  { k: "giftcodes", l: "Gift codes", i: TicketPercent },
  { k: "tasks", l: "Tasks", i: ListChecks },
  { k: "news", l: "News", i: Newspaper },
  { k: "transactions", l: "Ledger", i: ReceiptText },
  { k: "audit", l: "Audit log", i: ScrollText },
] as const;
type Tab = (typeof tabs)[number]["k"];

/** The ledger has two entities; status is a filter inside each one. */
type TxTab = "deposits" | "withdrawals";
type TxStatus = "pending" | "completed" | "failed" | "rejected";

const card = "rounded-2xl bg-card p-4 shadow-card";

/** CAS keeps the fee; admins pay out the whole-birr net amount. */
const withdrawalPayout = (gross: number) =>
  Math.abs(gross) -
  Math.round((Math.abs(gross) * rewardRules.withdrawalFeePercent) / 100);

/** The request description carries the destination account as a 13-digit CBE number. */
const withdrawalAccount = (description: string | null) =>
  String(description ?? "").match(/\b\d{13}\b/)?.[0] ?? null;

/** The request description also carries the holder name in parentheses. */
const withdrawalAccountName = (description: string | null) =>
  String(description ?? "")
    .match(/\(([^()]{2,80})\)/)?.[1]
    ?.trim() ?? null;

/** Compare holder names ignoring case, spacing and punctuation. */
const sameAccountName = (a: string | null, b: string | null) => {
  const norm = (value: string | null) =>
    String(value ?? "")
      .toLowerCase()
      .replace(/[.,'’\-_()/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const left = norm(a);
  return Boolean(left) && left === norm(b);
};

const ledgerStatus = (status: string | null | undefined) => {
  const value = String(status ?? "").toLowerCase();
  if (value === "completed" || value === "approved")
    return "Completed" as const;
  if (value === "rejected") return "Rejected" as const;
  return "Pending" as const;
};

const purchaseStatus = (status: string | null | undefined) => {
  const value = String(status ?? "").toLowerCase();
  if (value === "approved" || value === "completed") return "Approved" as const;
  if (value === "rejected") return "Rejected" as const;
  return "Pending" as const;
};

const ledgerTxType = (
  type: string | null,
  description: string | null,
): TxType => {
  const value = String(type ?? "").toLowerCase();
  if (value === "recharge" || value === "deposit") return "Deposit";
  if (value === "withdrawal") return "Withdrawal";
  if (value === "purchase") return "Purchase";
  if (value === "adjustment") return "Adjustment";
  if (value.includes("salary")) return "Monthly salary";
  if (value.includes("lucky")) return "Lucky wheel";
  if (value.includes("referral") || value.includes("recruit")) {
    return "Recruitment bonus";
  }
  if (value.includes("registration")) return "Registration bonus";
  if (value.includes("commission")) return "Team commission";
  if (value.includes("task")) return "Task reward";
  if (value.includes("income") || value.includes("pay")) return "Daily income";
  const label = String(description ?? "").toLowerCase();
  if (label.includes("salary")) return "Monthly salary";
  if (label.includes("lucky wheel")) return "Lucky wheel";
  if (label.includes("registration")) return "Registration bonus";
  if (label.includes("recruit") || label.includes("referral")) {
    return "Recruitment bonus";
  }
  if (label.includes("commission")) return "Team commission";
  if (label.includes("task")) return "Task reward";
  if (label.includes("income")) return "Daily income";
  return "Adjustment";
};

/** Friendly label for a raw audit action such as `deposit.approved`. */
const auditActionLabel = (action: string) => {
  const labels: Record<string, string> = {
    "admin.login": "Signed in",
    "admin.logout": "Signed out",
    "deposit.approved": "Approved deposit",
    "deposit.auto_approved": "Auto-approved deposit",
    "deposit.rejected": "Rejected deposit",
    "deposit.failed": "Failed deposit",
    "withdrawal.approved": "Approved withdrawal",
    "withdrawal.rejected": "Rejected withdrawal",
    "purchase.approved": "Approved package request",
    "purchase.rejected": "Rejected package request",
    "package.added": "Added package",
    "package.removed": "Removed package",
    "package.locked": "Locked package",
    "package.unlocked": "Unlocked package",
    "member.banned": "Banned member",
    "member.restored": "Restored member",
    "member.balance_adjusted": "Adjusted member balance",
    "package.activated": "Activated package for member",
    "rules.updated": "Updated commission rules",
    "task.added": "Added bonus task",
    "task.approved": "Approved bonus task",
    "task.removed": "Removed bonus task",
    "news.published": "Published news",
    "news.removed": "Removed news",
  };
  return labels[action] ?? action.replace(/[._]/g, " ");
};

/** Colour-coded tone for an audit action badge. */
const auditActionTone = (action: string) => {
  if (/approved|activated|login|restored|added|published/.test(action))
    return "bg-success/15 text-success";
  if (/rejected|removed|banned/.test(action))
    return "bg-destructive/10 text-destructive";
  if (/locked|adjusted|rules/.test(action)) return "bg-warning/20 text-primary";
  return "bg-secondary text-primary";
};

/** The member and account an audit row acted on. */
type AuditAccount = {
  memberId: string | null;
  phone: string | null;
  amount: number | null;
  status: string | null;
  bankAccount: string | null;
  transactionRef: string | null;
};

/** Ledger status tone: red only while pending; rejected/failed stay navy. */
const auditStatusTone = (status: string) => {
  const value = status.toLowerCase();
  if (value === "pending") return "text-destructive";
  if (
    ["completed", "approved", "success", "successful", "verified"].includes(
      value,
    )
  )
    return "text-success";
  return "text-primary";
};

const auditStatusLabel = (status: string) => {
  const value = status.toLowerCase();
  if (value === "completed" || value === "approved") return "Completed";
  if (value === "pending") return "Pending";
  if (value === "rejected") return "Rejected";
  if (value === "failed") return "Failed";
  return status.charAt(0).toUpperCase() + status.slice(1);
};

/** Short, readable device name from a user-agent string. */
const deviceLabel = (ua: string | null) => {
  if (!ua) return "Unknown device";
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/windows/i.test(ua)) return "Windows";
  if (/mac os|macintosh/i.test(ua)) return "macOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Web browser";
};

const hasValidPhone = (value: unknown) => {
  const phone = String(value ?? "").replace(/[^\d+]/g, "");
  return (
    /^\+251[79]\d{8}$/.test(phone) ||
    /^251[79]\d{8}$/.test(phone) ||
    /^0[79]\d{8}$/.test(phone)
  );
};

const adminSecurityPoints = [
  {
    icon: ShieldCheck,
    title: "Role-protected",
    text: "Only administrator accounts can open this console.",
  },
  {
    icon: Globe,
    title: "IP address logged",
    text: "Every action records the source IP and device.",
  },
  {
    icon: ScrollText,
    title: "Full audit trail",
    text: "Sign-ins, reviews and settings are kept for audit.",
  },
] as const;

function AdminSignIn({ onSuccess }: { onSuccess: (email: string) => void }) {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);

    const email = username.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      setBusy(false);
      setError("Incorrect email or password.");
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle();

    if (profileError || profile?.role !== "admin") {
      await supabase.auth.signOut();
      setBusy(false);
      setError("This account does not have admin access.");
      return;
    }

    // Keep the shared auth state in sync so leaving the admin console does not
    // bounce back to the member dashboard with a stale "logged in" flag.
    actions.setLoggedIn(true);

    // Record the successful sign-in. Best effort so login still works.
    await logAdminAction(
      "admin.login",
      { type: "auth", id: data.user.id, metadata: { email } },
      { id: data.user.id, email },
    );

    onSuccess(email);
  };

  const backToAuth = async () => {
    actions.setLoggedIn(false);
    try {
      await supabase.auth.signOut();
    } finally {
      navigate({ to: "/login", replace: true });
    }
  };

  const securityPoints = adminSecurityPoints;

  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Compact brand banner on phones and tablets. */}
      <div className="relative overflow-hidden bg-primary px-5 pb-12 pt-6 text-primary-foreground sm:px-8 lg:hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
        />
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative flex items-center justify-between gap-3">
          <span className="rounded-xl bg-background/95 px-2.5 py-1.5 shadow-card">
            <Logo className="h-7" />
          </span>
          <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em]">
            Restricted
          </span>
        </div>
        <p className="relative mt-6 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.2em] text-accent">
          <KeyRound className="h-4 w-4" />
          Operations console
        </p>
        <h1 className="relative mt-1 text-2xl font-extrabold tracking-tight">
          Admin access
        </h1>
      </div>

      {/* Full security panel on desktop. */}
      <aside className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:flex lg:flex-col lg:justify-between lg:px-12 lg:py-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
        />
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-accent/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -left-16 h-72 w-72 rounded-full bg-white/10 blur-3xl" />

        <div className="relative flex items-center justify-between gap-3">
          <span className="rounded-2xl bg-background/95 px-3 py-2 shadow-card">
            <Logo className="h-8" />
          </span>
          <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em]">
            Restricted access
          </span>
        </div>

        <div className="relative mt-14">
          <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.22em] text-accent">
            <KeyRound className="h-4 w-4" />
            Operations console
          </p>
          <h1 className="mt-3 max-w-md text-4xl font-extrabold leading-[1.1] tracking-tight">
            Secure access for the CAS admin team.
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-primary-foreground/70">
            Every sign-in and review action is written to the audit trail with
            the admin email, IP address and device.
          </p>

          <ul className="mt-7 grid max-w-md gap-3">
            {securityPoints.map(({ icon: Icon, title, text }) => (
              <li
                key={title}
                className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-3.5"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{title}</span>
                  <span className="mt-0.5 block text-xs text-primary-foreground/60">
                    {text}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-primary-foreground/50">
          CAS · Authorized personnel only. Activity is monitored.
        </p>
      </aside>

      {/* Sign-in form. */}
      <main className="-mt-6 flex items-center justify-center rounded-t-[2rem] bg-surface px-5 py-10 sm:px-8 lg:mt-0 lg:rounded-none lg:px-12 lg:py-12">
        <form onSubmit={submit} className="rise w-full max-w-sm">
          <span className="mx-auto mb-6 block h-1.5 w-12 rounded-full bg-border lg:hidden" />
          <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-accent">
            Admin sign in
          </p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-primary">
            Welcome back
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Use your administrator email and password.
          </p>

          <label className="mt-7 block">
            <span className="text-sm font-semibold">Email address</span>
            <input
              type="email"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError("");
              }}
              autoComplete="email"
              className="mt-2 w-full rounded-xl border bg-background px-4 py-3 text-base outline-none transition focus:border-accent focus:ring-2 focus:ring-ring/30"
              placeholder="admin@caset.casacam.net"
            />
          </label>

          <label className="mt-4 block">
            <span className="text-sm font-semibold">Password</span>
            <div className="mt-2 flex rounded-xl border bg-background transition focus-within:border-accent focus-within:ring-2 focus-within:ring-ring/30">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
                autoComplete="current-password"
                className="min-w-0 flex-1 bg-transparent px-4 py-3 text-base outline-none"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="px-3 text-muted-foreground"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" />
                ) : (
                  <Eye className="h-5 w-5" />
                )}
              </button>
            </div>
          </label>

          {error && (
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-destructive/10 px-3 py-2.5 text-sm font-semibold text-destructive">
              <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <button
            disabled={busy}
            className="press mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-4 font-extrabold text-accent-foreground transition disabled:opacity-70"
          >
            {busy ? (
              <>
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-accent-foreground/30 border-t-accent-foreground"
                  aria-hidden="true"
                />
                Signing in…
              </>
            ) : (
              <>
                Sign in <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>

          <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-success" />
            Protected by role-based access
          </p>

          <div className="mt-6 border-t pt-4 text-center">
            <button
              type="button"
              onClick={() => void backToAuth()}
              className="text-sm font-semibold text-primary hover:text-accent"
            >
              Back to CAS
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}

function AdminRoute() {
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [adminEmail, setAdminEmail] = useState("");

  // The console is gated by the live Supabase session and role, never by a
  // browser-only flag that anyone can set in devtools.
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (!user) {
        if (active) {
          setAuthenticated(false);
          setChecking(false);
        }
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      if (active) {
        setAuthenticated(profile?.role === "admin");
        setAdminEmail(user.email ?? "");
        setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (checking) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-surface">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!authenticated)
    return (
      <AdminSignIn
        onSuccess={(email) => {
          setAdminEmail(email);
          setAuthenticated(true);
        }}
      />
    );

  const signOut = async () => {
    // Record the sign-out while the admin session still exists.
    await logAdminAction("admin.logout");
    actions.setLoggedIn(false);
    await supabase.auth.signOut();
    setAuthenticated(false);
  };

  return <Page onSignOut={signOut} adminEmail={adminEmail} />;
}

function Page({
  onSignOut,
  adminEmail,
}: {
  onSignOut: () => Promise<void>;
  adminEmail: string;
}) {
  const navigate = useNavigate();

  // Leave the admin console through the member auth page, not the dashboard.
  const exitToAuth = async () => {
    try {
      await onSignOut();
    } finally {
      navigate({ to: "/login", replace: true });
    }
  };

  const [tab, setTab] = useState<Tab>("analytics");
  const purchases = useStore((s) => s.purchases);
  const tasks = useStore((s) => s.tasks);
  const team = useStore((s) => s.team);
  const referral = useStore((s) => s.referral);
  const packages = useStore((s) => s.packages);
  const lockedIds = useStore((s) => s.lockedIds);
  const news = useStore((s) => s.news);
  const [members, setMembers] = useState<AdminUser[]>([]);
  const [txTab, setTxTab] = useState<TxTab>("deposits");
  const [txStatus, setTxStatus] = useState<TxStatus>("pending");
  const [bonus, setBonus] = useState({
    recruit: referral.recruitmentBonusPercent,
    level1: referral.dailyCommissionPercentByLevel[0],
    level2: referral.dailyCommissionPercentByLevel[1],
    level3: referral.dailyCommissionPercentByLevel[2],
  });
  const [draft, setDraft] = useState({ title: "", desc: "", reward: "" });
  const [packageDraft, setPackageDraft] = useState({
    name: "",
    tier: "1",
    price: "",
    dailyPayout: "",
  });
  const [newsDraft, setNewsDraft] = useState({ title: "", tag: "", body: "" });
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [adjustment, setAdjustment] = useState("");
  const [resetCode, setResetCode] = useState<{
    code: string;
    expiresAt: string;
  } | null>(null);
  const [creatingReset, setCreatingReset] = useState(false);
  const [activationPackageId, setActivationPackageId] = useState("");
  const [chargeWallet, setChargeWallet] = useState(false);
  const [activating, setActivating] = useState(false);
  const [banBusy, setBanBusy] = useState(false);
  const [pendingRecharges, setPendingRecharges] = useState<
    Array<{
      id: string;
      user_id: string;
      member_id: string | null;
      phone: string | null;
      amount: number;
      transaction_ref: string | null;
      proof_url: string | null;
      created_at: string;
    }>
  >([]);
  const [proofPreview, setProofPreview] = useState<{
    id: string;
    url: string;
  } | null>(null);
  const [activeOnly, setActiveOnly] = useState(false);
  const [newTodayOnly, setNewTodayOnly] = useState(false);
  const [activePackageMap, setActivePackageMap] = useState<
    Record<string, string[]>
  >({});
  const [moneyTotals, setMoneyTotals] = useState<{
    deposited: number;
    withdrawn: number;
    depositors: number;
    /** Number of approved deposits, which can exceed the member count. */
    deposits: number;
    payouts: number;
    /** Today's figures in EAT; null until the RPC returns them. */
    depositedToday: number | null;
    depositorsToday: number | null;
    depositsToday: number | null;
    withdrawnToday: number | null;
    payoutsToday: number | null;
    /** Members who registered today (EAT); null until known. */
    newMembersToday: number | null;
  }>({
    deposited: 0,
    withdrawn: 0,
    depositors: 0,
    deposits: 0,
    payouts: 0,
    depositedToday: null,
    depositorsToday: null,
    depositsToday: null,
    withdrawnToday: null,
    payoutsToday: null,
    newMembersToday: null,
  });
  const [activePackages, setActivePackages] = useState(0);
  const [pendingWithdrawals, setPendingWithdrawals] = useState<
    Array<{
      id: string;
      user_id: string;
      amount: number;
      description: string | null;
      created_at: string;
      member_id: string | null;
      phone: string | null;
      payout_account: string | null;
      payout_account_name: string | null;
      joined_at: string | null;
      /** Server verdict: is the holder name mandatory right now? */
      name_required: boolean;
    }>
  >([]);
  const [depositHistory, setDepositHistory] = useState<
    Array<{
      id: string;
      user_id: string;
      amount: number;
      status: string;
      description: string | null;
      transaction_ref: string | null;
      proof_url: string | null;
      approvalSource: "api" | "admin" | null;
      created_at: string;
      member_id: string | null;
    }>
  >([]);
  const [withdrawalHistory, setWithdrawalHistory] = useState<
    Array<{
      id: string;
      user_id: string;
      amount: number;
      status: string;
      description: string | null;
      created_at: string;
      member_id: string | null;
    }>
  >([]);
  const [verificationLogs, setVerificationLogs] = useState<
    Array<{
      id: string;
      user_id: string;
      member_id: string | null;
      amount: number;
      transaction_ref: string | null;
      proof_url: string | null;
      reason: string | null;
      outcome: string;
      created_at: string;
    }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: string;
      admin_email: string | null;
      action: string;
      target_type: string | null;
      target_id: string | null;
      member_id: string | null;
      ip_address: string | null;
      user_agent: string | null;
      metadata: Record<string, unknown> | null;
      /** Resolved member/bank details for deposit and withdrawal actions. */
      account: AuditAccount | null;
      created_at: string;
    }>
  >([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditCounts, setAuditCounts] = useState<{
    approvedDeposits: number;
    rejectedDeposits: number;
    approvedWithdrawals: number;
    rejectedWithdrawals: number;
  } | null>(null);
  const [giftCodes, setGiftCodes] = useState<
    Array<{
      id: string;
      code: string;
      amount: number;
      max_redemptions: number;
      redeemed_count: number;
      active: boolean;
      created_at: string;
    }>
  >([]);
  const [giftDraft, setGiftDraft] = useState({
    amount: "",
    maxRedemptions: "1",
    count: "1",
  });
  const [giftLoading, setGiftLoading] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  /** Write an audit entry. Best effort: never block the underlying action. */
  const logAdmin = async (
    action: string,
    target?: {
      type?: string;
      id?: string;
      memberId?: string | null;
      metadata?: Record<string, unknown>;
    },
  ) => {
    await logAdminAction(action, {
      type: target?.type,
      id: target?.id,
      memberId: target?.memberId,
      metadata: target?.metadata,
    });
  };

  const loadAuditLogs = async () => {
    setAuditLoading(true);
    // Totals come from the ledger, not the 100-row audit window, so the count
    // is the real number of approved/rejected deposits and withdrawals.
    const countLedger = (types: string[], status: string) =>
      supabase
        .from("wallet_ledger")
        .select("id", { count: "exact", head: true })
        .in("type", types)
        .eq("status", status);

    const [
      { data, error },
      approvedDeposits,
      rejectedDeposits,
      approvedWithdrawals,
      rejectedWithdrawals,
    ] = await Promise.all([
      supabase
        .from("admin_audit_logs")
        .select(
          "id,admin_email,action,target_type,target_id,member_id,ip_address,user_agent,metadata,created_at",
        )
        .order("created_at", { ascending: false })
        .limit(100),
      countLedger(["deposit", "recharge"], "completed"),
      countLedger(["deposit", "recharge"], "rejected"),
      countLedger(["withdrawal"], "completed"),
      countLedger(["withdrawal"], "rejected"),
    ]);

    setAuditLoading(false);
    if (error) return;

    if (
      !approvedDeposits.error &&
      !rejectedDeposits.error &&
      !approvedWithdrawals.error &&
      !rejectedWithdrawals.error
    ) {
      setAuditCounts({
        approvedDeposits: approvedDeposits.count ?? 0,
        rejectedDeposits: rejectedDeposits.count ?? 0,
        approvedWithdrawals: approvedWithdrawals.count ?? 0,
        rejectedWithdrawals: rejectedWithdrawals.count ?? 0,
      });
    }
    const rows = (Array.isArray(data) ? data : []) as Array<
      Record<string, unknown>
    >;
    const records = rows.map((row) => ({
      id: String(row["id"] ?? ""),
      admin_email: row["admin_email"] ? String(row["admin_email"]) : null,
      action: String(row["action"] ?? "unknown"),
      target_type: row["target_type"] ? String(row["target_type"]) : null,
      target_id: row["target_id"] ? String(row["target_id"]) : null,
      member_id: row["member_id"] ? String(row["member_id"]) : null,
      ip_address: row["ip_address"] ? String(row["ip_address"]) : null,
      user_agent: row["user_agent"] ? String(row["user_agent"]) : null,
      metadata: (row["metadata"] && typeof row["metadata"] === "object"
        ? row["metadata"]
        : null) as Record<string, unknown> | null,
      account: null as AuditAccount | null,
      created_at: String(row["created_at"] ?? ""),
    }));

    // Resolve the deposit/withdrawal behind each action so the trail names the
    // member and the bank account, not just a ledger id.
    const moneyTargets = new Set<string>();
    for (const row of records) {
      if (!row.target_id) continue;
      if (
        row.target_type === "wallet_ledger" ||
        /^(deposit|withdrawal)\./.test(row.action)
      ) {
        moneyTargets.add(row.target_id);
      }
    }

    const ledgerMap = new Map<
      string,
      {
        userId: string;
        amount: number;
        status: string | null;
        transactionRef: string | null;
      }
    >();
    const profileMap = new Map<
      string,
      {
        memberId: string | null;
        phone: string | null;
        bankAccount: string | null;
      }
    >();

    const ledgerIds = [...moneyTargets];
    if (ledgerIds.length > 0) {
      const { data: ledgerRows } = await supabase
        .from("wallet_ledger")
        .select("id,user_id,amount,status,transaction_ref")
        .in("id", ledgerIds);
      for (const ledger of ledgerRows ?? []) {
        ledgerMap.set(String(ledger.id), {
          userId: String(ledger.user_id),
          amount: Math.abs(Number(ledger.amount) || 0),
          status: ledger.status ? String(ledger.status) : null,
          transactionRef: ledger.transaction_ref
            ? String(ledger.transaction_ref)
            : null,
        });
      }

      const userIds = [
        ...new Set([...ledgerMap.values()].map((l) => l.userId)),
      ];
      if (userIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id,member_id,phone,payout_account")
          .in("id", userIds);
        for (const profile of profiles ?? []) {
          profileMap.set(String(profile.id), {
            memberId: profile.member_id ? String(profile.member_id) : null,
            phone: profile.phone ? String(profile.phone) : null,
            bankAccount: profile.payout_account
              ? String(profile.payout_account)
              : null,
          });
        }
      }
    }

    setAuditLogs(
      records.map((row) => {
        const meta = (row.metadata ?? {}) as Record<string, unknown>;
        const link = row.target_id ? ledgerMap.get(row.target_id) : undefined;
        const profile = link ? profileMap.get(link.userId) : undefined;
        const metaMember =
          typeof meta["member_id"] === "string" ? meta["member_id"] : null;
        const metaAmount = Number(meta["amount"]);

        return {
          ...row,
          member_id: row.member_id ?? profile?.memberId ?? metaMember,
          account:
            link || profile
              ? {
                  memberId: profile?.memberId ?? metaMember ?? null,
                  phone: profile?.phone ?? null,
                  amount:
                    link?.amount ??
                    (Number.isFinite(metaAmount) ? metaAmount : null),
                  status: link?.status ?? null,
                  bankAccount: profile?.bankAccount ?? null,
                  transactionRef: link?.transactionRef ?? null,
                }
              : null,
        };
      }),
    );
  };

  const loadGiftCodes = async () => {
    setGiftLoading(true);
    const { data, error } = await supabase
      .from("gift_codes")
      .select("id,code,amount,max_redemptions,redeemed_count,active,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    setGiftLoading(false);
    if (error) {
      if (
        /relation .* does not exist|could not find the table|schema cache/i.test(
          error.message,
        )
      ) {
        toast.error("Gift codes table missing", {
          description: "Run GIFT_CODES.sql in Supabase.",
        });
      }
      return;
    }
    setGiftCodes(
      (data ?? []).map((row) => ({
        id: String(row.id),
        code: String(row.code ?? ""),
        amount: Number(row.amount) || 0,
        max_redemptions: Number(row.max_redemptions) || 0,
        redeemed_count: Number(row.redeemed_count) || 0,
        active: row.active !== false,
        created_at: String(row.created_at ?? ""),
      })),
    );
  };

  const generateGiftCodes = async () => {
    const amount = Number(giftDraft.amount);
    const maxRedemptions = Math.max(
      1,
      Math.floor(Number(giftDraft.maxRedemptions) || 1),
    );
    const count = Math.min(
      20,
      Math.max(1, Math.floor(Number(giftDraft.count) || 1)),
    );
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter a valid reward amount");
      return;
    }

    setGiftLoading(true);
    const { data, error } = await supabase.rpc("generate_gift_codes", {
      p_amount: amount,
      p_max_redemptions: maxRedemptions,
      p_count: count,
    });
    setGiftLoading(false);

    if (error) {
      const message = error.message ?? "Could not generate gift codes.";
      if (
        /could not find the function|does not exist|unknown function/i.test(
          message,
        )
      ) {
        toast.error("Gift code setup missing", {
          description: "Run GIFT_CODES.sql in Supabase.",
        });
        return;
      }
      toast.error("Could not generate gift codes", { description: message });
      return;
    }

    const created = Array.isArray(data) ? data.length : count;
    void logAdmin("gift_codes.generated", {
      type: "gift_code",
      metadata: { amount, maxRedemptions, count: created },
    });
    toast.success(`${created} gift code${created === 1 ? "" : "s"} generated`);
    setGiftDraft({ amount: "", maxRedemptions: "1", count: "1" });
    void loadGiftCodes();
  };

  const loadPendingRecharges = async () => {
    const { data, error } = await supabase
      .from("wallet_ledger")
      .select("id,user_id,amount,transaction_ref,proof_url,created_at")
      .eq("type", "recharge")
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) return;
    const rows = (data ?? []).map((row) => ({
      ...row,
      amount: Number(row.amount),
    }));
    setPendingRecharges(
      rows.map((r) => ({ ...r, member_id: null, phone: null })),
    );
    const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    if (userIds.length === 0) return;
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id,member_id,phone")
      .in("id", userIds);
    const memberMap = new Map((profiles ?? []).map((p) => [p.id, p.member_id]));
    const phoneMap = new Map((profiles ?? []).map((p) => [p.id, p.phone]));
    setPendingRecharges(
      rows.map((r) => ({
        ...r,
        member_id: memberMap.get(r.user_id) ?? null,
        phone: phoneMap.get(r.user_id) ?? null,
      })),
    );
  };

  const loadPendingWithdrawals = async () => {
    // The RPC re-checks deposit, active package, earned income and balance, so
    // invalid legacy requests never reach the admin queue.
    const { data: validRows, error: validError } = await supabase.rpc(
      "get_admin_pending_withdrawals",
    );

    if (!validError && Array.isArray(validRows)) {
      setPendingWithdrawals(
        validRows.map((row) => {
          const typed = row as Record<string, unknown>;
          return {
            id: String(typed["id"] ?? ""),
            user_id: String(typed["user_id"] ?? ""),
            amount: Number(typed["amount"] ?? 0),
            description: (typed["description"] as string | null) ?? null,
            created_at: String(typed["created_at"] ?? ""),
            member_id: (typed["member_id"] as string | null) ?? null,
            phone: (typed["phone"] as string | null) ?? null,
            payout_account: (typed["payout_account"] as string | null) ?? null,
            payout_account_name:
              (typed["payout_account_name"] as string | null) ?? null,
            joined_at: (typed["joined_at"] as string | null) ?? null,
            // Older SQL without the column is treated as "name required", which
            // is the pre-grace behaviour.
            name_required: typed["name_required"] !== false,
          };
        }),
      );
      return;
    }

    // Only fall back when the RPC is truly missing (SQL not re-run yet). Any
    // other error must not expose unverified rows to the admin queue.
    const missingRpc =
      !!validError &&
      /could not find the function|does not exist|schema cache/i.test(
        validError.message,
      );
    if (!missingRpc) return;

    const { data, error } = await supabase
      .from("wallet_ledger")
      .select("id,user_id,amount,description,created_at")
      .eq("type", "withdrawal")
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) return;

    const ids = [
      ...new Set((data ?? []).map((row) => row.user_id).filter(Boolean)),
    ];
    const { data: profiles } = ids.length
      ? await supabase
          .from("profiles")
          .select(
            "id,member_id,phone,payout_account,payout_account_name,created_at",
          )
          .in("id", ids)
      : { data: [] };
    const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));

    setPendingWithdrawals(
      (data ?? []).map((row) => {
        const profile = profileMap.get(row.user_id);
        return {
          ...row,
          amount: Number(row.amount),
          member_id: profile?.member_id ?? null,
          phone: profile?.phone ?? null,
          payout_account: profile?.payout_account ?? null,
          payout_account_name: profile?.payout_account_name ?? null,
          joined_at: profile?.created_at ?? null,
          // The fallback only runs before the RPC exists, so the cutoff setting
          // is not available either: keep the strict pre-grace behaviour.
          name_required: true,
        };
      }),
    );
  };

  const loadLedgerHistory = async () => {
    const [deposits, withdrawals, approvals] = await Promise.all([
      supabase
        .from("wallet_ledger")
        .select(
          "id,user_id,amount,status,description,transaction_ref,proof_url,approval_source,created_at",
        )
        .in("type", ["deposit", "recharge"])
        .in("status", ["completed", "rejected"])
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("wallet_ledger")
        .select(
          "id,user_id,amount,status,description,transaction_ref,proof_url,approval_source,created_at",
        )
        .eq("type", "withdrawal")
        .in("status", ["completed", "rejected"])
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("admin_audit_logs")
        .select("target_id")
        .eq("action", "deposit.approved")
        .limit(1000),
    ]);

    const rows = [...(deposits.data ?? []), ...(withdrawals.data ?? [])];
    const ids = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
    const { data: profiles } = ids.length
      ? await supabase.from("profiles").select("id,member_id").in("id", ids)
      : { data: [] };
    const memberMap = new Map((profiles ?? []).map((p) => [p.id, p.member_id]));
    const adminApprovedIds = new Set(
      (approvals.data ?? [])
        .map((row) => String(row.target_id ?? ""))
        .filter(Boolean),
    );

    const mapRows = (data: typeof rows, isDeposit: boolean) =>
      data.map((row) => ({
        id: row.id,
        user_id: row.user_id,
        amount: Number(row.amount),
        status: row.status,
        description: row.description ?? null,
        transaction_ref: row.transaction_ref ?? null,
        proof_url: row.proof_url ?? null,
        approvalSource: (() => {
          if (!isDeposit || row.status !== "completed") return null;
          const source = String(row.approval_source ?? "").toLowerCase();
          if (source === "api" || source === "admin") return source;
          return adminApprovedIds.has(row.id) ? "admin" : null;
        })() as "api" | "admin" | null,
        created_at: row.created_at,
        member_id: memberMap.get(row.user_id) ?? null,
      }));

    if (!deposits.error) setDepositHistory(mapRows(deposits.data ?? [], true));
    if (!withdrawals.error)
      setWithdrawalHistory(mapRows(withdrawals.data ?? [], false));
  };

  const loadVerificationLogs = async () => {
    const { data, error } = await supabase
      .from("deposit_verification_logs")
      .select(
        "id,user_id,amount,transaction_ref,proof_url,reason,outcome,created_at",
      )
      .order("created_at", { ascending: false })
      .limit(50);
    // The table only exists after DEPOSIT_VERIFICATION_LOG.sql has been run.
    if (error) return;
    const rows = (data ?? []).map((row) => ({
      ...row,
      amount: Number(row.amount) || 0,
      member_id: null,
    }));
    setVerificationLogs(rows);
    const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    if (userIds.length === 0) return;
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id,member_id")
      .in("id", userIds);
    const memberMap = new Map((profiles ?? []).map((p) => [p.id, p.member_id]));
    setVerificationLogs(
      rows.map((r) => ({ ...r, member_id: memberMap.get(r.user_id) ?? null })),
    );
  };

  const approveRecharge = async (id: string) => {
    const { error } = await supabase.rpc("approve_recharge", {
      p_ledger_id: id,
    });
    if (error) {
      toast.error("Could not approve deposit", { description: error.message });
      return;
    }
    toast.success("Deposit approved and balance credited");
    await loadPendingRecharges();
    await loadLedgerHistory();
    await loadOverviewStats();
  };

  const rejectRecharge = async (id: string) => {
    const { error } = await supabase.rpc("reject_recharge", {
      p_ledger_id: id,
    });
    if (error) {
      toast.error("Could not reject deposit", { description: error.message });
      return;
    }
    await logAdmin("deposit.rejected", { type: "wallet_ledger", id });
    toast("Deposit rejected");
    await loadPendingRecharges();
    await loadLedgerHistory();
    await loadOverviewStats();
  };

  const approveWithdrawal = async (id: string) => {
    const { error } = await supabase.rpc("approve_withdrawal", {
      p_ledger_id: id,
    });
    if (error) {
      toast.error("Could not approve withdrawal", {
        description: error.message,
      });
      return;
    }
    await logAdmin("withdrawal.approved", { type: "wallet_ledger", id });
    toast.success("Withdrawal approved and balance updated");
    await loadPendingWithdrawals();
    await loadLedgerHistory();
    await loadOverviewStats();
  };

  const rejectWithdrawal = async (id: string) => {
    const { error } = await supabase.rpc("reject_withdrawal", {
      p_ledger_id: id,
    });
    if (error) {
      toast.error("Could not reject withdrawal", {
        description: error.message,
      });
      return;
    }
    await logAdmin("withdrawal.rejected", { type: "wallet_ledger", id });
    toast("Withdrawal rejected");
    await loadPendingWithdrawals();
    await loadLedgerHistory();
    await loadOverviewStats();
  };

  const pendingPurchases = purchases.filter((p) => p.status === "Pending");
  const pendingMembers = team.filter((m) => m.status === "Pending");

  // Secondary sections live behind the mobile "More" sheet.
  const moreTabs = tabs.filter(
    (entry) =>
      entry.k !== "analytics" &&
      entry.k !== "users" &&
      entry.k !== "transactions",
  );
  const moreActive = moreTabs.some((entry) => entry.k === tab);
  const ledgerBadge = pendingRecharges.length + pendingWithdrawals.length;
  // The admin's definition of "balance left": money deposited minus money
  // already paid out. It is a cash-flow figure, not the wallet total.
  const balanceLeft = moneyTotals.deposited - moneyTotals.withdrawn;
  const completedDeposits = depositHistory.filter(
    (row) => row.status === "completed",
  );
  const completedWithdrawals = withdrawalHistory.filter(
    (row) => row.status === "completed",
  );
  const rejectedWithdrawals = withdrawalHistory.filter(
    (row) => row.status !== "completed",
  );
  const withdrawalRows =
    txStatus === "completed" ? completedWithdrawals : rejectedWithdrawals;
  const failedDepositRows = [
    ...verificationLogs.map((row) => ({
      id: `log-${row.id}`,
      amount: Number(row.amount) || 0,
      member: row.member_id || row.user_id,
      reference: row.transaction_ref,
      reason: row.reason,
      proofUrl: row.proof_url,
      createdAt: row.created_at,
      outcome: row.outcome === "rejected" ? "Rejected" : "Manual review",
      source: "Verification attempt",
    })),
    ...depositHistory
      .filter((row) => row.status !== "completed")
      .filter((row) => {
        const ref = (row.transaction_ref ?? "").trim().toUpperCase();
        if (!ref) return true;
        return !verificationLogs.some(
          (log) => (log.transaction_ref ?? "").trim().toUpperCase() === ref,
        );
      })
      .map((row) => ({
        id: `ledger-${row.id}`,
        amount: Math.abs(Number(row.amount) || 0),
        member: row.member_id || row.user_id,
        reference: row.transaction_ref,
        reason: row.description,
        proofUrl: row.proof_url,
        createdAt: row.created_at,
        outcome: "Rejected deposit",
        source: "Ledger",
      })),
  ].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const selectTab = (nextTab: Tab) => {
    setTab(nextTab);
    setSelectedUserId(null);
    setMoreOpen(false);
    setActiveOnly(false);
    setNewTodayOnly(false);
    // Land on the queue that actually needs attention instead of making the
    // admin hunt through every ledger sub-tab.
    if (nextTab === "transactions") {
      if (pendingRecharges.length > 0) {
        setTxTab("deposits");
        setTxStatus("pending");
      } else if (pendingWithdrawals.length > 0) {
        setTxTab("withdrawals");
        setTxStatus("pending");
      }
    }
    if (nextTab === "audit") void loadAuditLogs();
    if (nextTab === "giftcodes") void loadGiftCodes();
  };

  const addTask = () => {
    const reward = Number(draft.reward);
    if (!draft.title.trim()) {
      toast.error("Enter a task title");
      return;
    }
    if (!reward) {
      toast.error("Enter a reward amount");
      return;
    }
    actions.addTask(
      draft.title.trim(),
      draft.desc.trim() || "Complete this task to earn a reward.",
      reward,
    );
    void logAdmin("task.added", {
      type: "task",
      metadata: { title: draft.title.trim(), reward },
    });
    setDraft({ title: "", desc: "", reward: "" });
    toast.success("Bonus task added");
  };
  const approve = (id: string) => {
    actions.setTask(id, "Completed");
    void logAdmin("task.approved", { type: "task", id });
    toast.success("Reward approved");
  };
  const preview = [
    {
      label: "A-Level · 20 people",
      amount: dailyCommission(3000 * 20, bonus.level1),
    },
    {
      label: "B-Level · 40 people",
      amount: dailyCommission(3000 * 40, bonus.level2),
    },
    {
      label: "C-Level · 90 people",
      amount: dailyCommission(3000 * 90, bonus.level3),
    },
  ];
  const previewTotal = preview.reduce((sum, row) => sum + row.amount, 0);
  const isJoinedToday = (value: string | null | undefined) => {
    if (!value) return false;
    const joined = new Date(value);
    return !Number.isNaN(joined.getTime()) && todayKey(joined) === todayKey();
  };
  const filteredUsers = members
    .filter((u) => !activeOnly || (activePackageMap[u.id]?.length ?? 0) > 0)
    .filter((u) => !newTodayOnly || isJoinedToday(u.joined))
    .filter((u) =>
      `${u.id} ${u.name} ${u.phone}`
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
    );
  // Fallback for the Overview card when the installed totals RPC predates the
  // new_members_today field: count today's joins from the member directory.
  const newMembersToday =
    moneyTotals.newMembersToday ??
    members.filter((u) => isJoinedToday(u.joined)).length;
  const selectedUser = members.find((u) => u.id === selectedUserId) ?? null;
  const otherCredits =
    selectedUser?.history
      .filter((h) => h.amount > 0 && h.type !== "Deposit")
      .reduce((sum, h) => sum + h.amount, 0) ?? 0;
  // Money in, money out and what is left, so an admin can spot a member who
  // withdraws without ever depositing. Processing payouts are called out
  // separately instead of being silently counted as paid.
  const memberDeposits = selectedUser?.deposits ?? [];
  const memberDeposited = memberDeposits
    .filter((d) => d.status === "Completed")
    .reduce((sum, d) => sum + d.amount, 0);
  const memberWithdrawalRows =
    selectedUser?.history.filter((h) => h.type === "Withdrawal") ?? [];
  const memberWithdrawn = memberWithdrawalRows
    .filter((h) => h.status === "Completed")
    .reduce((sum, h) => sum + Math.abs(h.amount), 0);
  const memberWithdrawalProcessing = memberWithdrawalRows
    .filter((h) => h.status === "Pending")
    .reduce((sum, h) => sum + Math.abs(h.amount), 0);
  // Pending payouts stay inside wallet_balance until an admin approves them, so
  // show what is actually free after that reservation instead of the raw total.
  const memberSpendable = Math.max(
    0,
    (selectedUser?.balance ?? 0) - memberWithdrawalProcessing,
  );

  /** Approved purchases per member, so the directory can name each VIP level. */
  const loadActivePackageMap = async () => {
    const { data, error } = await supabase
      .from("purchases")
      .select("user_id,package_id")
      .eq("status", "approved");
    if (error) return;
    const map: Record<string, string[]> = {};
    for (const row of data ?? []) {
      const userId = String(row.user_id ?? "");
      const packageId = String(row.package_id ?? "");
      if (!userId || !packageId) continue;
      (map[userId] ??= []).push(packageId);
    }
    setActivePackageMap(map);
  };

  const loadMembers = async (silent = false) => {
    const { data, error } = await supabase.rpc("get_admin_members");
    if (error) {
      if (!silent) {
        toast.error("Failed to load member directory", {
          description: error.message,
        });
      }
      return;
    }
    const rows = (Array.isArray(data) ? data : (data?.members ?? [])) as Array<
      Record<string, unknown>
    >;
    const typed = rows.map((row) => ({
      id: String(row["id"] ?? ""),
      member_id: String(row["member_id"] ?? ""),
      phone: String(row["phone"] ?? ""),
      wallet_balance: Number(row["wallet_balance"] ?? 0),
      created_at: String(row["created_at"] ?? ""),
      is_banned: row["is_banned"] === true,
    }));
    setMembers(
      typed.map((row) => ({
        id: row.id,
        name: row.member_id || row.id,
        phone: row.phone,
        status: row.is_banned ? ("Banned" as const) : ("Active" as const),
        balance: row.wallet_balance,
        purchases: [],
        deposits: [],
        history: [],
        salaryPayouts: [],
        withdrawalProofs: [],
        joined: row.created_at,
      })),
    );
  };

  const loadMemberDetails = async (userId: string) => {
    const [purchaseResult, ledgerResult, salaryResult, proofResult] =
      await Promise.all([
        supabase
          .from("purchases")
          .select("id,package_id,status,created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase
          .from("wallet_ledger")
          .select(
            "id,amount,type,status,description,transaction_ref,reference_id,approval_source,created_at",
          )
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(200),
        // Monthly salary log (MONTHLY_SALARY.sql). Admins may read every row;
        // a database without the table yet simply returns an error we ignore.
        supabase
          .from("monthly_salary_payouts")
          .select(
            "id,period_month,position_name,direct_active,subordinate_active,total_active,amount,created_at",
          )
          .eq("user_id", userId)
          .order("period_month", { ascending: false })
          .limit(24),
        // Withdrawal proof screenshots (WITHDRAWAL_PROOF.sql).
        supabase
          .from("withdrawal_proofs")
          .select(
            "id,withdrawal_id,image_path,status,spin_granted,submitted_at",
          )
          .eq("user_id", userId)
          .order("submitted_at", { ascending: false })
          .limit(24),
      ]);

    if (purchaseResult.error || ledgerResult.error) {
      toast.error("Failed to load member transactions", {
        description:
          purchaseResult.error?.message ?? ledgerResult.error?.message ?? "",
      });
      return;
    }

    const ledgerRows = ledgerResult.data ?? [];
    const purchases: AdminUser["purchases"] = (purchaseResult.data ?? []).map(
      (row) => ({
        id: String(row.id),
        applianceId: String(row.package_id ?? ""),
        status: purchaseStatus(row.status),
        date: String(row.created_at ?? ""),
      }),
    );
    const referenceOf = (row: (typeof ledgerRows)[number]) =>
      row.transaction_ref
        ? String(row.transaction_ref)
        : row.reference_id
          ? String(row.reference_id)
          : null;

    const deposits: AdminUser["deposits"] = ledgerRows
      .filter((row) =>
        ["recharge", "deposit"].includes(String(row.type ?? "").toLowerCase()),
      )
      .map((row) => ({
        id: String(row.id),
        amount: Math.abs(Number(row.amount) || 0),
        date: String(row.created_at ?? ""),
        method:
          String(row.description ?? "").match(/via\s+([A-Za-z0-9]+)/i)?.[1] ??
          "CBE",
        status: ledgerStatus(row.status),
        reference: referenceOf(row),
        approvalSource:
          row.approval_source === "api" || row.approval_source === "admin"
            ? row.approval_source
            : null,
        description: row.description ? String(row.description) : null,
      }));

    const history: AdminUser["history"] = ledgerRows.map((row) => ({
      id: String(row.id),
      type: ledgerTxType(row.type, row.description),
      amount: Number(row.amount) || 0,
      date: String(row.created_at ?? ""),
      status: ledgerStatus(row.status),
      reference: referenceOf(row),
      description: row.description ? String(row.description) : null,
    }));

    const salaryPayouts: AdminUser["salaryPayouts"] = (
      salaryResult.data ?? []
    ).map((row) => ({
      id: String(row.id),
      period: String(row.period_month ?? "").slice(0, 7),
      position: String(row.position_name ?? ""),
      directActive: Number(row.direct_active) || 0,
      subordinateActive: Number(row.subordinate_active) || 0,
      totalActive: Number(row.total_active) || 0,
      amount: Number(row.amount) || 0,
      date: String(row.created_at ?? ""),
    }));

    const ledgerById = new Map(ledgerRows.map((row) => [String(row.id), row]));
    const withdrawalProofs: AdminUser["withdrawalProofs"] = (
      proofResult.data ?? []
    ).map((row) => {
      const ledger = ledgerById.get(String(row.withdrawal_id));
      return {
        id: String(row.id),
        withdrawalId: String(row.withdrawal_id),
        imagePath: String(row.image_path),
        status:
          row.status === "approved"
            ? ("approved" as const)
            : row.status === "rejected"
              ? ("rejected" as const)
              : ("pending" as const),
        spinGranted: row.spin_granted === true,
        amount: Math.abs(Number(ledger?.amount) || 0),
        date: String(ledger?.created_at ?? row.submitted_at ?? ""),
        submittedAt: String(row.submitted_at ?? ""),
      };
    });

    setMembers((current) =>
      current.map((user) =>
        user.id === userId
          ? {
              ...user,
              purchases,
              deposits,
              history,
              salaryPayouts,
              withdrawalProofs,
            }
          : user,
      ),
    );
  };

  /**
   * Members log in with a phone number and cannot receive an email reset link.
   * An admin creates a one-time code here and shares it with the member, who
   * sets their own new password on /forgot-password.
   */
  const createResetCode = async () => {
    const user = selectedUser;
    if (!user || creatingReset) return;
    setCreatingReset(true);
    const { data, error } = await supabase.rpc(
      "admin_create_member_reset_code",
      { p_user_id: user.id },
    );
    setCreatingReset(false);

    if (error) {
      const missing = /find the function|does not exist|schema cache/i.test(
        error.message,
      );
      toast.error("Could not create reset code", {
        description: missing
          ? "Please run PASSWORD_RESET.sql in Supabase."
          : error.message,
      });
      return;
    }

    const row = data as { code?: string; expires_at?: string } | null;
    setResetCode({
      code: String(row?.code ?? ""),
      expiresAt: String(row?.expires_at ?? ""),
    });
    void logAdminAction("member.password_reset_code", {
      type: "profiles",
      id: user.id,
      memberId: user.name,
    });
    toast.success("Reset code created", {
      description: "Share it with the member - it expires in 30 minutes.",
    });
  };

  /**
   * Admin review of a withdrawal payment screenshot. Approving grants the
   * member +1 lucky-wheel spin (see WITHDRAWAL_PROOF.sql); submitting alone
   * never credits anything.
   */
  const reviewWithdrawalProof = async (
    proofId: string,
    approve: boolean,
    memberId: string,
  ) => {
    const { error } = await supabase.rpc("review_withdrawal_proof", {
      p_proof_id: proofId,
      p_approve: approve,
    });
    if (error) {
      const missing = /find the function|does not exist|schema cache/i.test(
        error.message,
      );
      toast.error("Could not review proof", {
        description: missing
          ? "Please run WITHDRAWAL_PROOF.sql in Supabase."
          : error.message,
      });
      return;
    }
    void logAdminAction(
      approve
        ? "member.withdrawal_proof_approved"
        : "member.withdrawal_proof_rejected",
      {
        type: "withdrawal_proofs",
        id: proofId,
        memberId,
      },
    );
    toast.success(
      approve ? "Proof approved — +1 spin granted" : "Proof rejected",
    );
    if (selectedUser) void loadMemberDetails(selectedUser.id);
  };

  /** Admin credit/debit. Writes to Supabase through the adjust_balance RPC. */
  const adjustMemberBalance = async (direction: "credit" | "debit") => {
    const user = selectedUser;
    if (!user) return;
    const amount = Number(adjustment);
    if (!amount) {
      toast.error("Enter an amount");
      return;
    }
    const signed = direction === "credit" ? amount : -amount;
    const { data, error } = await supabase.rpc("adjust_balance", {
      p_user_id: user.id,
      p_amount: signed,
    });
    if (error) {
      const missing = /find the function|does not exist|schema cache/i.test(
        error.message,
      );
      toast.error("Balance adjustment failed", {
        description: missing
          ? "Run AUTO_APPROVE_RECHARGE.sql in Supabase to install adjust_balance."
          : error.message,
      });
      return;
    }
    const newBalance = Number(data);
    if (Number.isFinite(newBalance)) {
      setMembers((current) =>
        current.map((m) =>
          m.id === user.id ? { ...m, balance: newBalance } : m,
        ),
      );
    }
    setAdjustment("");
    toast.success(
      direction === "credit"
        ? `${etb(amount)} credited`
        : `${etb(amount)} removed`,
    );
    await loadMembers();
    await loadMemberDetails(user.id);
    await loadLedgerHistory();
  };

  /** Admin-only: ban or restore a member. Persisted through set_member_ban. */
  const toggleMemberBan = async (user: AdminUser) => {
    if (banBusy) return;
    const shouldBan = user.status !== "Banned";
    setBanBusy(true);
    const { data, error } = await supabase.rpc("set_member_ban", {
      p_user_id: user.id,
      p_banned: shouldBan,
    });
    setBanBusy(false);

    if (error) {
      const missing = /find the function|does not exist|schema cache/i.test(
        error.message,
      );
      toast.error("Could not update member", {
        description: missing
          ? "Run MEMBER_BAN.sql in Supabase to install set_member_ban."
          : error.message,
      });
      return;
    }

    const returned =
      data && typeof data === "object" && "is_banned" in data
        ? Boolean((data as { is_banned?: unknown }).is_banned)
        : shouldBan;
    const status: AdminUser["status"] = returned ? "Banned" : "Active";

    setMembers((current) =>
      current.map((member) =>
        member.id === user.id ? { ...member, status } : member,
      ),
    );
    actions.setUserStatus(user.id, status);
    await logAdmin(returned ? "member.banned" : "member.restored", {
      type: "member",
      id: user.id,
      metadata: { name: user.name },
    });
    toast.success(`${user.name} ${returned ? "banned" : "restored"}`, {
      description: returned
        ? "They can no longer claim income, buy packages or withdraw."
        : "Full access restored.",
    });
  };

  /** Admin activates an approved package for the selected member. */
  const activateMemberPackage = async () => {
    const user = selectedUser;
    if (!user) return;
    if (!activationPackageId) {
      toast.error("Choose a package first");
      return;
    }
    if (activating) return;
    setActivating(true);
    const { error } = await supabase.rpc("admin_activate_package", {
      p_user_id: user.id,
      p_package_id: activationPackageId,
      p_charge: chargeWallet,
    });
    setActivating(false);
    if (error) {
      const missing = /find the function|does not exist|schema cache/i.test(
        error.message,
      );
      toast.error("Could not activate package", {
        description: missing
          ? "Run ADMIN_ACTIVATE_PACKAGE.sql in Supabase to install admin_activate_package."
          : error.message,
      });
      return;
    }
    const packageName =
      packages.find((p) => p.id === activationPackageId)?.name ??
      activationPackageId;
    toast.success("Package activated", {
      description: chargeWallet
        ? `${packageName} is now active for ${user.name} and the price was charged to their wallet.`
        : `${packageName} is now active for ${user.name}. No charge was made.`,
    });
    setActivationPackageId("");
    setChargeWallet(false);
    await loadMembers();
    await loadMemberDetails(user.id);
    await loadLedgerHistory();
    await loadActivePackageMap();
  };

  /** Today's approved money counted in the browser (EAT day window). */
  const ledgerTodayTotals = useCallback(async () => {
    const start = new Date(`${todayKey()}T00:00:00+03:00`).toISOString();
    const [{ data: deposits }, { data: withdrawals }] = await Promise.all([
      supabase
        .from("wallet_ledger")
        .select("user_id,amount")
        .in("type", ["deposit", "recharge"])
        .eq("status", "completed")
        .gte("created_at", start),
      supabase
        .from("wallet_ledger")
        .select("amount")
        .eq("type", "withdrawal")
        .eq("status", "completed")
        .gte("created_at", start),
    ]);
    const depositRows = deposits ?? [];
    const withdrawalRows = withdrawals ?? [];
    return {
      depositedToday: depositRows.reduce(
        (sum, row) => sum + Math.abs(Number(row.amount) || 0),
        0,
      ),
      depositorsToday: new Set(depositRows.map((row) => row.user_id)).size,
      depositsToday: depositRows.length,
      withdrawnToday: withdrawalRows.reduce(
        (sum, row) => sum + Math.abs(Number(row.amount) || 0),
        0,
      ),
      payoutsToday: withdrawalRows.length,
    };
  }, []);

  const loadOverviewStats = useCallback(async () => {
    const [{ count }, totals] = await Promise.all([
      supabase
        .from("purchases")
        .select("id", { count: "exact", head: true })
        .eq("status", "approved"),
      supabase.rpc("get_admin_money_totals"),
    ]);
    setActivePackages(count ?? 0);

    if (!totals.error && totals.data) {
      const row = totals.data as Record<string, unknown>;
      // Count today's approved money from the ledger when the installed RPC is
      // older and does not return it, so the counter is never blank.
      const hasToday = row["deposited_today"] !== undefined;
      const today = hasToday
        ? {
            depositedToday: Math.abs(Number(row["deposited_today"] ?? 0)),
            depositorsToday: Number(row["depositors_today"] ?? 0),
            depositsToday: Number(row["deposits_today"] ?? 0),
            withdrawnToday: Math.abs(Number(row["withdrawn_today"] ?? 0)),
            payoutsToday: Number(row["payouts_today"] ?? 0),
          }
        : await ledgerTodayTotals();

      // Same for the all-time deposit count: fall back to a cheap head count.
      let depositCount = Number(row["deposit_count"]);
      if (!Number.isFinite(depositCount)) {
        const { count: depositRows } = await supabase
          .from("wallet_ledger")
          .select("id", { count: "exact", head: true })
          .in("type", ["deposit", "recharge"])
          .eq("status", "completed");
        depositCount = depositRows ?? 0;
      }

      setMoneyTotals({
        deposited: Math.abs(Number(row["deposited"] ?? 0)),
        withdrawn: Math.abs(Number(row["withdrawn"] ?? 0)),
        depositors: Number(row["depositors"] ?? 0),
        deposits: depositCount,
        payouts: Number(row["payouts"] ?? 0),
        newMembersToday:
          row["new_members_today"] !== undefined
            ? Number(row["new_members_today"] ?? 0)
            : null,
        ...today,
      });
      return;
    }

    // Fallback before ADMIN_MONEY_TOTALS.sql is run: sum what the browser can
    // read. The balance is left unknown and filled from the member rows.
    const [{ data: deposits }, { data: withdrawals }] = await Promise.all([
      supabase
        .from("wallet_ledger")
        .select("user_id,amount,created_at")
        .in("type", ["deposit", "recharge"])
        .eq("status", "completed"),
      supabase
        .from("wallet_ledger")
        .select("amount,created_at")
        .eq("type", "withdrawal")
        .eq("status", "completed"),
    ]);
    const depositRows = deposits ?? [];
    const withdrawalRows = withdrawals ?? [];
    const today = todayKey();
    const isToday = (value: string | null) =>
      Boolean(value) && todayKey(new Date(String(value))) === today;
    const depositsToday = depositRows.filter((row) => isToday(row.created_at));
    const withdrawalsToday = withdrawalRows.filter((row) =>
      isToday(row.created_at),
    );
    setMoneyTotals({
      deposited: depositRows.reduce(
        (sum, row) => sum + Math.abs(Number(row.amount) || 0),
        0,
      ),
      withdrawn: withdrawalRows.reduce(
        (sum, row) => sum + Math.abs(Number(row.amount) || 0),
        0,
      ),
      depositors: new Set(depositRows.map((row) => row.user_id)).size,
      deposits: depositRows.length,
      payouts: withdrawalRows.length,
      depositedToday: depositsToday.reduce(
        (sum, row) => sum + Math.abs(Number(row.amount) || 0),
        0,
      ),
      depositorsToday: new Set(depositsToday.map((row) => row.user_id)).size,
      depositsToday: depositsToday.length,
      withdrawnToday: withdrawalsToday.reduce(
        (sum, row) => sum + Math.abs(Number(row.amount) || 0),
        0,
      ),
      payoutsToday: withdrawalsToday.length,
      newMembersToday: null,
    });
  }, [ledgerTodayTotals]);

  useEffect(() => {
    void loadMembers();
    void loadActivePackageMap();
  }, []);

  // Live Overview counters. Another admin may approve a deposit at any moment,
  // so the card is re-read when the tab opens, whenever the window regains
  // focus, every 15 seconds while it is open, and whenever wallet_ledger
  // changes (realtime is optional — polling covers installs without it).
  // New registrations between polls are picked up by refreshing the directory.
  useEffect(() => {
    if (tab !== "analytics") return;
    void loadOverviewStats();
    void loadMembers(true);

    const refreshAll = () => {
      void loadOverviewStats();
      void loadMembers(true);
    };

    const timer = window.setInterval(refreshAll, 15_000);

    const refresh = () => {
      if (document.visibilityState === "visible") refreshAll();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);

    const channel = supabase
      .channel(`admin_money_totals_${Date.now()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "wallet_ledger" },
        () => void loadOverviewStats(),
      )
      .subscribe();

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      void supabase.removeChannel(channel);
    };
  }, [tab, loadOverviewStats]);

  // Clear member-specific inputs whenever the admin opens a different member.
  useEffect(() => {
    setAdjustment("");
    setActivationPackageId("");
    setChargeWallet(false);
    setResetCode(null);
  }, [selectedUserId]);

  useEffect(() => {
    // Pending deposits live in wallet_ledger, not a "recharges" table. Refresh
    // the review queue whenever a recharge row changes (realtime is optional —
    // the focus/poll refresh below still covers installs without it).
    const channel = supabase
      .channel("admin_pending_recharges")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "wallet_ledger",
          filter: "type=eq.recharge",
        },
        () => {
          void loadPendingRecharges();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    void loadPendingRecharges();
    void loadPendingWithdrawals();
    void loadLedgerHistory();
    void loadVerificationLogs();
    void loadAuditLogs();
  }, []);

  return (
    <div className="min-h-screen bg-surface pb-24 lg:pb-0">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo className="h-8" />
            <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
              Admin
            </span>
            <span className="hidden text-sm text-muted-foreground sm:block">
              Operations console
            </span>
            {adminEmail ? (
              <span className="hidden max-w-[10rem] truncate text-xs text-muted-foreground md:inline">
                {adminEmail}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-muted-foreground md:block">
              {fmtDate(new Date().toISOString())}
            </span>
            <button
              type="button"
              onClick={() => void exitToAuth()}
              className="press rounded-lg bg-secondary px-3 py-1.5 text-sm font-semibold"
            >
              Exit
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="press rounded-lg bg-destructive px-3 py-1.5 text-sm font-semibold text-destructive-foreground"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-6">
        <nav
          aria-label="Admin sections"
          className="hidden lg:sticky lg:top-20 lg:flex lg:h-fit lg:flex-col lg:gap-2"
        >
          {tabs.map(({ k, l, i: Icon }) => (
            <button
              key={k}
              onClick={() => selectTab(k)}
              className={`press flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold ${tab === k ? "bg-primary text-primary-foreground" : "bg-card shadow-card"}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {l}
              {k === "appliances" && pendingPurchases.length > 0 && (
                <span className="ml-auto rounded-full bg-warning/20 px-1.5 text-[11px] font-bold text-primary">
                  {pendingPurchases.length}
                </span>
              )}
              {k === "users" && pendingMembers.length > 0 && (
                <span className="ml-auto rounded-full bg-warning/20 px-1.5 text-[11px] font-bold text-primary">
                  {pendingMembers.length}
                </span>
              )}
            </button>
          ))}
        </nav>

        <main key={tab} className="rise min-w-0 space-y-4">
          {tab === "analytics" && (
            <>
              <section className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-accent">
                      Overview
                    </p>
                    <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-primary">
                      Operations snapshot
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Live counters across deposits, packages and review queues.
                    </p>
                  </div>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1 text-[11px] font-bold text-success"
                    title="Refreshes every 15 seconds, on focus, and when a deposit or withdrawal changes"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />{" "}
                    Live data
                  </span>
                </div>

                {/* Money in, money out, and what is still with members. */}
                <div className="relative overflow-hidden rounded-3xl bg-primary p-5 text-primary-foreground shadow-card sm:p-6">
                  <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-accent/20 blur-3xl" />
                  <div className="relative">
                    <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-accent">
                      <ReceiptText className="h-4 w-4" />
                      Money flow
                    </p>

                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <div className="rounded-2xl bg-white/10 p-3">
                        <p className="text-[11px] font-semibold text-primary-foreground/70">
                          Total deposited
                        </p>
                        <p className="mt-1 break-words text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl">
                          {etb(moneyTotals.deposited)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-primary-foreground/60">
                          All time · {moneyTotals.deposits.toLocaleString()}{" "}
                          {moneyTotals.deposits === 1 ? "deposit" : "deposits"}{" "}
                          by {moneyTotals.depositors.toLocaleString()}{" "}
                          {moneyTotals.depositors === 1 ? "member" : "members"}
                        </p>
                        {moneyTotals.depositedToday !== null && (
                          <p className="mt-1.5 rounded-full bg-accent/20 px-2 py-0.5 text-center text-[11px] font-bold text-accent">
                            Today ·{" "}
                            {(moneyTotals.depositsToday ?? 0).toLocaleString()}{" "}
                            {moneyTotals.depositsToday === 1
                              ? "deposit"
                              : "deposits"}{" "}
                            by{" "}
                            {(
                              moneyTotals.depositorsToday ?? 0
                            ).toLocaleString()}{" "}
                            {moneyTotals.depositorsToday === 1
                              ? "member"
                              : "members"}{" "}
                            · {etb(moneyTotals.depositedToday)}
                          </p>
                        )}
                      </div>

                      <div className="rounded-2xl bg-white/10 p-3">
                        <p className="text-[11px] font-semibold text-primary-foreground/70">
                          Total withdrawn
                        </p>
                        <p className="mt-1 break-words text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl">
                          {etb(moneyTotals.withdrawn)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-primary-foreground/60">
                          All time · {moneyTotals.payouts.toLocaleString()}{" "}
                          {moneyTotals.payouts === 1 ? "payout" : "payouts"}
                        </p>
                        {moneyTotals.withdrawnToday !== null && (
                          <p className="mt-1.5 rounded-full bg-accent/20 px-2 py-0.5 text-center text-[11px] font-bold text-accent">
                            Today ·{" "}
                            {(moneyTotals.payoutsToday ?? 0).toLocaleString()}{" "}
                            {moneyTotals.payoutsToday === 1
                              ? "payout"
                              : "payouts"}{" "}
                            · {etb(moneyTotals.withdrawnToday)}
                          </p>
                        )}
                      </div>

                      <div className="col-span-2 rounded-2xl bg-white/10 p-3 ring-1 ring-accent/40 sm:col-span-1">
                        <p className="text-[11px] font-semibold text-primary-foreground/70">
                          Balance left
                        </p>
                        <p className="mt-1 break-words text-xl font-extrabold tracking-tight text-accent tabular-nums sm:text-2xl">
                          {etb(balanceLeft)}
                        </p>
                        <p className="mt-0.5 break-words text-[11px] text-primary-foreground/60">
                          {etb(moneyTotals.deposited)} −{" "}
                          {etb(moneyTotals.withdrawn)}
                        </p>
                      </div>
                    </div>

                    <p className="mt-3 text-[11px] text-primary-foreground/60">
                      {members.length.toLocaleString()} members · pending
                      withdrawals are deducted once approved
                    </p>
                  </div>
                </div>

                {/* Actionable queue cards, two-up on phones and five-up on desktop. */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                  {[
                    {
                      i: Users,
                      l: "New members today",
                      v: newMembersToday.toLocaleString(),
                      s: `Registered today · ${members.length.toLocaleString()} total`,
                      tint: "bg-tint-orange",
                      to: "users" as Tab,
                      targetTab: null,
                      targetStatus: null,
                      activePackagesOnly: false,
                      onlyNewToday: true,
                      wide: true,
                    },
                    {
                      i: ShoppingBag,
                      l: "Active packages",
                      v: activePackages.toLocaleString(),
                      s: "Approved purchases",
                      tint: "bg-tint-green",
                      to: "users" as Tab,
                      targetTab: null,
                      targetStatus: null,
                      activePackagesOnly: true,
                      onlyNewToday: false,
                      wide: false,
                    },
                    {
                      i: Wallet,
                      l: "Pending deposits",
                      v: pendingRecharges.length.toLocaleString(),
                      s: "Awaiting approval",
                      tint: "bg-tint-orange",
                      to: "transactions" as Tab,
                      targetTab: "deposits" as TxTab,
                      targetStatus: "pending" as TxStatus,
                      activePackagesOnly: false,
                      onlyNewToday: false,
                      wide: false,
                    },
                    {
                      i: ArrowUpRight,
                      l: "Pending withdrawals",
                      v: pendingWithdrawals.length.toLocaleString(),
                      s: "Awaiting approval",
                      tint: "bg-tint-navy",
                      to: "transactions" as Tab,
                      targetTab: "withdrawals" as TxTab,
                      targetStatus: "pending" as TxStatus,
                      activePackagesOnly: false,
                      onlyNewToday: false,
                      wide: false,
                    },
                    {
                      i: ReceiptText,
                      l: "Deposit attempts",
                      v: verificationLogs.length.toLocaleString(),
                      s: "Review log · nothing auto-credited",
                      tint: "bg-tint-rose",
                      to: "transactions" as Tab,
                      targetTab: "deposits" as TxTab,
                      targetStatus: "failed" as TxStatus,
                      activePackagesOnly: false,
                      onlyNewToday: false,
                      wide: false,
                    },
                  ].map(
                    ({
                      i: Icon,
                      l,
                      v,
                      s,
                      tint,
                      to,
                      targetTab,
                      targetStatus,
                      activePackagesOnly,
                      onlyNewToday,
                      wide,
                    }) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => {
                          setTab(to);
                          setActiveOnly(activePackagesOnly);
                          setNewTodayOnly(onlyNewToday);
                          setSelectedUserId(null);
                          if (targetTab && targetStatus) {
                            setTxTab(targetTab);
                            setTxStatus(targetStatus);
                          }
                        }}
                        className={`press group rounded-2xl bg-card p-4 text-left shadow-card transition-shadow hover:shadow-lift ${wide ? "col-span-2 lg:col-span-1" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-muted-foreground">
                            {l}
                          </p>
                          <span
                            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-primary ${tint}`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                        </div>
                        <p className="mt-3 text-2xl font-extrabold tracking-tight text-primary tabular-nums">
                          {v}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {s}
                        </p>
                      </button>
                    ),
                  )}
                </div>
              </section>

              <div className="grid gap-3 lg:grid-cols-2">
                <div className={card}>
                  <p className="flex items-center gap-2 font-bold">
                    <TrendingUp className="h-4 w-4 text-accent" />
                    Commission rules in effect
                  </p>
                  <div className="mt-3 divide-y rounded-xl bg-surface px-3 text-sm">
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span>Recruitment bonus · direct (by package)</span>
                      <span className="font-bold text-primary">
                        200 / 500 / 1,000 / 1,500 ETB
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span>Daily commission · A / B / C</span>
                      <span className="font-bold text-primary">
                        {referral.dailyCommissionPercentByLevel.join(" / ")}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span>Commission basis</span>
                      <span className="font-bold text-primary">
                        Real daily claims
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span>Credit timing</span>
                      <span className="font-bold text-primary">
                        On Team page claim
                      </span>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Daily commission is earned the moment a downline member
                    claims daily income and is added to the wallet when the
                    inviter taps Claim on the My Team page — no task claim and
                    no VIP gate. Each package pays on its{" "}
                    {rewardRules.packageDurationDays} claim days, and every
                    credit names the member and level it came from.
                  </p>
                </div>

                <div className={card}>
                  <p className="flex items-center gap-2 font-bold">
                    <Clock3 className="h-4 w-4 text-accent" />
                    Needs attention
                  </p>
                  <p className="mt-3 text-xs font-semibold text-muted-foreground">
                    PENDING PACKAGE REQUESTS · {pendingPurchases.length}
                  </p>
                  {pendingPurchases.length === 0 ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Nothing to review.
                    </p>
                  ) : (
                    pendingPurchases.slice(0, 3).map((p) => (
                      <div
                        key={p.id}
                        className="mt-2 flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="min-w-0 truncate">
                          {packages.find((a) => a.id === p.applianceId)?.name} ·{" "}
                          {p.method}
                        </span>
                        <button
                          onClick={() => {
                            actions.setPurchaseStatus(p.id, "Approved");
                            void logAdmin("purchase.approved", {
                              type: "purchase",
                              id: p.id,
                            });
                            toast.success("Purchase approved");
                          }}
                          className="shrink-0 rounded-lg bg-success px-2 py-1 text-xs font-bold text-success-foreground"
                        >
                          Approve
                        </button>
                      </div>
                    ))
                  )}
                  <p className="mt-4 text-xs font-semibold text-muted-foreground">
                    PENDING MEMBERS · {pendingMembers.length}
                  </p>
                  {pendingMembers.length === 0 ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Nothing to review.
                    </p>
                  ) : (
                    pendingMembers.map((m) => (
                      <div
                        key={m.name}
                        className="mt-2 flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="min-w-0 truncate">
                          {m.name} · level {m.level} · VIP {m.vip}
                        </span>
                        <button
                          onClick={() => {
                            actions.setTeamMemberStatus(m.name, "Active");
                            toast.success(`${m.name} approved`);
                          }}
                          className="shrink-0 rounded-lg bg-success px-2 py-1 text-xs font-bold text-success-foreground"
                        >
                          Approve
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {tab === "users" &&
            (selectedUser ? (
              <div className="space-y-4">
                <button
                  onClick={() => setSelectedUserId(null)}
                  className="press flex items-center gap-1.5 rounded-lg bg-secondary px-3 py-2 text-sm font-semibold"
                >
                  <ArrowLeft className="h-4 w-4" />
                  All members
                </button>

                <div
                  className={`${card} flex flex-wrap items-center justify-between gap-3`}
                >
                  <div>
                    <p className="flex items-center gap-2 font-bold">
                      {selectedUser.name}
                      {selectedUser.status === "Banned" && (
                        <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-bold text-destructive">
                          Banned
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {selectedUser.id} · joined {fmtDate(selectedUser.joined)}{" "}
                      · {selectedUser.phone}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={banBusy}
                    onClick={() => void toggleMemberBan(selectedUser)}
                    className={`press flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-60 ${selectedUser.status === "Banned" ? "bg-success text-success-foreground" : "bg-secondary text-destructive"}`}
                  >
                    {selectedUser.status === "Banned" ? (
                      <RotateCcw className="h-3.5 w-3.5" />
                    ) : (
                      <Ban className="h-3.5 w-3.5" />
                    )}
                    {banBusy
                      ? "Saving…"
                      : selectedUser.status === "Banned"
                        ? "Restore"
                        : "Ban"}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                  <div className={card}>
                    <p className="text-xs text-muted-foreground">Deposited</p>
                    <p className="mt-1 break-words text-lg font-extrabold text-primary tabular-nums sm:text-xl">
                      {etb(memberDeposited)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Completed CBE recharges
                    </p>
                  </div>
                  <div className={card}>
                    <p className="text-xs text-muted-foreground">Withdrawn</p>
                    <p className="mt-1 break-words text-lg font-extrabold tabular-nums sm:text-xl">
                      {etb(memberWithdrawn)}
                    </p>
                    <p
                      className={`mt-1 text-[11px] ${
                        memberWithdrawalProcessing > 0
                          ? "font-bold text-warning"
                          : "text-muted-foreground"
                      }`}
                    >
                      {memberWithdrawalProcessing > 0
                        ? `${etb(memberWithdrawalProcessing)} processing`
                        : "Paid out"}
                    </p>
                  </div>
                  <div className={card}>
                    <p className="text-xs text-muted-foreground">
                      Deposits − paid
                    </p>
                    <p className="mt-1 break-words text-lg font-extrabold text-primary tabular-nums sm:text-xl">
                      {etb(memberDeposited - memberWithdrawn)}
                    </p>
                    <p className="mt-1 break-words text-[11px] text-muted-foreground">
                      {etb(memberDeposited)} − {etb(memberWithdrawn)} · not
                      wallet
                    </p>
                  </div>
                  <div className={card}>
                    <p className="text-xs text-muted-foreground">
                      Wallet balance
                    </p>
                    <p className="mt-1 break-words text-lg font-extrabold tabular-nums sm:text-xl">
                      {etb(selectedUser.balance)}
                    </p>
                    <p
                      className={`mt-1 break-words text-[11px] ${
                        memberWithdrawalProcessing > 0
                          ? "font-bold text-warning"
                          : "text-muted-foreground"
                      }`}
                    >
                      {memberWithdrawalProcessing > 0
                        ? `${etb(memberWithdrawalProcessing)} reserved · ${etb(memberSpendable)} free`
                        : "Spendable now"}
                    </p>
                  </div>
                  <div className={`${card} col-span-2 lg:col-span-1`}>
                    <p className="text-xs text-muted-foreground">
                      Active packages
                    </p>
                    <p className="mt-1 text-lg font-extrabold tabular-nums sm:text-xl">
                      {
                        selectedUser.purchases.filter(
                          (p) => p.status === "Approved",
                        ).length
                      }
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Approved purchases
                    </p>
                  </div>
                </div>

                <div className={card}>
                  <p className="font-bold">Adjust balance</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Manual wallet corrections only. Verified CBE deposits are
                    listed separately.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <input
                      inputMode="numeric"
                      value={adjustment}
                      onChange={(e) =>
                        setAdjustment(e.target.value.replace(/\D/g, ""))
                      }
                      placeholder="Amount (ETB)"
                      className="min-w-0 flex-1 rounded-xl border bg-surface px-4 py-2.5"
                    />
                    <button
                      onClick={() => void adjustMemberBalance("credit")}
                      className="press flex items-center gap-1.5 rounded-xl bg-success px-4 py-2.5 text-sm font-bold text-success-foreground"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                      Add
                    </button>
                    <button
                      onClick={() => void adjustMemberBalance("debit")}
                      className="press flex items-center gap-1.5 rounded-xl bg-secondary px-4 py-2.5 text-sm font-bold text-destructive"
                    >
                      <ArrowDownRight className="h-4 w-4" />
                      Remove
                    </button>
                  </div>
                </div>

                <div className={card}>
                  <p className="font-bold">Login password</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Members log in with a phone number, so they cannot receive
                    an email reset link. Create a one-time code and send it to
                    the member.
                  </p>
                  <button
                    onClick={() => void createResetCode()}
                    disabled={creatingReset}
                    className="press mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
                  >
                    {creatingReset ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <KeyRound className="h-4 w-4" />
                    )}
                    Create reset code
                  </button>
                  {resetCode && (
                    <div className="mt-3 rounded-xl bg-muted p-3 text-center">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        One-time code
                      </p>
                      <p className="mt-1 text-2xl font-extrabold tracking-[0.3em] tabular-nums text-primary">
                        {resetCode.code}
                      </p>
                      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                        Expires{" "}
                        {resetCode.expiresAt
                          ? fmtDateTime(resetCode.expiresAt)
                          : "in 30 minutes"}
                        . The member enters it on the Forgot password page with
                        their phone number.
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid gap-3 lg:grid-cols-2">
                  <div className={card}>
                    <p className="font-bold">Packages</p>
                    <div className="mt-3 divide-y">
                      {selectedUser.purchases.length === 0 ? (
                        <p className="py-3 text-sm text-muted-foreground">
                          No package requests.
                        </p>
                      ) : (
                        selectedUser.purchases.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 py-2 text-sm"
                          >
                            <span className="min-w-0 truncate">
                              {packages.find((a) => a.id === p.applianceId)
                                ?.name ?? p.applianceId}{" "}
                              · {fmtDate(p.date)}
                            </span>
                            <StatusPill s={p.status} />
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div className={card}>
                    <p className="font-bold">Deposits</p>
                    <div className="mt-3 divide-y">
                      {selectedUser.deposits.length === 0 ? (
                        <p className="py-3 text-sm text-muted-foreground">
                          No CBE deposits recorded.
                          {otherCredits > 0
                            ? ` ETB ${otherCredits.toLocaleString()} in bonuses, rewards and adjustments appears in transaction history.`
                            : ""}
                        </p>
                      ) : (
                        selectedUser.deposits.map((d) => (
                          <div
                            key={d.id}
                            className="flex items-start justify-between gap-2 py-2 text-sm"
                          >
                            <span className="min-w-0">
                              <span className="block truncate">
                                {d.method} · {fmtDate(d.date)} ·{" "}
                                <span className="text-xs text-muted-foreground">
                                  {d.status}
                                </span>
                              </span>
                              {d.reference && (
                                <span className="block truncate text-xs text-muted-foreground">
                                  Ref {d.reference}
                                </span>
                              )}
                              {d.approvalSource && (
                                <span className="block text-[11px] font-bold text-primary">
                                  {d.approvalSource === "api"
                                    ? "API approved"
                                    : "Admin approved"}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 font-bold text-success">
                              +{etb(d.amount)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className={card}>
                  <p className="font-bold">Activate a package</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Approve a package for {selectedUser.name} immediately. Daily
                    claims start today.
                  </p>
                  <select
                    value={activationPackageId}
                    onChange={(e) => setActivationPackageId(e.target.value)}
                    className="mt-3 w-full rounded-xl border bg-surface px-3 py-2.5 text-sm font-semibold outline-none"
                  >
                    <option value="">Choose a package…</option>
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        VIP{p.tier} · {p.name} · {etb(p.price)}
                        {lockedIds.includes(p.id) ? " · locked" : ""}
                      </option>
                    ))}
                  </select>
                  <label className="mt-3 flex items-start gap-2 rounded-xl bg-secondary/60 px-3 py-2.5 text-sm">
                    <input
                      type="checkbox"
                      checked={chargeWallet}
                      onChange={(e) => setChargeWallet(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#FF9418]"
                    />
                    <span>
                      Charge the package price to the member's wallet
                      <span className="block text-xs text-muted-foreground">
                        Current balance {etb(selectedUser.balance)}. Leave
                        unchecked to gift the package.
                      </span>
                    </span>
                  </label>
                  <button
                    onClick={() => void activateMemberPackage()}
                    disabled={activating || !activationPackageId}
                    className="press mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
                  >
                    {activating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShoppingBag className="h-4 w-4" />
                    )}
                    Activate package
                  </button>
                </div>

                <div className={card}>
                  <p className="font-bold">Monthly salary</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    CAS salary structure credits, paid automatically once per
                    month.
                  </p>
                  <div className="mt-3 divide-y">
                    {selectedUser.salaryPayouts.length === 0 ? (
                      <p className="py-3 text-sm text-muted-foreground">
                        No monthly salary credited yet.
                      </p>
                    ) : (
                      selectedUser.salaryPayouts.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-start justify-between gap-2 py-2 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block truncate">
                              {s.period} · {s.position}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              A {s.directActive} · B+C {s.subordinateActive} ·
                              total {s.totalActive} · credited {fmtDate(s.date)}
                            </span>
                          </span>
                          <span className="shrink-0 font-bold text-success">
                            +{etb(s.amount)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className={card}>
                  <p className="font-bold">Withdrawal proofs</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Payment screenshots members uploaded after an approved
                    payout. Approving grants +1 lucky-wheel spin.
                  </p>
                  <div className="mt-3 divide-y">
                    {selectedUser.withdrawalProofs.length === 0 ? (
                      <p className="py-3 text-sm text-muted-foreground">
                        No withdrawal proof submitted yet.
                      </p>
                    ) : (
                      selectedUser.withdrawalProofs.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-start justify-between gap-2 py-2.5 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-bold">
                              {etb(p.amount)} · {fmtDate(p.date)}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              Submitted {fmtDate(p.submittedAt)} ·{" "}
                              {p.status === "approved"
                                ? "+1 spin granted"
                                : p.status === "rejected"
                                  ? "Rejected"
                                  : "Waiting for review"}
                            </span>
                            <span className="mt-1 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  const { data } = await supabase.storage
                                    .from("withdrawal-proofs")
                                    .createSignedUrl(p.imagePath, 300);
                                  if (data?.signedUrl)
                                    setProofPreview({
                                      id: p.id,
                                      url: data.signedUrl,
                                    });
                                }}
                                className="rounded-lg bg-secondary px-2.5 py-1 text-[11px] font-bold text-primary transition hover:bg-muted"
                              >
                                View screenshot
                              </button>
                              {p.status === "pending" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void reviewWithdrawalProof(
                                        p.id,
                                        true,
                                        selectedUser.name,
                                      )
                                    }
                                    className="rounded-lg bg-success px-2.5 py-1 text-[11px] font-bold text-success-foreground transition hover:opacity-90"
                                  >
                                    Approve + spin
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void reviewWithdrawalProof(
                                        p.id,
                                        false,
                                        selectedUser.name,
                                      )
                                    }
                                    className="rounded-lg bg-destructive px-2.5 py-1 text-[11px] font-bold text-destructive-foreground transition hover:opacity-90"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                            </span>
                          </span>
                          <StatusPill
                            s={
                              p.status === "approved"
                                ? "Approved"
                                : p.status === "rejected"
                                  ? "Rejected"
                                  : "Pending"
                            }
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className={card}>
                  <p className="font-bold">Transaction history</p>
                  <div className="mt-3 divide-y">
                    {selectedUser.history.length === 0 ? (
                      <p className="py-3 text-sm text-muted-foreground">
                        No transactions recorded.
                      </p>
                    ) : (
                      selectedUser.history.map((h) => (
                        <div
                          key={h.id}
                          className="flex items-start justify-between gap-2 py-2 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block truncate">
                              {h.type} · {fmtDate(h.date)}{" "}
                              <span className="text-xs text-muted-foreground">
                                · {h.status}
                              </span>
                            </span>
                            {(h.reference || h.description) && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {h.reference
                                  ? `Ref ${h.reference}`
                                  : h.description}
                              </span>
                            )}
                          </span>
                          <span
                            className={`shrink-0 font-bold ${h.amount < 0 ? "text-destructive" : "text-success"}`}
                          >
                            {h.amount > 0 ? "+" : ""}
                            {etb(h.amount)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className={card}>
                  <p className="font-bold">
                    Member directory{" "}
                    <span className="text-sm font-normal text-muted-foreground">
                      · {members.length} members
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Search by ID, name or phone. Select a member to open their
                    profile.
                  </p>
                  {newTodayOnly && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-tint-orange px-3 py-2">
                      <span className="text-xs font-bold text-primary">
                        Showing {filteredUsers.length} member
                        {filteredUsers.length === 1 ? "" : "s"} who joined today
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewTodayOnly(false)}
                        className="shrink-0 rounded-lg bg-card px-2 py-1 text-[11px] font-bold"
                      >
                        Show all
                      </button>
                    </div>
                  )}
                  {activeOnly && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-tint-green px-3 py-2">
                      <span className="text-xs font-bold text-primary">
                        Showing {filteredUsers.length} member
                        {filteredUsers.length === 1 ? "" : "s"} with an active
                        package
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveOnly(false)}
                        className="shrink-0 rounded-lg bg-card px-2 py-1 text-[11px] font-bold"
                      >
                        Show all
                      </button>
                    </div>
                  )}
                  <label className="mt-3 flex items-center gap-2 rounded-xl border bg-surface px-3">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search members…"
                      className="min-w-0 flex-1 bg-transparent py-2.5 outline-none"
                    />
                  </label>
                  <div className="mt-3 divide-y">
                    {filteredUsers.length === 0 ? (
                      <p className="py-5 text-center text-sm text-muted-foreground">
                        {activeOnly
                          ? "No member with an active package matches this search."
                          : newTodayOnly
                            ? "No members have registered today yet."
                            : `No members match “${search}”.`}
                      </p>
                    ) : (
                      filteredUsers.map((u) => (
                        <button
                          key={u.id}
                          onClick={() => {
                            setSelectedUserId(u.id);
                            setAdjustment("");
                            setActivationPackageId("");
                            setChargeWallet(false);
                            void loadMemberDetails(u.id);
                          }}
                          className="flex w-full items-center justify-between gap-2 py-3 text-left hover:text-primary"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-bold">
                              {u.name}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {u.id} · {u.phone}
                            </span>
                            {(activePackageMap[u.id]?.length ?? 0) > 0 && (
                              <span className="mt-1 flex flex-wrap gap-1">
                                {activePackageMap[u.id]?.map((packageId) => {
                                  const pkg = packages.find(
                                    (entry) => entry.id === packageId,
                                  );
                                  return (
                                    <span
                                      key={packageId}
                                      className="rounded-full bg-tint-green px-2 py-0.5 text-[10px] font-bold text-primary"
                                    >
                                      VIP{pkg?.tier ?? "?"} ·{" "}
                                      {pkg?.name ?? packageId}
                                    </span>
                                  );
                                })}
                              </span>
                            )}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${u.status === "Banned" ? "bg-destructive/15 text-destructive" : "bg-success/15 text-success"}`}
                            >
                              {u.status}
                            </span>
                            <span className="font-bold">{etb(u.balance)}</span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <div className={card}>
                  <p className="font-bold">Pending recruit approvals</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Approving a direct recruit credits their one-time
                    recruitment bonus.
                  </p>
                  <div className="mt-3 divide-y">
                    {team.filter((u) => u.status === "Pending").length === 0 ? (
                      <p className="py-3 text-sm text-muted-foreground">
                        Nothing to review.
                      </p>
                    ) : (
                      team
                        .filter((u) => u.status === "Pending")
                        .map((u) => (
                          <div
                            key={u.name}
                            className="flex flex-wrap items-center justify-between gap-2 py-3"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-bold">{u.name}</p>
                              <p className="text-xs text-muted-foreground">
                                Level {u.level} · VIP {u.vip} ·{" "}
                                {etb(u.dailyIncome)}/day
                              </p>
                            </div>
                            <button
                              onClick={() => {
                                actions.setTeamMemberStatus(u.name, "Active");
                                toast.success(`${u.name} approved`, {
                                  description:
                                    u.level === 1
                                      ? "Recruitment bonus credited."
                                      : "Team commission is now active.",
                                });
                              }}
                              className="shrink-0 rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-success-foreground"
                            >
                              Approve
                            </button>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </div>
            ))}

          {tab === "appliances" && (
            <>
              <div className={card}>
                <p className="font-bold">Add a package</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  New packages use the standard CAS image and appear in the
                  catalogue immediately.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ["name", "Package name", "text"],
                      ["tier", "VIP", "number"],
                      ["price", "Price (ETB)", "number"],
                      ["dailyPayout", "Daily payout (ETB)", "number"],
                    ] as const
                  ).map(([k, label, type]) => (
                    <label key={k} className="block">
                      <span className="text-xs font-semibold">{label}</span>
                      <input
                        type={type}
                        value={packageDraft[k]}
                        onChange={(e) =>
                          setPackageDraft({
                            ...packageDraft,
                            [k]: e.target.value,
                          })
                        }
                        placeholder={label}
                        className="mt-1 w-full rounded-xl border bg-surface px-4 py-2.5"
                      />
                    </label>
                  ))}
                </div>
                <button
                  onClick={() => {
                    if (
                      !actions.addPackage({
                        name: packageDraft.name,
                        tier: Number(packageDraft.tier),
                        price: Number(packageDraft.price),
                        dailyPayout: Number(packageDraft.dailyPayout),
                      })
                    ) {
                      toast.error("Enter a name, price and daily payout");
                      return;
                    }
                    void logAdmin("package.added", {
                      type: "package",
                      metadata: {
                        name: packageDraft.name,
                        tier: Number(packageDraft.tier),
                        price: Number(packageDraft.price),
                        dailyPayout: Number(packageDraft.dailyPayout),
                      },
                    });
                    setPackageDraft({
                      name: "",
                      tier: "1",
                      price: "",
                      dailyPayout: "",
                    });
                    toast.success("Package added");
                  }}
                  className="press mt-3 flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground"
                >
                  <Plus className="h-4 w-4" />
                  Add package
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {packages.map((a) => {
                  const locked = lockedIds.includes(a.id);
                  return (
                    <div
                      key={a.id}
                      className={`${card} flex items-start gap-3`}
                    >
                      <img
                        src={a.image}
                        alt=""
                        className="h-14 w-14 shrink-0 rounded-xl object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{a.name}</p>
                        <p className="text-sm font-semibold text-primary">
                          {etb(a.price)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {etb(Math.round(a.dailyPayout))}/day ·{" "}
                          {etb(
                            Math.round(
                              a.dailyPayout * rewardRules.packageDurationDays,
                            ),
                          )}{" "}
                          in {rewardRules.packageDurationDays} days
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-primary">
                            VIP {a.tier}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${locked ? "bg-warning/20 text-primary" : "bg-success/15 text-success"}`}
                          >
                            {locked ? "Locked" : "Open"}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col gap-1">
                        <button
                          onClick={() => {
                            actions.togglePackageLock(a.id);
                            void logAdmin(
                              locked ? "package.unlocked" : "package.locked",
                              {
                                type: "package",
                                id: a.id,
                                metadata: { name: a.name },
                              },
                            );
                            toast.success(
                              locked
                                ? `${a.name} unlocked`
                                : `${a.name} locked`,
                            );
                          }}
                          aria-label={
                            locked ? `Unlock ${a.name}` : `Lock ${a.name}`
                          }
                          className="grid h-8 w-8 place-items-center rounded-lg bg-secondary text-primary"
                        >
                          {locked ? (
                            <Unlock className="h-4 w-4" />
                          ) : (
                            <Lock className="h-4 w-4" />
                          )}
                        </button>
                        <button
                          onClick={() => {
                            actions.removePackage(a.id);
                            void logAdmin("package.removed", {
                              type: "package",
                              id: a.id,
                              metadata: { name: a.name },
                            });
                            toast(`${a.name} removed`);
                          }}
                          aria-label={`Remove ${a.name}`}
                          className="grid h-8 w-8 place-items-center rounded-lg bg-secondary text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className={card}>
                <p className="font-bold">Purchase requests</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Approving a request makes the package active for daily income
                  claims.
                </p>
                <div className="mt-3 divide-y">
                  {purchases.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {packages.find((a) => a.id === p.applianceId)?.name ??
                          p.applianceId}{" "}
                        · {p.method} · {fmtDate(p.date)}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <StatusPill s={p.status} />
                        {p.status === "Pending" && (
                          <>
                            <button
                              onClick={() => {
                                actions.setPurchaseStatus(p.id, "Approved");
                                void logAdmin("purchase.approved", {
                                  type: "purchase",
                                  id: p.id,
                                });
                                toast.success("Purchase approved");
                              }}
                              aria-label="Approve purchase"
                              className="grid h-8 w-8 place-items-center rounded-lg bg-success text-success-foreground"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                actions.setPurchaseStatus(p.id, "Rejected");
                                void logAdmin("purchase.rejected", {
                                  type: "purchase",
                                  id: p.id,
                                });
                                toast("Purchase rejected");
                              }}
                              aria-label="Reject purchase"
                              className="grid h-8 w-8 place-items-center rounded-lg bg-secondary text-destructive"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === "bonuses" && (
            <>
              <div className={card}>
                <p className="font-bold">Referral & commission rules</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  These percentages drive the Team page, the daily commission
                  claim and all previews. Changes save to the live store.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      ["level1", "Daily commission · A-Level (%)"],
                      ["level2", "Daily commission · B-Level (%)"],
                      ["level3", "Daily commission · C-Level (%)"],
                    ] as const
                  ).map(([k, l]) => (
                    <label key={k} className="block">
                      <span className="text-sm font-semibold">{l}</span>
                      <input
                        type="number"
                        min={0}
                        value={bonus[k]}
                        onChange={(e) =>
                          setBonus({ ...bonus, [k]: Number(e.target.value) })
                        }
                        className="mt-1 w-full rounded-xl border bg-surface px-4 py-2.5"
                      />
                    </label>
                  ))}
                  <div className="rounded-xl border bg-surface px-4 py-2.5">
                    <p className="text-sm font-semibold">
                      Recruitment bonus · fixed by package
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      1,300 → 200 · 4,200 → 500 · 12,500 → 1,000 · 18,000 →
                      1,500 ETB. Paid once the recruit's deposit and package are
                      approved.
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  Rules: {rewardRules.packageDurationDays}-day payout cap per
                  package · inviter VIP must be equal or higher from VIP 1 up ·
                  recruitment bonus is direct invites only.
                </p>
                <button
                  onClick={() => {
                    actions.setReferralRules({
                      recruitmentBonusPercent: bonus.recruit,
                      dailyCommissionPercentByLevel: [
                        bonus.level1,
                        bonus.level2,
                        bonus.level3,
                      ],
                    });
                    void logAdmin("rules.updated", {
                      type: "settings",
                      metadata: { ...bonus },
                    });
                    toast.success("Bonus rules saved");
                  }}
                  className="press mt-4 w-full rounded-xl bg-accent py-3 font-bold text-accent-foreground sm:w-auto sm:px-6"
                >
                  Save rules
                </button>
              </div>
              <div className={card}>
                <p className="font-bold">Live preview</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  What a 20 / 40 / 90 team earns each day when every member
                  earns ETB 3,000.
                </p>
                <div className="mt-3 divide-y rounded-xl bg-surface px-3 text-sm">
                  {preview.map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <span>{row.label}</span>
                      <span className="font-bold text-primary">
                        +{etb(row.amount)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-2 py-2">
                    <span className="font-bold">Total team daily income</span>
                    <span className="text-base font-extrabold text-primary">
                      {etb(previewTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === "giftcodes" && (
            <>
              <div className={card}>
                <p className="font-bold">Generate gift codes</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Create redemption codes with a reward amount and a maximum
                  number of users who can redeem each code.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <label className="block">
                    <span className="text-sm font-semibold">Amount (ETB)</span>
                    <input
                      inputMode="numeric"
                      value={giftDraft.amount}
                      onChange={(e) =>
                        setGiftDraft({
                          ...giftDraft,
                          amount: e.target.value.replace(/\D/g, ""),
                        })
                      }
                      placeholder="e.g. 100"
                      className="mt-1 w-full rounded-xl border bg-surface px-4 py-2.5"
                    />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold">
                      Users per code
                    </span>
                    <input
                      inputMode="numeric"
                      value={giftDraft.maxRedemptions}
                      onChange={(e) =>
                        setGiftDraft({
                          ...giftDraft,
                          maxRedemptions: e.target.value.replace(/\D/g, ""),
                        })
                      }
                      placeholder="e.g. 1"
                      className="mt-1 w-full rounded-xl border bg-surface px-4 py-2.5"
                    />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold">
                      Codes to generate
                    </span>
                    <input
                      inputMode="numeric"
                      value={giftDraft.count}
                      onChange={(e) =>
                        setGiftDraft({
                          ...giftDraft,
                          count: e.target.value.replace(/\D/g, ""),
                        })
                      }
                      placeholder="e.g. 1"
                      className="mt-1 w-full rounded-xl border bg-surface px-4 py-2.5"
                    />
                  </label>
                </div>
                <button
                  onClick={() => void generateGiftCodes()}
                  disabled={giftLoading}
                  className="press mt-4 w-full rounded-xl bg-accent py-3 font-bold text-accent-foreground disabled:opacity-60 sm:w-auto sm:px-6"
                >
                  {giftLoading ? "Generating..." : "Generate codes"}
                </button>
              </div>

              <div className={card}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold">Gift codes</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Users redeem these codes from the Gifts page.
                    </p>
                  </div>
                  <button
                    onClick={() => void loadGiftCodes()}
                    className="press rounded-xl bg-secondary px-3 py-2 text-xs font-bold text-primary"
                  >
                    Refresh
                  </button>
                </div>
                <div className="mt-3 divide-y">
                  {giftCodes.length === 0 ? (
                    <p className="py-4 text-sm text-muted-foreground">
                      No gift codes yet.
                    </p>
                  ) : (
                    giftCodes.map((gift) => {
                      const usedUp =
                        gift.redeemed_count >= gift.max_redemptions;
                      return (
                        <div
                          key={gift.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-extrabold tracking-wide">
                              {gift.code}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {etb(gift.amount)} · {gift.redeemed_count}/
                              {gift.max_redemptions} redeemed ·{" "}
                              {fmtDate(gift.created_at)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${!gift.active ? "bg-muted text-muted-foreground" : usedUp ? "bg-warning/20 text-primary" : "bg-success/15 text-success"}`}
                            >
                              {!gift.active
                                ? "Inactive"
                                : usedUp
                                  ? "Used up"
                                  : "Active"}
                            </span>
                            <button
                              onClick={async () => {
                                await navigator.clipboard.writeText(gift.code);
                                toast.success("Gift code copied");
                              }}
                              className="press rounded-lg bg-secondary px-3 py-1.5 text-xs font-bold text-primary"
                            >
                              Copy
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}

          {tab === "tasks" && (
            <>
              <div className={card}>
                <p className="font-bold">Add bonus task</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Only tasks you add here appear on the user Tasks page.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input
                    value={draft.title}
                    onChange={(e) =>
                      setDraft({ ...draft, title: e.target.value })
                    }
                    placeholder="Task title"
                    className="w-full rounded-xl border bg-surface px-4 py-2.5"
                  />
                  <input
                    value={draft.desc}
                    onChange={(e) =>
                      setDraft({ ...draft, desc: e.target.value })
                    }
                    placeholder="Short description"
                    className="w-full rounded-xl border bg-surface px-4 py-2.5"
                  />
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    inputMode="numeric"
                    value={draft.reward}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        reward: e.target.value.replace(/\D/g, ""),
                      })
                    }
                    placeholder="Reward (ETB)"
                    className="min-w-0 flex-1 rounded-xl border bg-surface px-4 py-2.5"
                  />
                  <button
                    onClick={addTask}
                    className="press flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 font-bold text-accent-foreground"
                  >
                    <Plus className="h-4 w-4" />
                    Add
                  </button>
                </div>
              </div>
              {tasks.length === 0 ? (
                <div
                  className={`${card} text-center text-sm text-muted-foreground`}
                >
                  No bonus tasks yet. Users only see daily income and team
                  commission until you add one.
                </div>
              ) : (
                tasks.map((t) => (
                  <div
                    key={t.id}
                    className={`${card} flex flex-wrap items-center justify-between gap-3`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{t.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {etb(t.reward)} · {t.status}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {t.status === "Under Review" && (
                        <button
                          onClick={() => approve(t.id)}
                          className="rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-success-foreground"
                        >
                          Approve
                        </button>
                      )}
                      <button
                        onClick={() => {
                          actions.removeTask(t.id);
                          void logAdmin("task.removed", {
                            type: "task",
                            id: t.id,
                            metadata: { title: t.title },
                          });
                          toast("Task removed");
                        }}
                        aria-label={`Remove ${t.title}`}
                        className="grid h-8 w-8 place-items-center rounded-lg bg-secondary text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === "news" && (
            <>
              <div className={card}>
                <p className="font-bold">Publish news</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  New posts appear on the user News page right away.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input
                    value={newsDraft.title}
                    onChange={(e) =>
                      setNewsDraft({ ...newsDraft, title: e.target.value })
                    }
                    placeholder="Title"
                    className="w-full rounded-xl border bg-surface px-4 py-2.5"
                  />
                  <input
                    value={newsDraft.tag}
                    onChange={(e) =>
                      setNewsDraft({ ...newsDraft, tag: e.target.value })
                    }
                    placeholder="Tag (e.g. Announcement)"
                    className="w-full rounded-xl border bg-surface px-4 py-2.5"
                  />
                </div>
                <textarea
                  value={newsDraft.body}
                  onChange={(e) =>
                    setNewsDraft({ ...newsDraft, body: e.target.value })
                  }
                  placeholder="Article body"
                  rows={3}
                  className="mt-2 w-full rounded-xl border bg-surface px-4 py-2.5"
                />
                <button
                  onClick={async () => {
                    const title = newsDraft.title.trim();
                    const body = newsDraft.body.trim();
                    const tag = newsDraft.tag.trim() || "Announcement";
                    if (!title || !body) {
                      toast.error("Enter a title and body");
                      return;
                    }
                    const { data, error } = await supabase
                      .from("news")
                      .insert({ title, body, tag })
                      .select("id,title,body,tag,image_url,created_at")
                      .single();
                    if (error) {
                      toast.error("Could not publish news", {
                        description: error.message,
                      });
                      return;
                    }
                    const row = data as {
                      id: string;
                      title: string;
                      body: string;
                      tag: string;
                      image_url: string | null;
                      created_at: string;
                    };
                    actions.setNews([
                      {
                        id: String(row.id),
                        title: String(row.title),
                        body: String(row.body),
                        tag: String(row.tag ?? "Announcement"),
                        image: row.image_url
                          ? String(row.image_url)
                          : defaultNewsImage,
                        date: String(row.created_at ?? "").slice(0, 10),
                      },
                      ...news,
                    ]);
                    void logAdmin("news.published", {
                      type: "news",
                      id: String(row.id),
                      metadata: { title },
                    });
                    setNewsDraft({ title: "", tag: "", body: "" });
                    toast.success("News published");
                  }}
                  className="press mt-3 flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground"
                >
                  <Plus className="h-4 w-4" />
                  Publish
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {news.map((n) => (
                  <div key={n.id} className={`${card} flex items-start gap-3`}>
                    <img
                      src={n.image}
                      alt=""
                      className="h-14 w-20 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{n.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {n.tag} · {fmtDate(n.date)}
                      </p>
                    </div>
                    <button
                      onClick={async () => {
                        const { error } = await supabase
                          .from("news")
                          .delete()
                          .eq("id", n.id);
                        if (error) {
                          toast.error("Could not remove news", {
                            description: error.message,
                          });
                          return;
                        }
                        actions.removeNews(n.id);
                        void logAdmin("news.removed", {
                          type: "news",
                          id: n.id,
                          metadata: { title: n.title },
                        });
                        toast("News removed");
                      }}
                      aria-label={`Remove ${n.title}`}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-secondary text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "transactions" && (
            <>
              <div className="mt-1 flex items-center gap-3">
                <span
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-primary ${
                    txTab === "deposits" ? "bg-tint-orange" : "bg-tint-navy"
                  }`}
                >
                  {txTab === "deposits" ? (
                    <Wallet className="h-5 w-5" />
                  ) : (
                    <ArrowUpRight className="h-5 w-5" />
                  )}
                </span>
                <div>
                  <p className="font-bold text-primary">
                    {txTab === "deposits" ? "Deposits" : "Withdrawals"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {txTab === "deposits"
                      ? "Pending, failed checks and completed credits."
                      : "Pending requests and completed payouts."}
                  </p>
                </div>
              </div>

              {/* Two entities, status is a filter inside each one. */}
              <div className="mt-4 flex gap-2 px-4">
                <button
                  type="button"
                  onClick={() => {
                    setTxTab("deposits");
                    setTxStatus("pending");
                  }}
                  className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
                    txTab === "deposits"
                      ? "bg-primary text-white"
                      : "bg-secondary text-muted-foreground hover:bg-secondary/50"
                  }`}
                >
                  Deposits
                  {pendingRecharges.length > 0 && (
                    <span className="inline-grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                      {pendingRecharges.length > 9
                        ? "9+"
                        : pendingRecharges.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxTab("withdrawals");
                    setTxStatus("pending");
                  }}
                  className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
                    txTab === "withdrawals"
                      ? "bg-primary text-white"
                      : "bg-secondary text-muted-foreground hover:bg-secondary/50"
                  }`}
                >
                  Withdrawals
                  {pendingWithdrawals.length > 0 && (
                    <span className="inline-grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                      {pendingWithdrawals.length > 9
                        ? "9+"
                        : pendingWithdrawals.length}
                    </span>
                  )}
                </button>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5 px-4">
                {(txTab === "deposits"
                  ? [
                      {
                        k: "pending" as TxStatus,
                        l: "Pending",
                        n: pendingRecharges.length,
                        tone: "danger",
                      },
                      {
                        k: "completed" as TxStatus,
                        l: "Completed",
                        n: completedDeposits.length,
                        tone: "success",
                      },
                      {
                        k: "failed" as TxStatus,
                        l: "Failed",
                        n: failedDepositRows.length,
                        tone: "muted",
                      },
                    ]
                  : [
                      {
                        k: "pending" as TxStatus,
                        l: "Pending",
                        n: pendingWithdrawals.length,
                        tone: "danger",
                      },
                      {
                        k: "completed" as TxStatus,
                        l: "Completed",
                        n: completedWithdrawals.length,
                        tone: "success",
                      },
                      {
                        k: "rejected" as TxStatus,
                        l: "Rejected",
                        n: rejectedWithdrawals.length,
                        tone: "muted",
                      },
                    ]
                ).map((chip) => (
                  <button
                    key={chip.k}
                    type="button"
                    onClick={() => setTxStatus(chip.k)}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                      txStatus === chip.k
                        ? "bg-accent/25 text-primary ring-1 ring-accent"
                        : "bg-secondary text-muted-foreground hover:bg-secondary/50"
                    }`}
                  >
                    {chip.l}
                    {chip.n > 0 && (
                      <span
                        className={`inline-grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold ${
                          chip.tone === "success"
                            ? "bg-success/15 text-success"
                            : chip.tone === "danger"
                              ? "bg-destructive text-destructive-foreground"
                              : "bg-primary/10 text-primary"
                        }`}
                      >
                        {chip.n > 99 ? "99+" : chip.n}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {txTab === "deposits" && txStatus === "pending" && (
                <div className="rounded-2xl bg-card p-4 shadow-card">
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="font-bold text-primary">Pending deposits</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Unverified deposits stay pending until an admin approves
                        them.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void loadPendingRecharges();
                        void loadLedgerHistory();
                      }}
                      className="rounded-lg bg-secondary px-3 py-2 text-xs font-bold"
                    >
                      Refresh
                    </button>
                  </div>
                  <div className="mt-3 divide-y">
                    {pendingRecharges.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 text-center">
                        <Clock3 className="h-8 w-8 text-muted-foreground/50 mb-2" />
                        <p className="text-sm text-muted-foreground">
                          No deposits awaiting approval.
                        </p>
                      </div>
                    ) : (
                      pendingRecharges.map((row) => (
                        <div
                          key={row.id}
                          className="group flex items-start justify-between gap-4 px-4 py-3.5 rounded-xl border border-transparent hover:border-border transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-lg font-bold text-primary">
                                {etb(row.amount)}
                              </span>
                              {!hasValidPhone(row.phone) && (
                                <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
                                  No phone
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-muted-foreground leading-snug">
                              <span className="font-semibold">
                                Member {row.member_id || row.user_id}
                              </span>
                              {" · "}
                              {row.transaction_ref ||
                                "No transaction reference"}
                              {" · "}
                              {fmtDate(row.created_at)}
                            </p>
                            {row.proof_url && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const { data } = await supabase.storage
                                    .from("recharge-proofs")
                                    .createSignedUrl(row.proof_url!, 300);
                                  if (data?.signedUrl)
                                    setProofPreview({
                                      id: row.id,
                                      url: data.signedUrl,
                                    });
                                }}
                                className="mt-2 text-xs font-bold text-accent hover:underline"
                              >
                                View screenshot
                              </button>
                            )}
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={!hasValidPhone(row.phone)}
                              onClick={() => void approveRecharge(row.id)}
                              className="rounded-xl bg-success px-3 py-2 text-sm font-bold text-success-foreground disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void rejectRecharge(row.id)}
                              className="rounded-xl bg-secondary px-3 py-2 text-sm font-bold text-destructive"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {txTab === "deposits" && txStatus === "failed" && (
                <div className="rounded-2xl bg-card p-4 shadow-card">
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="font-bold text-primary">
                        Deposit attempts &amp; rejected requests
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Deposit requests sent for admin review and requests that
                        were rejected before reaching the review queue. Nothing
                        here was credited.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void loadVerificationLogs();
                        void loadLedgerHistory();
                      }}
                      className="rounded-lg bg-secondary px-3 py-2 text-xs font-bold"
                    >
                      Refresh
                    </button>
                  </div>
                  <div className="mt-3 divide-y">
                    {failedDepositRows.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 text-center">
                        <X className="h-8 w-8 text-muted-foreground/50 mb-2" />
                        <p className="text-sm text-muted-foreground">
                          No failed deposits logged.
                        </p>
                      </div>
                    ) : (
                      failedDepositRows.map((row) => (
                        <div
                          key={row.id}
                          className="group flex items-start justify-between gap-4 px-4 py-3.5 rounded-xl border border-transparent hover:border-border transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span className="text-lg font-bold text-primary">
                                {etb(row.amount)}
                              </span>
                              <span
                                className={
                                  row.outcome === "Manual review"
                                    ? "rounded-full bg-warning/20 px-2 py-0.5 text-[10px] font-bold text-primary"
                                    : "rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
                                }
                              >
                                {row.outcome}
                              </span>
                              <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                                {row.source}
                              </span>
                            </div>
                            <p className="truncate text-xs text-muted-foreground leading-snug">
                              <span className="font-semibold">
                                Member {row.member}
                              </span>
                              {" · "}
                              {row.reference || "No transaction reference"}
                              {" · "}
                              {fmtDate(row.createdAt)}
                            </p>
                            {row.reason && (
                              <p className="mt-2 text-xs text-muted-foreground">
                                {row.reason}
                              </p>
                            )}
                            {row.proofUrl && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const { data } = await supabase.storage
                                    .from("recharge-proofs")
                                    .createSignedUrl(row.proofUrl!, 300);
                                  if (data?.signedUrl)
                                    setProofPreview({
                                      id: row.id,
                                      url: data.signedUrl,
                                    });
                                }}
                                className="mt-2 text-xs font-bold text-accent hover:underline"
                              >
                                View screenshot
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {txTab === "deposits" && txStatus === "completed" && (
                <div className="rounded-2xl bg-card p-4 shadow-card">
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="font-bold text-primary">
                        Completed deposits
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Credited deposits with reference, method and approval
                        source — separate from withdrawals.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadLedgerHistory()}
                      className="rounded-lg bg-secondary px-3 py-2 text-xs font-bold"
                    >
                      Refresh
                    </button>
                  </div>
                  <div className="mt-3 divide-y">
                    {completedDeposits.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 text-center">
                        <ReceiptText className="h-8 w-8 text-muted-foreground/50 mb-2" />
                        <p className="text-sm text-muted-foreground">
                          No completed deposits yet.
                        </p>
                      </div>
                    ) : (
                      completedDeposits.map((row) => (
                        <div
                          key={row.id}
                          className="group flex items-start justify-between gap-4 px-4 py-3.5 rounded-xl border border-transparent hover:border-border transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span className="text-lg font-bold text-primary">
                                {etb(Math.abs(row.amount))}
                              </span>
                              <span
                                className={
                                  row.status === "completed"
                                    ? "rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success"
                                    : "rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
                                }
                              >
                                {row.status === "completed"
                                  ? "Completed"
                                  : "Rejected"}
                              </span>
                              {row.approvalSource === "api" && (
                                <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success">
                                  API approved
                                </span>
                              )}
                              {row.approvalSource === "admin" && (
                                <span className="rounded-full bg-tint-navy px-2 py-0.5 text-[10px] font-bold text-primary">
                                  Admin approved
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-muted-foreground leading-snug">
                              <span className="font-semibold">
                                {row.transaction_ref
                                  ? `Ref ${row.transaction_ref}`
                                  : "No transaction reference"}
                              </span>
                              {row.description ? ` · ${row.description}` : ""}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              Member {row.member_id || row.user_id} ·{" "}
                              {fmtDate(row.created_at)}
                            </p>
                            {row.proof_url && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const { data } = await supabase.storage
                                    .from("recharge-proofs")
                                    .createSignedUrl(row.proof_url!, 300);
                                  if (data?.signedUrl)
                                    setProofPreview({
                                      id: row.id,
                                      url: data.signedUrl,
                                    });
                                }}
                                className="mt-2 text-xs font-bold text-accent hover:underline"
                              >
                                View screenshot
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {txTab === "withdrawals" && txStatus === "pending" && (
                <>
                  <div className={card}>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-bold">Pending withdrawals</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Approve withdrawals only after verifying bank details.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          void loadPendingWithdrawals();
                          void loadLedgerHistory();
                        }}
                        className="rounded-lg bg-secondary px-3 py-2 text-xs font-bold"
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="mt-3 divide-y">
                      {pendingWithdrawals.length === 0 ? (
                        <p className="py-3 text-sm text-muted-foreground">
                          No withdrawals awaiting approval.
                        </p>
                      ) : (
                        pendingWithdrawals.map((row) => {
                          const requestedAccount = withdrawalAccount(
                            row.description,
                          );
                          const savedAccount = String(
                            row.payout_account ?? "",
                          ).replace(/\D/g, "");
                          const accountMatches = Boolean(
                            requestedAccount &&
                            savedAccount &&
                            requestedAccount === savedAccount,
                          );
                          const requestedName = withdrawalAccountName(
                            row.description,
                          );
                          const savedName = String(
                            row.payout_account_name ?? "",
                          ).trim();
                          const nameMatches = sameAccountName(
                            requestedName,
                            savedName,
                          );
                          // A saved name that differs from the one in the
                          // request is always a red flag, even in the grace
                          // period.
                          const nameConflict = Boolean(
                            requestedName && savedName && !nameMatches,
                          );
                          // A missing name only blocks approval once the
                          // requirement date has passed (server verdict).
                          const nameOk =
                            !nameConflict &&
                            (!row.name_required || Boolean(savedName));
                          const identityMissing = !row.member_id && !row.phone;
                          const canApprove = Boolean(
                            row.member_id &&
                            row.phone &&
                            requestedAccount &&
                            accountMatches &&
                            nameOk,
                          );
                          const approveHint = identityMissing
                            ? "No profile identity found for this member"
                            : !requestedAccount || !savedAccount
                              ? "Bank account is missing from the request or profile"
                              : !accountMatches
                                ? "Requested account does not match the saved profile"
                                : nameConflict
                                  ? "Requested account name does not match the saved profile"
                                  : !nameOk
                                    ? "No account holder name saved on the profile"
                                    : "";
                          return (
                            <div
                              key={row.id}
                              className="rounded-2xl border border-border bg-surface p-3"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <p className="font-bold">
                                    {etb(Math.abs(row.amount))}{" "}
                                    <span className="text-xs font-semibold text-muted-foreground">
                                      · Pay {etb(withdrawalPayout(row.amount))}
                                    </span>
                                  </p>
                                  <p className="mt-1 break-words text-xs text-muted-foreground">
                                    {fmtDate(row.created_at)} ·{" "}
                                    {row.description || "Withdrawal request"}
                                  </p>
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={!canApprove}
                                    title={
                                      approveHint || "Approve this withdrawal"
                                    }
                                    aria-label={`Approve withdrawal ${row.id} for ${row.member_id || row.user_id}`}
                                    onClick={() =>
                                      void approveWithdrawal(row.id)
                                    }
                                    className="rounded-lg bg-success px-3 py-2 text-xs font-bold text-success-foreground disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Reject withdrawal ${row.id} for ${row.member_id || row.user_id}`}
                                    onClick={() =>
                                      void rejectWithdrawal(row.id)
                                    }
                                    className="rounded-lg bg-secondary px-3 py-2 text-xs font-bold text-destructive"
                                  >
                                    Reject
                                  </button>
                                </div>
                              </div>

                              <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                                <p>
                                  Member{" "}
                                  <span className="font-bold">
                                    {row.member_id || "No member ID"}
                                  </span>
                                </p>
                                <p>
                                  Phone{" "}
                                  <span
                                    className={`font-bold ${row.phone ? "" : "text-destructive"}`}
                                  >
                                    {row.phone || "Missing"}
                                  </span>
                                </p>
                                <p>
                                  Joined{" "}
                                  <span className="font-semibold">
                                    {row.joined_at
                                      ? fmtDate(row.joined_at)
                                      : "Unknown"}
                                  </span>
                                </p>
                                <p>
                                  User{" "}
                                  <span className="font-mono text-[10px] text-muted-foreground">
                                    {row.user_id}
                                  </span>
                                </p>
                              </div>

                              <div className="mt-3 rounded-xl bg-card p-2.5">
                                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                                  Bank details
                                </p>
                                <div className="mt-1.5 grid gap-1.5 text-xs sm:grid-cols-2">
                                  <span>
                                    Requested account{" "}
                                    <strong className="tabular-nums">
                                      {requestedAccount || "Not found"}
                                    </strong>
                                  </span>
                                  <span>
                                    Saved account{" "}
                                    <strong className="tabular-nums">
                                      {savedAccount || "Not on profile"}
                                    </strong>
                                  </span>
                                  <span>
                                    Requested name{" "}
                                    <strong>
                                      {requestedName || "Not in request"}
                                    </strong>
                                  </span>
                                  <span>
                                    Saved name{" "}
                                    <strong>
                                      {savedName || "Not on profile"}
                                    </strong>
                                  </span>
                                </div>
                                <p
                                  className={`mt-2 font-bold ${accountMatches && nameOk ? "text-success" : "text-destructive"}`}
                                >
                                  {nameConflict
                                    ? "Holder name does not match the profile"
                                    : !savedName
                                      ? row.name_required
                                        ? "No holder name on the profile — do not pay"
                                        : "No holder name yet (not required before the cutoff) — number matches, approve is allowed"
                                      : !accountMatches
                                        ? "Account number does not match the profile"
                                        : !requestedName
                                          ? "Holder name on profile (older request, no name stored in it)"
                                          : "Account and holder name match the profile"}
                                </p>
                              </div>

                              {identityMissing && (
                                <p className="mt-2 text-xs font-bold text-destructive">
                                  No profile identity found. Do not approve
                                  until verified.
                                </p>
                              )}
                              {!canApprove && !identityMissing && (
                                <p className="mt-2 text-xs font-bold text-warning">
                                  {approveHint}. Approve disabled.
                                </p>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}

              {txTab === "withdrawals" &&
                (txStatus === "completed" || txStatus === "rejected") && (
                  <div className={card}>
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <p className="font-bold text-primary">
                          {txStatus === "completed"
                            ? "Completed withdrawals"
                            : "Rejected withdrawals"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {txStatus === "completed"
                            ? "Paid-out withdrawals, separate from deposits."
                            : "Withdrawal requests that were declined. No payout was made."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadLedgerHistory()}
                        className="rounded-lg bg-secondary px-3 py-2 text-xs font-bold"
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="mt-3 divide-y">
                      {withdrawalRows.length === 0 ? (
                        <p className="py-3 text-sm text-muted-foreground">
                          {txStatus === "completed"
                            ? "No completed withdrawals yet."
                            : "No rejected withdrawals."}
                        </p>
                      ) : (
                        withdrawalRows.map((row) => (
                          <div
                            key={row.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-2 font-bold">
                                {etb(Math.abs(row.amount))}
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                    row.status === "completed"
                                      ? "bg-success/15 text-success"
                                      : "bg-destructive/10 text-destructive"
                                  }`}
                                >
                                  {row.status === "completed"
                                    ? "Completed"
                                    : "Rejected"}
                                </span>
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                Member {row.member_id || row.user_id} ·{" "}
                                {row.description || "Withdrawal request"} ·{" "}
                                {fmtDate(row.created_at)}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
            </>
          )}

          {tab === "audit" && (
            <>
              <section className="relative overflow-hidden rounded-3xl bg-primary p-5 text-primary-foreground shadow-card sm:p-6">
                <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-accent/20 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-16 -left-10 h-40 w-40 rounded-full bg-white/10 blur-3xl" />
                <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-accent">
                      <ShieldCheck className="h-4 w-4" />
                      Audit trail
                    </p>
                    <h2 className="mt-2 text-2xl font-extrabold tracking-tight">
                      Every admin action, recorded
                    </h2>
                    <p className="mt-1 max-w-lg text-sm text-primary-foreground/70">
                      Sign-ins, approvals, rejections and rule changes, with the
                      member account, amount and resulting status.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadAuditLogs()}
                    className="press shrink-0 self-start rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-primary-foreground"
                  >
                    {auditLoading ? "Refreshing…" : "Refresh"}
                  </button>
                </div>
                <div className="relative mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl bg-white/10 p-3">
                    <p className="text-[11px] font-semibold text-primary-foreground/70">
                      Logged events
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-accent tabular-nums">
                      {auditLogs.length.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/10 p-3">
                    <p className="text-[11px] font-semibold text-primary-foreground/70">
                      Admins seen
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-accent tabular-nums">
                      {new Set(
                        auditLogs.map((row) => row.admin_email ?? "unknown"),
                      ).size.toLocaleString()}
                    </p>
                  </div>
                  <div className="col-span-2 rounded-2xl bg-white/10 p-3 sm:col-span-1">
                    <p className="text-[11px] font-semibold text-primary-foreground/70">
                      Latest activity
                    </p>
                    <p className="mt-1 truncate text-sm font-bold text-accent">
                      {auditLogs[0]
                        ? fmtDateTime(auditLogs[0].created_at)
                        : "No entries yet"}
                    </p>
                  </div>
                </div>
              </section>

              {auditCounts && (
                <div className={card}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold">Deposit and withdrawal totals</p>
                    <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-bold text-primary">
                      All time
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      {
                        label: "Approved deposits",
                        value: auditCounts.approvedDeposits,
                        tone: "text-success",
                      },
                      {
                        label: "Rejected deposits",
                        value: auditCounts.rejectedDeposits,
                        tone: "text-primary",
                      },
                      {
                        label: "Approved withdrawals",
                        value: auditCounts.approvedWithdrawals,
                        tone: "text-success",
                      },
                      {
                        label: "Rejected withdrawals",
                        value: auditCounts.rejectedWithdrawals,
                        tone: "text-primary",
                      },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-2xl bg-surface p-3 ring-1 ring-border/50"
                      >
                        <p
                          className={`text-2xl font-extrabold tabular-nums ${item.tone}`}
                        >
                          {item.value.toLocaleString()}
                        </p>
                        <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                          {item.label}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-bold">
                    <ScrollText className="h-4 w-4 text-accent" />
                    Recent admin activity
                  </p>
                  <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-bold text-primary">
                    {auditLogs.length} entries
                  </span>
                </div>
                <div className="mt-3 divide-y">
                  {auditLoading && auditLogs.length === 0 ? (
                    <div className="space-y-3 py-4">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="space-y-2">
                          <div className="h-3.5 w-32 animate-pulse rounded-full bg-secondary" />
                          <div className="h-3 w-56 animate-pulse rounded-full bg-secondary" />
                        </div>
                      ))}
                    </div>
                  ) : auditLogs.length === 0 ? (
                    <p className="py-5 text-sm text-muted-foreground">
                      No admin activity logged yet. Run{" "}
                      <span className="font-semibold text-primary">
                        ENABLE_AUDIT_LOGGING.sql
                      </span>{" "}
                      in Supabase, then sign in again.
                    </p>
                  ) : (
                    auditLogs.map((row) => (
                      <div
                        key={row.id}
                        className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${auditActionTone(row.action)}`}
                            >
                              {auditActionLabel(row.action)}
                            </span>
                            <span className="truncate text-xs font-semibold text-foreground">
                              {row.admin_email ?? "Unknown admin"}
                            </span>
                          </p>
                          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <Globe className="h-3 w-3" />
                              {row.ip_address || "Unknown IP"}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Monitor className="h-3 w-3" />
                              {deviceLabel(row.user_agent)}
                            </span>
                            {!row.account && row.member_id && (
                              <span className="truncate">
                                Member {row.member_id}
                              </span>
                            )}
                          </p>
                          {row.account ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                              <span className="font-semibold text-foreground">
                                {row.account.memberId
                                  ? `Member ${row.account.memberId}`
                                  : "Member unknown"}
                              </span>
                              {row.account.phone && (
                                <span className="text-muted-foreground">
                                  {row.account.phone}
                                </span>
                              )}
                              {row.account.amount !== null && (
                                <span className="font-bold tabular-nums text-foreground">
                                  {etb(row.account.amount)}
                                </span>
                              )}
                              {row.account.status && (
                                <span
                                  className={`font-bold ${auditStatusTone(row.account.status)}`}
                                >
                                  {auditStatusLabel(row.account.status)}
                                </span>
                              )}
                              {row.account.bankAccount && (
                                <span className="tabular-nums text-muted-foreground">
                                  Account {maskAccount(row.account.bankAccount)}
                                </span>
                              )}
                              {row.account.transactionRef && (
                                <span className="truncate text-muted-foreground">
                                  Ref {row.account.transactionRef}
                                </span>
                              )}
                            </div>
                          ) : (
                            row.target_type &&
                            row.target_id && (
                              <p className="mt-1.5 truncate text-[11px] text-muted-foreground">
                                Target {row.target_type} · {row.target_id}
                              </p>
                            )
                          )}
                        </div>
                        <time
                          dateTime={row.created_at}
                          className="shrink-0 text-[11px] font-semibold text-muted-foreground"
                        >
                          {fmtDateTime(row.created_at)}
                        </time>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Mobile bottom navigation: the three daily destinations plus a More sheet. */}
      <nav
        aria-label="Admin quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 px-2">
          {[
            { k: "analytics" as Tab, l: "Home", i: BarChart3, badge: 0 },
            {
              k: "users" as Tab,
              l: "Users",
              i: Users,
              badge: pendingMembers.length,
            },
            {
              k: "transactions" as Tab,
              l: "Ledger",
              i: ReceiptText,
              badge: ledgerBadge,
            },
          ].map(({ k, l, i: Icon, badge }) => {
            const active = tab === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => selectTab(k)}
                aria-current={active ? "page" : undefined}
                className="press flex flex-col items-center gap-1 py-2 text-[11px] font-bold"
              >
                <span
                  className={`relative grid h-9 w-12 place-items-center rounded-xl transition ${active ? "bg-primary text-primary-foreground shadow-card" : "text-muted-foreground"}`}
                >
                  <Icon className="h-5 w-5" />
                  {badge > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">
                      {badge > 9 ? "9+" : badge}
                    </span>
                  )}
                </span>
                <span
                  className={active ? "text-primary" : "text-muted-foreground"}
                >
                  {l}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className="press flex flex-col items-center gap-1 py-2 text-[11px] font-bold"
          >
            <span
              className={`relative grid h-9 w-12 place-items-center rounded-xl transition ${moreActive ? "bg-primary text-primary-foreground shadow-card" : "text-muted-foreground"}`}
            >
              <LayoutGrid className="h-5 w-5" />
              {moreActive && (
                <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />
              )}
            </span>
            <span
              className={moreActive ? "text-primary" : "text-muted-foreground"}
            >
              More
            </span>
          </button>
        </div>
      </nav>

      {/* Bottom sheet with the remaining admin sections. */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More admin sections"
        >
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMoreOpen(false)}
            className="absolute inset-0 h-full w-full bg-black/40 backdrop-blur-sm"
          />
          <div className="rise absolute inset-x-0 bottom-0 rounded-t-3xl bg-background p-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-lift">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border" />
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-extrabold text-primary">More sections</p>
                <p className="text-[11px] text-muted-foreground">
                  Packages, bonuses, tasks, news and the audit log.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close"
                className="press grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {moreTabs.map(({ k, l, i: Icon }) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => selectTab(k)}
                  className={`press flex items-center gap-3 rounded-2xl border p-3 text-left ${tab === k ? "border-primary/30 bg-primary/5" : "border-border bg-card"}`}
                >
                  <span
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tab === k ? "bg-primary text-primary-foreground" : "bg-secondary text-primary"}`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">
                      {l}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {k === "appliances"
                        ? "Catalogue & requests"
                        : k === "bonuses"
                          ? "Commission rules"
                          : k === "giftcodes"
                            ? "Generate & manage codes"
                            : k === "tasks"
                              ? "Bonus tasks"
                              : k === "news"
                                ? "Announcements"
                                : "Admin activity"}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {proofPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment proof preview"
          onClick={() => setProofPreview(null)}
          className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            className="relative w-full max-w-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Close preview"
              onClick={() => setProofPreview(null)}
              className="press absolute -right-2 -top-2 z-10 grid h-9 w-9 place-items-center rounded-full bg-background text-foreground shadow-card ring-1 ring-border"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={proofPreview.url}
              alt="Payment proof"
              className="max-h-[85vh] w-full rounded-2xl bg-card object-contain shadow-card"
            />
          </div>
        </div>
      )}
    </div>
  );
}
