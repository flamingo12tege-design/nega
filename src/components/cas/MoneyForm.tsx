import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowUpRight, Check, LockKeyhole } from "lucide-react";
import cbeLogo from "@/assets/cbe-logo.png";
import depositWallet from "@/assets/deposit-wallet.webp";
import withdrawWallet from "@/assets/withdraw-wallet.webp";
import { etb, maskAccount } from "@/lib/format";
import { rewardRules } from "@/lib/mock-data";
import { payoutNameRequiredFromLabel } from "@/lib/payout-name";
import { actions, minimumRechargeAmount, useStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { saveWithdrawalReceipt } from "@/lib/withdrawal-receipt";
import { useWithdrawalSecurityStatus } from "@/lib/queries";

const methods = ["CBE"];

export function MoneyForm({
  kind,
  max,
  payoutAccount,
  payoutAccountName,
  minimumWithdrawal = rewardRules.minimumWithdrawal,
  nameRequired = false,
  nameRequiredFrom,
  embedded = false,
}: {
  kind: "Recharge" | "Withdraw";
  max?: number;
  payoutAccount?: string;
  /** Name printed on the payout bank account; the admin compares it. */
  payoutAccountName?: string;
  minimumWithdrawal?: number;
  /** The holder name is only mandatory from the configured date on. */
  nameRequired?: boolean;
  /** Raw `payout_name_required_from` value, used for the hint text. */
  nameRequiredFrom?: string | null;
  /** Render inside an existing card instead of creating its own surface. */
  embedded?: boolean;
}) {
  const navigate = useNavigate();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CBE");
  const [account, setAccount] = useState(payoutAccount ?? "");
  const [accountName, setAccountName] = useState(payoutAccountName ?? "");
  const [withdrawPassword, setWithdrawPassword] = useState("");
  const security = useWithdrawalSecurityStatus();
  const needsPassword =
    kind === "Withdraw" && security.data?.hasPassword === true;

  // Keep the field in sync when the profile loads the saved name.
  useEffect(() => {
    if (payoutAccountName) setAccountName(payoutAccountName);
  }, [payoutAccountName]);

  const saveAccount = async () => {
    if (!/^\d{13}$/.test(account)) {
      toast.error("Enter a valid 13-digit CBE account number");
      return;
    }
    const holder = accountName.trim().replace(/\s+/g, " ");
    const holderInvalid = holder.length < 2 || /\d/.test(holder);
    // Before the cutoff the account number alone is enough; from it on the name
    // must be saved so the admin can verify the payout owner.
    if (holder !== "" && holderInvalid) {
      toast.error("Enter the account holder name", {
        description: "Use the full name printed on your CBE bank account.",
      });
      return;
    }
    if (nameRequired && holder === "") {
      toast.error("Enter the account holder name", {
        description: "Use the full name printed on your CBE bank account.",
      });
      return;
    }
    // Persist to the profile so the account survives reloads and is available
    // when the admin processes the withdrawal.
    const { error } = await supabase.rpc("set_payout_account", {
      p_account: account,
      p_name: holder,
    });
    if (error) {
      const detail = /could not find the function|does not exist/i.test(
        error.message,
      )
        ? "Run WITHDRAWAL_ELIGIBILITY.sql in Supabase to enable saved accounts."
        : error.message;
      toast.error("Could not save bank account", { description: detail });
      return;
    }
    actions.setPayoutAccount(account);
    if (holder) actions.setPayoutAccountName(holder);
    toast.success("Bank account saved", {
      description: holder
        ? `Payouts go to ${holder} · CBE ${account.slice(-4)}.`
        : `Payouts go to CBE ${account.slice(-4)}. Add the holder name before ${payoutNameRequiredFromLabel(nameRequiredFrom)}.`,
    });
  };
  const n = Number(amount);
  const minPackageAmount = useStore(minimumRechargeAmount);
  const packages = useStore((s) => s.packages);
  const packagePrices = useMemo(
    () =>
      Array.from(
        new Set(
          packages
            .map((p) => Number(p.price))
            .filter((v) => Number.isFinite(v) && v > 0),
        ),
      ).sort((a, b) => a - b),
    [packages],
  );
  const isWithdraw = kind === "Withdraw";
  const minimumAmount = isWithdraw ? minimumWithdrawal : minPackageAmount;
  const amountLabel = isWithdraw ? "withdrawal" : "recharge";
  // The RPC rounds the fee to whole birr; keep the UI identical.
  const fee = isWithdraw
    ? Math.round((n * rewardRules.withdrawalFeePercent) / 100)
    : 0;
  const quickAmounts =
    packagePrices.length > 0 ? packagePrices : [minPackageAmount];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isWithdraw && !rewardRules.withdrawalAmounts.includes(n)) {
      toast.error("Choose one of the fixed withdrawal amounts");
      return;
    }
    if (!n || n < minimumAmount) {
      toast.error(`Minimum ${amountLabel} amount is ${etb(minimumAmount)}`);
      return;
    }
    if (max !== undefined && n > max) {
      toast.error("Amount exceeds your available balance");
      return;
    }

    if (isWithdraw) {
      if (!payoutAccount) {
        toast.error("Save your CBE account before withdrawing");
        return;
      }
      if (nameRequired && !payoutAccountName) {
        toast.error("Add the account holder name", {
          description:
            "The admin must verify the name on your bank account before paying out.",
        });
        return;
      }
      if (needsPassword && !withdrawPassword) {
        toast.error("Enter your withdrawal password");
        return;
      }

      const { data: requestId, error } = await supabase.rpc(
        "request_withdrawal",
        {
          p_amount: n,
          p_account: payoutAccount,
          p_method: method,
          p_password: needsPassword ? withdrawPassword : null,
        },
      );

      if (error) {
        const message = error.message;
        if (/enter your withdrawal password/i.test(message)) {
          toast.error("Enter your withdrawal password", {
            description:
              "It is required because you enabled it in Profile → Security Settings.",
          });
          return;
        }
        if (/incorrect withdrawal password/i.test(message)) {
          toast.error("Incorrect withdrawal password", {
            description: "Check it in Profile → Security Settings.",
          });
          return;
        }
        if (/buy a package|active package/i.test(message)) {
          toast.error("Active package required", {
            description:
              "Withdrawals unlock while your package is active and earning.",
          });
          return;
        }
        if (/not verified yet|deposit is not verified/i.test(message)) {
          toast.error("Deposit not verified yet", { description: message });
          return;
        }
        if (/verified cbe deposit is required/i.test(message)) {
          toast.error("Verified deposit required", {
            description:
              "Make a CBE deposit and wait for it to be approved before withdrawing.",
          });
          return;
        }
        if (
          /could not find the function|does not exist|unexpected argument|unknown function/i.test(
            message,
          )
        ) {
          toast.error("Withdrawals need the latest update", {
            description: "Please run WITHDRAWAL_ELIGIBILITY.sql in Supabase.",
          });
          return;
        }
        toast.error("Withdrawal request failed", { description: message });
        return;
      }

      // Keep the bank number out of the URL, history and Referer header.
      saveWithdrawalReceipt({
        amount: n,
        account: payoutAccount,
        method,
        reference: String(
          requestId ?? `WD-${Date.now().toString(36).toUpperCase()}`,
        ),
      });
      navigate({ to: "/withdraw/success", replace: true });
      return;
    }

    navigate({ to: "/recharge/payment", search: { amount: n, method } });
  };
  return (
    <form
      onSubmit={submit}
      className={
        embedded
          ? "space-y-5"
          : "-mt-4 mx-5 space-y-4 rounded-3xl bg-card p-5 shadow-card"
      }
    >
      {!(embedded && isWithdraw) && (
        <div className="flex items-center gap-3">
          <img
            src={isWithdraw ? withdrawWallet : depositWallet}
            alt=""
            aria-hidden="true"
            className="h-14 w-14 shrink-0 object-contain"
          />
          <div>
            <p className="text-sm font-extrabold text-primary">
              {isWithdraw ? "Send to your bank" : "Add to your wallet"}
            </p>
            <p className="text-xs text-muted-foreground">
              {isWithdraw
                ? "Wallet credits only · 10% fee"
                : "CBE transfer · admin review"}
            </p>
          </div>
        </div>
      )}

      {max !== undefined && kind === "Recharge" && (
        <p className="text-sm text-muted-foreground">
          Withdrawable income:{" "}
          <span className="font-bold text-primary">{etb(max)}</span>
        </p>
      )}

      {isWithdraw ? (
        <div className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-primary">
                Withdrawal amount
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Choose one fixed amount
              </p>
            </div>
            <span className="rounded-full bg-secondary px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
              ETB
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {rewardRules.withdrawalAmounts.map((v) => {
              const unavailable =
                (max !== undefined && v > max) || v < minimumAmount;
              const selected = n === v;
              return (
                <button
                  type="button"
                  key={v}
                  disabled={unavailable}
                  aria-pressed={selected}
                  onClick={() => setAmount(String(v))}
                  className={`press flex min-h-[56px] flex-col items-center justify-center rounded-2xl border px-1 transition-all duration-200 ${
                    selected
                      ? "border-accent bg-accent text-accent-foreground shadow-[0_12px_24px_-14px_rgba(255,148,24,0.9)] ring-2 ring-accent/25"
                      : "border-border bg-surface text-primary hover:border-accent/50 hover:bg-tint-orange/40"
                  } ${unavailable ? "cursor-not-allowed opacity-35" : ""}`}
                >
                  <span
                    className={`text-[9px] font-extrabold uppercase tracking-[0.12em] ${
                      selected ? "opacity-70" : "text-muted-foreground"
                    }`}
                  >
                    ETB
                  </span>
                  <span className="mt-0.5 text-[15px] font-extrabold leading-none tabular-nums">
                    {v.toLocaleString("en-US")}
                  </span>
                </button>
              );
            })}
          </div>

          {n > 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Amount</span>
                <span className="font-bold text-primary tabular-nums">
                  {etb(n)}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  Fee ({rewardRules.withdrawalFeePercent}%)
                </span>
                <span className="font-bold text-primary tabular-nums">
                  − {etb(fee)}
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-between border-t border-border pt-2.5">
                <span className="text-xs font-semibold text-primary">
                  You receive
                </span>
                <span className="text-sm font-extrabold text-success tabular-nums">
                  {etb(n - fee)}
                </span>
              </div>
            </div>
          ) : (
            <p className="rounded-2xl bg-surface px-3.5 py-3 text-xs leading-5 text-muted-foreground">
              Fixed amounts only · {rewardRules.withdrawalFeePercent}% fee ·
              Minimum {etb(minimumAmount)}
            </p>
          )}
        </div>
      ) : (
        <>
          <label className="block">
            <span className="text-sm font-semibold">Amount (ETB)</span>
            <input
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
              placeholder="0"
              className="mt-1 w-full rounded-2xl border bg-surface px-4 py-3.5 text-xl font-extrabold outline-none focus:border-accent"
            />
          </label>
          <div className="rounded-2xl bg-muted p-3.5 text-xs leading-5 text-muted-foreground">
            <p>
              Minimum recharge: {etb(minimumAmount)} — the price of the cheapest
              available package.
            </p>
          </div>
          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, Math.min(quickAmounts.length, 4))}, minmax(0, 1fr))`,
            }}
          >
            {quickAmounts.map((v) => (
              <button
                type="button"
                key={v}
                onClick={() => setAmount(String(v))}
                className="press rounded-xl bg-secondary py-2.5 text-xs font-bold text-primary transition-colors hover:bg-secondary/70"
              >
                {v.toLocaleString()}
              </button>
            ))}
          </div>
        </>
      )}

      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          {isWithdraw ? "Payout method" : "Payment method"}
        </p>
        <div className="mt-2 flex gap-2">
          {methods.map((m) => (
            <button
              type="button"
              key={m}
              onClick={() => setMethod(m)}
              className={`press flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-2xl border text-sm font-bold transition-colors ${
                method === m
                  ? "border-accent bg-tint-orange text-primary"
                  : "border-border bg-surface text-muted-foreground"
              }`}
            >
              {m === "CBE" && (
                <img src={cbeLogo} alt="" className="h-5 w-5 object-contain" />
              )}
              {m === "CBE" ? "CBE Bank Transfer" : m}
              {method === m && <Check className="h-4 w-4 text-accent" />}
            </button>
          ))}
        </div>
      </div>

      {isWithdraw && !payoutAccount && (
        <div className="rounded-2xl border border-accent/40 bg-tint-orange p-3.5">
          <p className="text-sm font-bold text-primary">Add your CBE account</p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            {nameRequired
              ? "Required before you can request a payout. Use the name printed on the account."
              : `Required before you can request a payout. The account holder name is needed from ${payoutNameRequiredFromLabel(nameRequiredFrom)}.`}
          </p>
          <div className="mt-3 space-y-2">
            <div className="relative">
              <img
                src={cbeLogo}
                alt=""
                className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 object-contain"
              />
              <input
                value={account}
                onChange={(e) =>
                  setAccount(e.target.value.replace(/\D/g, "").slice(0, 13))
                }
                placeholder="13-digit CBE account"
                inputMode="numeric"
                className="w-full rounded-xl border border-border bg-card py-3 pl-10 pr-3 text-sm font-bold outline-none focus:border-accent"
              />
            </div>
            <input
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder={
                nameRequired
                  ? "Account holder name"
                  : "Account holder name (optional for now)"
              }
              autoComplete="name"
              maxLength={80}
              className="w-full rounded-xl border border-border bg-card px-3 py-3 text-sm font-bold outline-none focus:border-accent"
            />
            {!nameRequired && (
              <p className="px-1 text-[11px] leading-4 text-muted-foreground">
                You can withdraw with the account number alone until{" "}
                {payoutNameRequiredFromLabel(nameRequiredFrom)}.
              </p>
            )}
            <button
              type="button"
              onClick={saveAccount}
              className="press w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {isWithdraw && payoutAccount && (
        <div className="flex items-center gap-3 rounded-2xl border border-success/25 bg-tint-green p-3.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-success shadow-card">
            <Check className="h-5 w-5" strokeWidth={2.6} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              Payout account · {method}
            </p>
            <p className="truncate text-sm font-extrabold text-primary">
              {payoutAccountName ||
                (nameRequired
                  ? "Holder name missing"
                  : "Holder name not added yet")}
            </p>
            <p className="truncate text-xs font-semibold text-muted-foreground">
              CBE {maskAccount(payoutAccount)}
            </p>
            {!payoutAccountName && !nameRequired && (
              <p className="mt-1 text-[11px] font-semibold text-primary">
                Required from {payoutNameRequiredFromLabel(nameRequiredFrom)}
              </p>
            )}
          </div>
          <Link
            to="/profile"
            className="shrink-0 rounded-full bg-white/70 px-3 py-1.5 text-[11px] font-extrabold text-primary transition-colors hover:bg-white"
          >
            Change
          </Link>
        </div>
      )}

      {isWithdraw && needsPassword && (
        <label className="block">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            <LockKeyhole className="h-3.5 w-3.5" />
            Withdrawal password
          </span>
          <input
            type="password"
            value={withdrawPassword}
            onChange={(e) => setWithdrawPassword(e.target.value)}
            autoComplete="off"
            placeholder="Your security password"
            className="mt-2 w-full rounded-2xl border border-border bg-surface px-4 py-3 text-sm outline-none focus:border-accent"
          />
          <span className="mt-1.5 block text-[11px] leading-4 text-muted-foreground">
            Set in Profile → Security Settings. Forgot it? Reset there with your
            recovery keywords.
          </span>
        </label>
      )}

      <button
        type="submit"
        disabled={isWithdraw && !n}
        className={`press flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-extrabold transition-all ${
          isWithdraw && !n
            ? "cursor-not-allowed bg-secondary text-muted-foreground"
            : "bg-accent text-accent-foreground shadow-[0_16px_30px_-16px_rgba(255,148,24,0.85)] hover:bg-accent/90"
        }`}
      >
        {isWithdraw ? (
          n ? (
            <>
              Withdraw {etb(n)}
              <ArrowUpRight className="h-4 w-4" />
            </>
          ) : (
            "Select an amount"
          )
        ) : (
          "Recharge"
        )}
      </button>
      <p className="text-center text-[11px] leading-5 text-muted-foreground">
        {isWithdraw
          ? "Withdraw using the credits in your wallet while your package is active — deposits and welcome credits stay in your wallet."
          : "Your balance updates after the payment is confirmed."}
      </p>
    </form>
  );
}
