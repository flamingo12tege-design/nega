import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Info,
  Landmark,
  LifeBuoy,
  Loader2,
  LogOut,
  Pencil,
  PiggyBank,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { fmtDate, etb } from "@/lib/format";
import { actions, useStore } from "@/lib/store";
import { Logo } from "@/components/cas/Logo";
import { supabase } from "@/lib/supabase";
import { useSupabaseWallet } from "@/lib/use-supabase-wallet";
import {
  SecuritySettings,
  useWithdrawalPasswordStatus,
} from "@/components/cas/SecuritySettings";
import { useQueryClient } from "@tanstack/react-query";
import {
  queryKeys,
  usePlatformSettings,
  useProfile,
  useSessionUser,
} from "@/lib/queries";
import {
  payoutNameRequired,
  payoutNameRequiredFromLabel,
} from "@/lib/payout-name";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import avatarIcon from "@/assets/avatar.webp";
import cbeLogo from "@/assets/cbe-logo.png";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Profile — CAS" },
      {
        name: "description",
        content: "Manage your CAS account, wallet and settings.",
      },
      { property: "og:title", content: "Profile — CAS" },
      {
        property: "og:description",
        content: "Manage your CAS account, wallet and settings.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  const nav = useNavigate();
  const { user } = useSessionUser();
  const profileQuery = useProfile(user?.id ?? null);
  const profile = profileQuery.data;
  const email = user?.email ?? "";
  const [personalOpen, setPersonalOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const {
    hasPassword,
    hasKeywords,
    unavailable,
    refresh: refreshSecurity,
  } = useWithdrawalPasswordStatus();
  const wallet = useSupabaseWallet();

  // A pending payout is shown separately so it never looks like spendable cash.
  const pendingWithdrawal = wallet.ledger
    .filter((row) => row.type === "withdrawal" && row.status === "pending")
    .reduce((total, row) => total + Math.abs(row.amount), 0);

  const logout = async () => {
    await supabase.auth.signOut();
    actions.setLoggedIn(false);
    nav({ to: "/login" });
  };

  return (
    <div>
      <header className="bg-primary px-5 pb-16 pt-6 text-primary-foreground lg:rounded-b-3xl">
        <div className="flex items-center gap-4">
          <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full bg-accent">
            <img
              src={avatarIcon}
              alt=""
              className="h-full w-full object-cover"
            />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold">
              {profile?.member_id}
            </h1>
            <p className="text-sm opacity-75">{profile?.phone}</p>
            <p className="text-xs opacity-60">{email}</p>
          </div>
        </div>
      </header>

      <div className="-mt-10 mx-5 flex items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3.5 shadow-card">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Registered
          </p>
          <p className="mt-0.5 text-sm font-bold text-primary">
            {profile?.created_at ? fmtDate(profile.created_at) : "—"}
          </p>
        </div>
        <span className="rounded-full bg-tint-green px-3 py-1 text-[11px] font-bold text-primary">
          {profile?.role === "admin" ? "Admin" : "CAS member"}
        </span>
      </div>

      <WalletStats wallet={wallet} pendingWithdrawal={pendingWithdrawal} />

      <MenuGroup title="My Account">
        <button
          type="button"
          onClick={() => setPersonalOpen(true)}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted"
        >
          <MenuIcon icon={UserRound} />
          <span className="flex-1">
            <span className="block text-sm font-semibold text-primary">
              Personal Information
            </span>
            <span className="block text-xs text-muted-foreground">
              Member ID, phone and email
            </span>
          </span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </button>

        <PayoutAccount />

        <button
          type="button"
          onClick={() => setSecurityOpen(true)}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted"
        >
          <MenuIcon icon={ShieldCheck} />
          <span className="flex-1">
            <span className="block text-sm font-semibold text-primary">
              Security Settings
            </span>
            <span className="block text-xs text-muted-foreground">
              {unavailable
                ? "Not available yet"
                : hasPassword === null
                  ? "Loading…"
                  : hasPassword
                    ? "Withdrawal password is on"
                    : hasKeywords
                      ? "Recovery keywords are set"
                      : "Optional — password or keywords"}
            </span>
          </span>
          {hasPassword ? (
            <Check className="h-4 w-4 text-success" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </button>
      </MenuGroup>

      <MenuGroup title="My Activity">
        <MenuLink
          to="/wallet"
          icon={ReceiptText}
          label="Transaction History"
          hint="Deposits, withdrawals and income"
        />
        <MenuLink
          to="/wallet"
          icon={ShoppingBag}
          label="My Purchases"
          hint="Active and past packages"
        />
        <MenuLink
          to="/team"
          icon={Users}
          label="Referral History"
          hint="Team and commissions"
        />
      </MenuGroup>

      <MenuGroup title="Support">
        <MenuLink
          to="/notifications"
          icon={Bell}
          label="Notifications"
          hint="Account and reward alerts"
        />
        <MenuLink
          to="/support"
          icon={LifeBuoy}
          label="Help & Support"
          hint="Chat with the CAS team"
        />
        <MenuLink
          to="/about"
          icon={Info}
          label="About CAS"
          hint="How the platform works"
        />
      </MenuGroup>

      <section className="mx-5 mt-5">
        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center gap-3 rounded-2xl bg-card px-4 py-3.5 text-left text-destructive shadow-card transition-colors hover:bg-destructive/5"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-destructive/10">
            <LogOut className="h-[18px] w-[18px]" />
          </span>
          <span className="flex-1 text-sm font-bold">Logout</span>
          <ChevronRight className="h-4 w-4 opacity-50" />
        </button>
      </section>

      <div className="mt-8 flex justify-center">
        <Logo className="h-8 opacity-60" />
      </div>

      <Dialog open={personalOpen} onOpenChange={setPersonalOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-[400px] gap-0 rounded-[24px] border border-border bg-card p-5 shadow-[0_24px_60px_-24px_rgba(11,40,85,0.35)] sm:rounded-[24px] sm:p-6">
          <DialogHeader className="text-left">
            <DialogTitle className="text-xl font-extrabold text-primary">
              Personal information
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              Details linked to your CAS member account.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 divide-y divide-border overflow-hidden rounded-2xl border border-border">
            <InfoRow label="Member ID" value={profile?.member_id ?? "—"} />
            <InfoRow label="Phone" value={profile?.phone ?? "—"} />
            <InfoRow label="Email" value={email || "—"} />
            <InfoRow
              label="Referral code"
              value={profile?.referral_code ?? "—"}
            />
            <InfoRow
              label="Registered"
              value={profile?.created_at ? fmtDate(profile.created_at) : "—"}
            />
          </div>
          <button
            type="button"
            onClick={() => setPersonalOpen(false)}
            className="press mt-5 min-h-[48px] w-full rounded-2xl bg-primary text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Done
          </button>
        </DialogContent>
      </Dialog>

      <SecuritySettings
        open={securityOpen}
        onClose={() => setSecurityOpen(false)}
        hasPassword={hasPassword}
        hasKeywords={hasKeywords}
        unavailable={unavailable}
        refresh={refreshSecurity}
      />
    </div>
  );
}

function WalletStats({
  wallet,
  pendingWithdrawal,
}: {
  wallet: ReturnType<typeof useSupabaseWallet>;
  pendingWithdrawal: number;
}) {
  const stats = [
    { l: "Week income", v: wallet.thisWeek },
    { l: "Month income", v: wallet.thisMonth },
    { l: "Team bonus", v: wallet.teamBonus },
  ];

  return (
    <section className="mx-5 mt-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-extrabold text-primary">My Wallet</h2>
        <Link to="/wallet" className="text-sm font-bold text-accent">
          Details
        </Link>
      </div>

      <div className="relative overflow-hidden rounded-[24px] bg-primary p-5 text-primary-foreground shadow-card">
        <div className="pointer-events-none absolute -right-12 -top-14 h-36 w-36 rounded-full bg-accent/20 blur-2xl" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary-foreground/60">
              Available balance
            </p>
            <p className="mt-1 break-words text-[26px] font-extrabold leading-tight tracking-tight tabular-nums">
              {etb(Math.round(wallet.balance))}
            </p>
          </div>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
            <Wallet className="h-5 w-5" />
          </span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-2xl bg-card py-3.5 shadow-card">
        {stats.map(({ l, v }) => (
          <div key={l} className="min-w-0 px-3">
            <p className="truncate text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              {l}
            </p>
            <p className="mt-1 truncate text-[12px] font-extrabold text-primary tabular-nums sm:text-[13px]">
              {etb(Math.round(v))}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-3 divide-y divide-border overflow-hidden rounded-2xl bg-card shadow-card">
        <FlowRow
          icon={PiggyBank}
          tint="bg-tint-green"
          label="Total deposit"
          hint="Completed deposits"
          value={wallet.totalDeposit}
        />
        <FlowRow
          icon={Landmark}
          tint="bg-tint-orange"
          label="Total withdrawal"
          hint="Completed payouts"
          value={wallet.totalWithdrawal}
        />
        {pendingWithdrawal > 0 && (
          <FlowRow
            icon={Clock3}
            tint="bg-tint-orange"
            label="Pending withdrawal"
            hint="Awaiting admin approval"
            value={pendingWithdrawal}
          />
        )}
      </div>
    </section>
  );
}

function FlowRow({
  icon: Icon,
  tint,
  label,
  hint,
  value,
}: {
  icon: typeof PiggyBank;
  tint: string;
  label: string;
  hint: string;
  value: number;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-primary ${tint}`}
      >
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-primary">
          {label}
        </span>
        <span className="block text-[11px] text-muted-foreground">{hint}</span>
      </span>
      <span className="shrink-0 text-sm font-extrabold text-primary tabular-nums">
        {etb(Math.round(value))}
      </span>
    </div>
  );
}

function MenuGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mx-5 mt-5">
      <h2 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
        {title}
      </h2>
      <div className="divide-y divide-border overflow-hidden rounded-2xl bg-card shadow-card">
        {children}
      </div>
    </section>
  );
}

function MenuIcon({ icon: Icon }: { icon: typeof UserRound }) {
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-secondary text-primary">
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

function MenuLink({
  to,
  icon,
  label,
  hint,
}: {
  to: "/wallet" | "/team" | "/notifications" | "/support" | "/about";
  icon: typeof ReceiptText;
  label: string;
  hint: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted"
    >
      <MenuIcon icon={icon} />
      <span className="flex-1">
        <span className="block text-sm font-semibold text-primary">
          {label}
        </span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" />
    </Link>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <span className="text-xs font-semibold text-muted-foreground">
        {label}
      </span>
      <span className="max-w-[62%] break-words text-right text-sm font-bold text-primary">
        {value}
      </span>
    </div>
  );
}

function PayoutAccount() {
  const queryClient = useQueryClient();
  const { userId } = useSessionUser();
  const profileQuery = useProfile(userId);
  const saved = useStore((s) => s.payoutAccount);
  const savedName = useStore((s) => s.payoutAccountName);
  const settings = usePlatformSettings(["payout_name_required_from"]);
  const nameRequiredFrom = settings.data?.["payout_name_required_from"] ?? null;
  const nameRequired = payoutNameRequired(nameRequiredFrom);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(saved);
  const [name, setName] = useState(savedName);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const isValid = /^\d{13}$/.test(value);
  const nameValid = name.trim().length >= 2 && !/\d/.test(name);
  // Before the cutoff the number alone is enough; the name can wait.
  const nameOk = nameValid || (!nameRequired && name.trim() === "");
  const showError = touched && !isValid;
  const showNameError = touched && !nameOk;
  const complete = Boolean(saved && savedName);
  const masked = `${"•".repeat(Math.max(0, saved.length - 4))}${saved.slice(-4)}`;
  const inputTone = showError
    ? "border-destructive/60 focus-within:ring-destructive/15"
    : isValid
      ? "border-success/60 focus-within:ring-success/15"
      : "border-border focus-within:border-accent focus-within:ring-accent/15";

  // Restore the saved account from the shared profile query.
  useEffect(() => {
    const account =
      typeof profileQuery.data?.payout_account === "string"
        ? profileQuery.data.payout_account
        : "";
    if (!account) return;
    const holder =
      typeof profileQuery.data?.payout_account_name === "string"
        ? profileQuery.data.payout_account_name
        : "";
    actions.setPayoutAccount(account);
    actions.setPayoutAccountName(holder);
    setValue(account);
    setName(holder);
  }, [
    profileQuery.data?.payout_account,
    profileQuery.data?.payout_account_name,
  ]);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (!next) {
        setEditing(false);
        setTouched(false);
        setValue(saved);
        setName(savedName);
      }
      return next;
    });
  };

  const save = async () => {
    setTouched(true);
    if (saving || !isValid || !nameOk) return;
    const holder = name.trim().replace(/\s+/g, " ");
    setSaving(true);
    try {
      const { error } = await supabase.rpc("set_payout_account", {
        p_account: value,
        p_name: holder,
      });
      if (
        error &&
        !/could not find the function|does not exist/i.test(error.message)
      ) {
        toast.error("Could not save bank account", {
          description: error.message,
        });
        return;
      }
      actions.setPayoutAccount(value);
      if (holder) actions.setPayoutAccountName(holder);
      if (userId)
        void queryClient.invalidateQueries({
          queryKey: queryKeys.profile(userId),
        });
      setEditing(false);
      setTouched(false);
      toast.success("Bank account saved", {
        description: holder
          ? `Payouts go to ${holder} · CBE ${value.slice(-4)}.`
          : `Payouts go to CBE ${value.slice(-4)}. Add the holder name before ${payoutNameRequiredFromLabel(nameRequiredFrom)}.`,
      });
    } finally {
      setSaving(false);
    }
  };

  const showForm = !complete || editing;

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted"
      >
        <MenuIcon icon={Landmark} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-primary">
            Bank Account
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {complete
              ? `${savedName} · CBE ${masked}`
              : saved
                ? nameRequired
                  ? "Add the account holder name"
                  : `Add the holder name by ${payoutNameRequiredFromLabel(nameRequiredFrom)}`
                : "Attach your CBE payout account"}
          </span>
        </span>
        {complete ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-tint-green px-2 py-0.5 text-[10px] font-bold text-success">
            <Check className="h-3 w-3" /> Saved
          </span>
        ) : saved ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-tint-orange px-2 py-0.5 text-[10px] font-bold text-primary">
            Name needed
          </span>
        ) : null}
        <ChevronRight
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
            open ? "rotate-90" : ""
          }`}
        />
      </button>

      {open && (
        <div className="fade border-t border-border bg-surface/60 px-4 py-4">
          {showForm ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-primary">
                    CBE payout account
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Withdrawals are sent to this account.
                  </p>
                </div>
                {complete && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false);
                      setValue(saved);
                      setName(savedName);
                      setTouched(false);
                    }}
                    className="shrink-0 text-xs font-bold text-muted-foreground transition-colors hover:text-primary"
                  >
                    Cancel
                  </button>
                )}
              </div>

              <label className="mt-3 block">
                <span className="sr-only">CBE account number</span>
                <span
                  className={`flex items-center gap-2 rounded-2xl border bg-card px-3 transition-all duration-200 focus-within:ring-2 ${inputTone}`}
                >
                  <img
                    src={cbeLogo}
                    alt=""
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0 object-contain"
                  />
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={13}
                    value={value}
                    onChange={(e) =>
                      setValue(e.target.value.replace(/\D/g, "").slice(0, 13))
                    }
                    onBlur={() => setTouched(true)}
                    placeholder="13-digit CBE account number"
                    aria-invalid={showError}
                    className="min-w-0 flex-1 bg-transparent py-3.5 text-sm font-bold tracking-[0.08em] outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground/70"
                  />
                  {isValid && (
                    <Check
                      className="h-4 w-4 shrink-0 text-success"
                      strokeWidth={3}
                    />
                  )}
                </span>
              </label>

              <div className="mt-2 flex items-start justify-between gap-3">
                <p
                  aria-live="polite"
                  className={`flex items-center gap-1.5 text-[11px] transition-colors ${
                    showError
                      ? "text-destructive"
                      : isValid
                        ? "text-success"
                        : "text-muted-foreground"
                  }`}
                >
                  {showError ? (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  ) : isValid ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : null}
                  {showError
                    ? value.length === 0
                      ? "Enter your 13-digit CBE account number."
                      : `Enter all 13 digits — ${13 - value.length} more needed.`
                    : isValid
                      ? "Valid CBE account number."
                      : "Numbers only · exactly 13 digits."}
                </p>
                <span
                  className={`shrink-0 text-[11px] font-bold tabular-nums ${
                    isValid ? "text-success" : "text-muted-foreground"
                  }`}
                >
                  {value.length}/13
                </span>
              </div>

              <label className="mt-4 block">
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  Account holder name
                </span>
                <span
                  className={`flex items-center gap-2 rounded-2xl border bg-card px-3 transition-all duration-200 focus-within:ring-2 ${
                    showNameError
                      ? "border-destructive/60 focus-within:ring-destructive/15"
                      : nameValid
                        ? "border-success/60 focus-within:ring-success/15"
                        : "border-border focus-within:border-accent focus-within:ring-accent/15"
                  }`}
                >
                  <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <input
                    autoComplete="name"
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => setTouched(true)}
                    placeholder="Full name on the bank account"
                    aria-invalid={showNameError}
                    className="min-w-0 flex-1 bg-transparent py-3.5 text-sm font-bold outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
                  />
                  {nameValid && (
                    <Check
                      className="h-4 w-4 shrink-0 text-success"
                      strokeWidth={3}
                    />
                  )}
                </span>
                <span
                  className={`mt-1.5 block text-[11px] leading-4 ${
                    showNameError ? "text-destructive" : "text-muted-foreground"
                  }`}
                >
                  Must match the name on your CBE account. The admin checks it
                  before paying out.
                  {!nameRequired &&
                    ` Required from ${payoutNameRequiredFromLabel(nameRequiredFrom)} — you can save the number now and add the name later.`}
                </span>
              </label>

              <button
                type="submit"
                disabled={!isValid || !nameOk || saving}
                className={`press mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-extrabold transition-all duration-200 ${
                  isValid && nameOk && !saving
                    ? "bg-accent text-accent-foreground shadow-[0_14px_28px_-16px_rgba(255,148,24,0.9)] hover:bg-accent/90"
                    : "cursor-not-allowed bg-secondary text-muted-foreground"
                }`}
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : complete ? (
                  "Update Bank Account"
                ) : (
                  "Save Bank Account"
                )}
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-2xl border border-success/25 bg-tint-green p-3.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-success shadow-card">
                  <Check className="h-5 w-5" strokeWidth={2.6} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    Saved CBE account
                  </p>
                  <p className="mt-0.5 truncate text-sm font-bold text-primary">
                    {savedName || "No holder name yet"}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-xs font-bold tracking-[0.14em] text-muted-foreground">
                    {masked}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-white/70 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-success">
                  Active
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditing(true);
                  setValue(saved);
                  setName(savedName);
                  setTouched(false);
                }}
                className="press flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-border bg-card text-sm font-bold text-primary transition-colors hover:border-accent hover:bg-tint-orange/40"
              >
                <Pencil className="h-4 w-4" /> Edit bank account
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
