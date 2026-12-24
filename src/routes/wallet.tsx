import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { Camera, Clock3, RotateCw } from "lucide-react";
import { useSupabaseWallet } from "@/lib/use-supabase-wallet";
import { etb, fmtDate } from "@/lib/format";
import { PageHeader, Section } from "@/components/cas/AppShell";
import { StatusPill } from "@/components/cas/StatusPill";
import {
  usePurchases,
  useSessionUser,
  useWithdrawalProofs,
} from "@/lib/queries";

export const Route = createFileRoute("/wallet")({
  head: () => ({
    meta: [
      { title: "My Wallet — CAS" },
      {
        name: "description",
        content: "Your CAS balances, bonuses, purchases and transactions.",
      },
      { property: "og:title", content: "My Wallet — CAS" },
      {
        property: "og:description",
        content: "Your CAS balances, bonuses, purchases and transactions.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  const { userId } = useSessionUser();
  const purchasesQuery = usePurchases(userId);
  const wallet = useSupabaseWallet();
  const balance = wallet.balance;
  const history = useMemo(
    () =>
      wallet.ledger.map((row) => ({
        id: row.id,
        type:
          row.type === "daily_income"
            ? "Daily income"
            : row.type === "monthly_salary"
              ? "Monthly salary"
              : row.type === "team_commission"
                ? "Team commission"
                : row.type === "referral_bonus" ||
                    row.type === "recruitment_bonus"
                  ? "Referral bonus"
                  : row.type === "withdrawal"
                    ? "Withdrawal"
                    : row.type === "lucky_wheel"
                      ? "Lucky wheel"
                      : row.type === "adjustment"
                        ? "Adjustment"
                        : row.type === "task_reward"
                          ? "Task reward"
                          : "Wallet transaction",
        note:
          row.type === "team_commission" || row.type === "recruitment_bonus"
            ? (row.description ?? "")
            : "",
        amount: row.amount,
        date: row.created_at,
        status: row.status,
      })),
    [wallet.ledger],
  );
  const livePurchases = purchasesQuery.data ?? [];
  const proofsQuery = useWithdrawalProofs(userId);
  const proofByWithdrawal = new Map(
    (proofsQuery.data ?? []).map((p) => [p.withdrawal_id, p]),
  );
  const latestWithdrawal = wallet.ledger.find(
    (r) => r.type === "withdrawal" && r.status === "completed",
  );
  const latestProof = latestWithdrawal
    ? proofByWithdrawal.get(latestWithdrawal.id)
    : undefined;
  return (
    <div>
      <PageHeader title="My Wallet" back />
      <div className="-mt-4 mx-5 rounded-3xl bg-card p-5 shadow-card">
        <p className="text-xs text-muted-foreground">Wallet balance</p>
        <p className="text-3xl font-extrabold text-primary">
          {etb(Math.round(balance))}
        </p>
        <div className="mt-4 grid grid-cols-3 gap-3 border-t pt-4">
          <div>
            <p className="text-xs text-muted-foreground">Balance</p>
            <p className="font-bold">{etb(Math.round(wallet.balance))}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Team bonus</p>
            <p className="font-bold">{etb(Math.round(wallet.teamBonus))}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Pay income</p>
            <p className="font-bold">{etb(Math.round(wallet.payIncome))}</p>
          </div>
        </div>
        <p className="mt-3 rounded-xl bg-muted p-3 text-xs text-muted-foreground">
          Withdrawals need an active package. While it is active, daily income,
          team commission, referrals, free-task rewards, lucky wheel wins,
          monthly salary and admin adjustments are withdrawable. Deposits and
          welcome credits stay in your wallet.
        </p>
      </div>
      {latestWithdrawal && (
        <Section title="Withdrawal proof">
          <div className="rounded-2xl bg-card p-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-primary">
                  {etb(Math.abs(Math.round(latestWithdrawal.amount)))} payout
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Approved · {fmtDate(latestWithdrawal.created_at)}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  latestProof?.status === "approved"
                    ? "bg-success/15 text-success"
                    : latestProof?.status === "pending"
                      ? "bg-warning/20 text-primary"
                      : "bg-secondary text-primary"
                }`}
              >
                {latestProof?.status === "approved"
                  ? "+1 spin earned"
                  : latestProof?.status === "pending"
                    ? "Under review"
                    : latestProof?.status === "rejected"
                      ? "Upload again"
                      : "+1 spin"}
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              {latestProof?.status === "approved"
                ? "Your proof was approved and the lucky spin is in your account."
                : latestProof?.status === "pending"
                  ? "Your screenshot is waiting for admin review. The +1 spin is added after approval."
                  : latestProof?.status === "rejected"
                    ? "That screenshot was not approved. Upload a clearer image to earn the spin."
                    : "Upload your payment screenshot to earn 1 lucky wheel spin after admin approval."}
            </p>
            {latestProof?.status === "approved" ? (
              <>
                <Link
                  to="/lucky-wheel"
                  className="press mt-3 flex items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-extrabold text-accent-foreground transition hover:bg-accent/90"
                >
                  <RotateCw className="h-4 w-4" />
                  Spin the Lucky Wheel
                </Link>
                <p className="mt-2 text-center text-[11px] text-muted-foreground">
                  Your screenshot is now shown to other customers under{" "}
                  <Link
                    to="/proofs"
                    search={{ proof: undefined }}
                    className="font-bold text-accent"
                  >
                    Payment proofs
                  </Link>{" "}
                  on Home.
                </p>
              </>
            ) : latestProof?.status === "pending" ? (
              <p className="mt-3 flex items-center gap-2 rounded-xl bg-muted px-3 py-2.5 text-xs font-semibold text-muted-foreground">
                <Clock3 className="h-4 w-4 shrink-0 text-warning" />
                Submitted {fmtDate(latestProof.submitted_at)} — no action
                needed.
              </p>
            ) : (
              <Link
                to="/withdrawal-proof"
                search={{ withdrawal: latestWithdrawal.id }}
                className="press mt-3 flex items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-extrabold text-accent-foreground transition hover:bg-accent/90"
              >
                <Camera className="h-4 w-4" />
                {latestProof?.status === "rejected"
                  ? "Upload a new image"
                  : "Upload proof · earn 1 spin"}
              </Link>
            )}
          </div>
        </Section>
      )}
      <Section title="My Purchases">
        <div className="divide-y overflow-hidden rounded-2xl bg-card shadow-card">
          {livePurchases.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              No packages purchased yet.
            </p>
          ) : (
            livePurchases.map((purchase) => {
              return (
                <div key={purchase.id} className="flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">
                      {purchase.package_id}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {etb(Math.round(purchase.amount))} ·{" "}
                      {purchase.payment_method}
                    </p>
                  </div>
                  <StatusPill
                    s={
                      purchase.status === "approved"
                        ? "Approved"
                        : purchase.status === "rejected"
                          ? "Rejected"
                          : "Pending"
                    }
                  />
                </div>
              );
            })
          )}
        </div>
      </Section>
      <Section title="Transaction History">
        <div className="divide-y overflow-hidden rounded-2xl bg-card shadow-card">
          {history.map((t) => {
            const status =
              t.status === "approved"
                ? "Approved"
                : t.status === "rejected"
                  ? "Rejected"
                  : t.status === "pending"
                    ? "Pending"
                    : t.status;
            const statusColor =
              t.status === "rejected"
                ? "text-destructive"
                : t.status === "approved"
                  ? "text-success"
                  : t.status === "pending"
                    ? "text-warning"
                    : "";
            const amountColor =
              t.status === "rejected" || t.amount < 0
                ? "text-destructive"
                : "text-success";
            return (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 p-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold">{t.type}</p>
                  {t.note && (
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {t.note}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {fmtDate(t.date)} ·{" "}
                    <span className={`font-bold ${statusColor}`}>{status}</span>
                  </p>
                </div>
                <p className={`shrink-0 font-extrabold ${amountColor}`}>
                  {t.amount > 0 ? "+" : t.amount < 0 ? "-" : ""}
                  {etb(Math.abs(Math.round(t.amount)))}
                </p>
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}
