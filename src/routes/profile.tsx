import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bell,
  Check,
  ChevronRight,
  Clock3,
  Info,
  Landmark,
  LifeBuoy,
  LogOut,
  PiggyBank,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { fmtDate, etb, maskAccount } from "@/lib/format";
import { actions, useStore } from "@/lib/store";
import { Logo } from "@/components/cas/Logo";
import { supabase } from "@/lib/supabase";
import { useSupabaseWallet } from "@/lib/use-supabase-wallet";
import {
  SecuritySettings,
  useWithdrawalPasswordStatus,
} from "@/components/cas/SecuritySettings";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys, useProfile, useSessionUser } from "@/lib/queries";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import avatarIcon from "@/assets/avatar.webp";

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
            <p className="mt-1 text-[11px] text-primary-foreground/60">
              Ready for your next package or payout
            </p>
          </div>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
            <Wallet className="h-5 w-5" />
          </span>
        </div>
        <div className="relative mt-4 grid grid-cols-2 gap-2">
          <Link
            to="/recharge"
            className="press flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-accent text-sm font-extrabold text-accent-foreground transition-colors hover:bg-accent/90"
          >
            <ArrowDownToLine className="h-4 w-4" /> Recharge
          </Link>
          <Link
            to="/withdraw"
            className="press flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white/10 text-sm font-bold text-white ring-1 ring-white/15 transition-colors hover:bg-white/15"
          >
            <ArrowUpFromLine className="h-4 w-4" /> Withdraw
          </Link>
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
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(saved);

  // Restore the saved account from the shared profile query.
  useEffect(() => {
    const account =
      typeof profileQuery.data?.payout_account === "string"
        ? profileQuery.data.payout_account
        : "";
    if (!account) return;
    actions.setPayoutAccount(account);
    setValue(account);
  }, [profileQuery.data?.payout_account]);

  const save = async () => {
    if (!/^\d{13}$/.test(value)) {
      toast.error("Enter a valid 13-digit CBE account number");
      return;
    }
    const { error } = await supabase.rpc("set_payout_account", {
      p_account: value,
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
    if (userId)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.profile(userId),
      });
    setOpen(false);
    toast.success("Bank account saved", {
      description: "Your CBE account details are attached.",
    });
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted"
      >
        <MenuIcon icon={Landmark} />
        <span className="flex-1">
          <span className="block text-sm font-semibold text-primary">
            Bank Account
          </span>
          <span className="block text-xs text-muted-foreground">
            {saved
              ? `CBE ${maskAccount(saved)}`
              : "Attach your CBE payout account"}
          </span>
        </span>
        {saved ? (
          <Check className="h-4 w-4 text-success" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        )}
      </button>
      {open && (
        <div className="border-t px-4 py-4">
          <label className="block">
            <span className="text-sm font-semibold">CBE account number</span>
            <input
              inputMode="numeric"
              maxLength={13}
              value={value}
              onChange={(e) =>
                setValue(e.target.value.replace(/\D/g, "").slice(0, 13))
              }
              placeholder="13-digit CBE account"
              className="mt-2 w-full rounded-xl border bg-surface px-3 py-3 text-sm font-bold outline-none focus:border-accent"
            />
          </label>
          <button
            type="button"
            onClick={save}
            className="press mt-3 w-full rounded-xl bg-accent py-3 text-sm font-bold text-accent-foreground"
          >
            Save Bank Account
          </button>
        </div>
      )}
    </div>
  );
}
