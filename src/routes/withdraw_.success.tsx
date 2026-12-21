import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  Hash,
  Headphones,
  Landmark,
  LockKeyhole,
  Percent,
  ReceiptText,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/cas/Logo";
import withdrawWallet from "@/assets/withdraw-wallet-cutout.webp";
import { etb, maskAccount } from "@/lib/format";
import { rewardRules } from "@/lib/mock-data";
import {
  takeWithdrawalReceipt,
  type WithdrawalReceipt,
} from "@/lib/withdrawal-receipt";

export const Route = createFileRoute("/withdraw_/success")({
  head: () => ({
    meta: [
      { title: "Withdrawal submitted — CAS" },
      {
        name: "description",
        content: "Your CAS withdrawal request has been submitted for review.",
      },
      { property: "og:title", content: "Withdrawal submitted — CAS" },
      {
        property: "og:description",
        content: "Your CAS withdrawal request has been submitted for review.",
      },
    ],
  }),
  component: Page,
});

const TIME_ZONE = "Africa/Addis_Ababa";

/** "Dec 21, 2026 • 01:24 PM" */
function formatRequestTime(iso: string) {
  return new Date(iso)
    .toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: TIME_ZONE,
    })
    .replace(/(\d{4}),\s*/, "$1 • ");
}

/** "Dec 21, 01:24 PM" for the compact timeline column. */
function formatTimelineTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  });
}

/** Soft skyline and hills behind the wallet illustration. */
function HeaderBackdrop() {
  return (
    <svg
      viewBox="0 0 400 140"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[132px] w-full [mask-image:linear-gradient(to_bottom,black_76%,transparent)]"
    >
      <g fill="#16a34a" fillOpacity="0.08">
        {/* Hills */}
        <path d="M0 140 C48 114 108 108 168 120 C238 134 302 110 400 116 L400 140 Z" />
        {/* Small trees */}
        <circle cx="16" cy="112" r="10" />
        <rect x="14" y="118" width="4" height="16" rx="1" />
        <circle cx="386" cy="114" r="10" />
        <rect x="384" y="120" width="4" height="14" rx="1" />
        {/* Left buildings */}
        <rect x="30" y="78" width="24" height="44" rx="2" />
        <rect x="60" y="58" width="34" height="64" rx="2" />
        <path d="M98 122 V86 l14 -12 14 12 v36 Z" />
        <rect x="130" y="50" width="38" height="72" rx="2" />
        <rect x="174" y="74" width="28" height="48" rx="2" />
        {/* Centre tower */}
        <path d="M236 122 V64 h8 V52 h4 v12 h8 v58 Z" />
        <path d="M249 52 L253 22 L257 52 Z" />
        {/* Right buildings */}
        <rect x="276" y="66" width="32" height="56" rx="2" />
        <rect x="314" y="84" width="24" height="38" rx="2" />
        <rect x="342" y="72" width="28" height="50" rx="2" />
      </g>
      <g fill="#ffffff" fillOpacity="0.7">
        <rect x="67" y="66" width="5" height="6" rx="1" />
        <rect x="78" y="66" width="5" height="6" rx="1" />
        <rect x="67" y="79" width="5" height="6" rx="1" />
        <rect x="78" y="79" width="5" height="6" rx="1" />
        <rect x="138" y="60" width="6" height="7" rx="1" />
        <rect x="151" y="60" width="6" height="7" rx="1" />
        <rect x="138" y="74" width="6" height="7" rx="1" />
        <rect x="151" y="74" width="6" height="7" rx="1" />
        <rect x="284" y="75" width="5" height="6" rx="1" />
        <rect x="295" y="75" width="5" height="6" rx="1" />
        <rect x="284" y="88" width="5" height="6" rx="1" />
        <rect x="295" y="88" width="5" height="6" rx="1" />
        <rect x="350" y="81" width="5" height="6" rx="1" />
        <rect x="360" y="81" width="5" height="6" rx="1" />
        <rect x="350" y="94" width="5" height="6" rx="1" />
        <rect x="360" y="94" width="5" height="6" rx="1" />
      </g>
    </svg>
  );
}

/** Three green spark strokes at the top-right of the wallet. */
function WalletSpark() {
  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="absolute -right-10 -top-5 h-10 w-10"
    >
      <g
        fill="none"
        stroke="#22c55e"
        strokeWidth="3.4"
        strokeLinecap="round"
        opacity="0.85"
      >
        <path d="M22 9 L25 3" />
        <path d="M29 14 L34 11" />
        <path d="M32 22 L38 21" />
      </g>
    </svg>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Hash;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="flex shrink-0 items-center gap-2.5 text-[13px] font-medium text-muted-foreground">
        <Icon className="h-4 w-4 shrink-0 text-primary/55" strokeWidth={2} />
        {label}
      </span>
      <span className="truncate text-right text-[13px] font-semibold text-primary tabular-nums">
        {value}
      </span>
    </div>
  );
}

function Page() {
  const [receipt, setReceipt] = useState<WithdrawalReceipt | null>(null);
  const [submittedAt] = useState(() => new Date().toISOString());

  useEffect(() => {
    // Old links with sensitive query params are stripped and never displayed.
    const params = new URLSearchParams(window.location.search);
    if (["amount", "account", "method"].some((key) => params.has(key))) {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
    }
    setReceipt(takeWithdrawalReceipt());
  }, []);

  const amount = receipt?.amount ?? 0;
  const fee = (amount * rewardRules.withdrawalFeePercent) / 100;
  const receive = amount - fee;
  const reference = receipt?.reference || "Pending";
  const submittedLabel = formatRequestTime(submittedAt);

  const steps = [
    {
      state: "done" as const,
      title: "Request Submitted",
      text: "Your withdrawal request was received.",
      time: formatTimelineTime(submittedAt),
    },
    {
      state: "active" as const,
      title: "Admin Review",
      text: "We are reviewing your request. Please wait...",
    },
    {
      state: "todo" as const,
      title: "Payout",
      text: "You will be notified once the payout is processed.",
    },
  ];

  return (
    <div className="relative min-h-dvh overflow-hidden bg-[linear-gradient(180deg,#e9f7ef_0%,#f6fbf8_24%,#ffffff_46%,#f5f7fa_100%)]">
      {/* Decorative hills along the bottom edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 overflow-hidden"
      >
        <svg
          viewBox="0 0 400 100"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 h-full w-full"
        >
          <path
            d="M0 70 C80 40 150 80 230 62 C300 46 350 58 400 40 L400 100 L0 100 Z"
            fill="#16a34a"
            fillOpacity="0.07"
          />
          <path
            d="M0 88 C90 62 170 94 260 78 C330 66 370 82 400 70 L400 100 L0 100 Z"
            fill="#16a34a"
            fillOpacity="0.06"
          />
        </svg>
      </div>

      <main className="relative z-10 mx-auto w-full max-w-md px-4 pb-10 pt-4 sm:px-5">
        {/* Brand + close */}
        <div className="relative">
          <div className="pointer-events-none absolute -inset-x-4 top-6 h-[220px] sm:-inset-x-5">
            <HeaderBackdrop />
          </div>

          <div className="relative flex items-start justify-between gap-3">
            <div>
              <Logo className="h-9" />
              <p className="mt-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                Make Your Home Better
              </p>
            </div>
            <Link
              to="/wallet"
              aria-label="Close and go to wallet"
              className="press grid h-10 w-10 shrink-0 place-items-center rounded-full bg-foreground/[0.05] text-foreground/60 transition hover:bg-foreground/10 hover:text-foreground"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
            </Link>
          </div>

          {/* Wallet illustration with success badge */}
          <div className="relative flex h-[156px] items-end justify-center">
            <div className="relative mb-1">
              <span className="absolute left-1/2 top-1/2 h-[136px] w-[136px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-success/10" />
              <span className="absolute left-1/2 top-1/2 h-[104px] w-[104px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-success/[0.09]" />
              <img
                src={withdrawWallet}
                alt=""
                width={150}
                height={190}
                className="relative h-[124px] w-auto object-contain drop-shadow-[0_16px_20px_rgba(11,40,85,0.18)]"
              />
              <span className="absolute -bottom-1 -right-4 grid h-10 w-10 place-items-center rounded-full bg-success text-white shadow-[0_10px_20px_-8px_rgba(22,163,74,0.65)] ring-4 ring-white">
                <Check className="h-5 w-5" strokeWidth={3.4} />
              </span>
              <WalletSpark />
            </div>
          </div>
        </div>

        {/* Heading */}
        <div className="relative mt-2 text-center">
          <h1 className="mx-auto max-w-[262px] text-[28px] font-extrabold leading-[1.14] tracking-tight text-primary sm:max-w-[300px] sm:text-[31px]">
            Your withdrawal is on its way!
          </h1>
          <p className="mx-auto mt-2.5 max-w-[340px] text-sm leading-relaxed text-muted-foreground">
            We've received your request and our admin will review it shortly.
            You'll be notified once it's processed.
          </p>
        </div>

        {/* Withdrawal amount summary */}
        <section
          aria-label="Withdrawal summary"
          className="mt-5 rounded-[22px] border border-success/25 bg-tint-green px-4 py-4 shadow-[0_12px_26px_-18px_rgba(22,163,74,0.45)]"
        >
          <div className="flex items-center gap-3">
            <Wallet
              className="h-10 w-10 shrink-0 text-success"
              strokeWidth={1.6}
              fill="currentColor"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-success">
                Withdrawal Amount
              </p>
              <p className="mt-1 whitespace-nowrap text-[26px] font-extrabold leading-none tracking-tight text-primary tabular-nums">
                {amount ? etb(amount) : "—"}
              </p>
            </div>
            <span className="h-12 w-px shrink-0 bg-success/25" />
            <div className="shrink-0 text-left">
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2.5 py-1 text-[11px] font-bold text-success">
                <Clock3 className="h-3 w-3 shrink-0" strokeWidth={2.6} />
                Request Received
              </span>
              <p className="mt-1.5 whitespace-nowrap text-[10.5px] font-medium text-muted-foreground">
                {submittedLabel}
              </p>
            </div>
          </div>
        </section>

        {/* Transaction details */}
        <section
          aria-label="Transaction details"
          className="mt-3.5 rounded-[22px] bg-card p-4 shadow-card sm:p-5"
        >
          <div className="flex items-center gap-2.5 pb-2">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary text-white">
              <ReceiptText className="h-[18px] w-[18px]" strokeWidth={2.2} />
            </span>
            <h2 className="text-[17px] font-extrabold tracking-tight text-primary">
              Transaction Details
            </h2>
          </div>

          <div className="divide-y divide-border/70">
            <DetailRow
              icon={CalendarDays}
              label="Date & Time"
              value={formatRequestTime(submittedAt)}
            />
            <DetailRow
              icon={ArrowLeftRight}
              label="From Wallet"
              value={amount ? etb(amount) : "—"}
            />
            <DetailRow
              icon={ArrowDownToLine}
              label="Withdrawal Amount"
              value={amount ? etb(amount) : "—"}
            />
            <DetailRow
              icon={Percent}
              label={`Fee (${rewardRules.withdrawalFeePercent}%)`}
              value={amount ? etb(fee) : "—"}
            />
            <DetailRow
              icon={Landmark}
              label="To Account"
              value={receipt ? `CBE ${maskAccount(receipt.account)}` : "—"}
            />
            <DetailRow icon={Hash} label="Reference" value={reference} />
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 rounded-2xl bg-tint-green px-3.5 py-3">
            <span className="flex items-center gap-2.5 text-sm font-extrabold text-primary">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-success text-white">
                <Check className="h-3.5 w-3.5" strokeWidth={3.4} />
              </span>
              You Will Receive
            </span>
            <span className="whitespace-nowrap text-[17px] font-extrabold text-success tabular-nums">
              {amount ? etb(receive) : "—"}
            </span>
          </div>
        </section>

        {/* Progress timeline */}
        <section
          aria-label="What happens next"
          className="mt-3.5 rounded-[22px] bg-tint-navy/70 p-4 sm:p-5"
        >
          <ol>
            {steps.map((step, i) => (
              <li
                key={step.title}
                className="relative flex gap-3 pb-4 last:pb-0"
              >
                {i < steps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-[2px] rounded-full ${
                      step.state === "done"
                        ? "bg-success/45"
                        : "bg-gradient-to-b from-accent/60 to-border"
                    }`}
                  />
                )}
                {step.state === "done" ? (
                  <span className="relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-success text-white shadow-[0_4px_10px_-2px_rgba(22,163,74,0.55)]">
                    <Check className="h-4 w-4" strokeWidth={3.2} />
                  </span>
                ) : step.state === "active" ? (
                  <span className="relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-white ring-4 ring-accent/15">
                    <Clock3 className="h-4 w-4" strokeWidth={2.6} />
                  </span>
                ) : (
                  <span className="relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-border bg-white">
                    <span className="h-2 w-2 rounded-full bg-muted-foreground/35" />
                  </span>
                )}
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-extrabold text-primary">
                      {step.title}
                    </p>
                    {step.time && (
                      <span className="shrink-0 whitespace-nowrap text-[11px] font-medium text-muted-foreground">
                        {step.time}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {step.text}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Actions */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <Link
            to="/support"
            className="press flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-primary/35 bg-white/85 px-3 py-3.5 text-[13px] font-extrabold text-primary transition hover:bg-white sm:gap-2 sm:text-sm"
          >
            <Headphones
              className="h-[18px] w-[18px] shrink-0"
              strokeWidth={2.2}
            />
            Contact Support
          </Link>
          <Link
            to="/wallet"
            className="press flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-success px-3 py-3.5 text-[13px] font-extrabold text-white shadow-[0_12px_22px_-10px_rgba(22,163,74,0.6)] transition hover:bg-success/90 sm:gap-2 sm:text-sm"
          >
            Back to Wallet
            <ArrowRight
              className="h-[18px] w-[18px] shrink-0"
              strokeWidth={2.6}
            />
          </Link>
        </div>

        <p className="mt-4 flex items-start justify-center gap-1.5 px-2 text-center text-[11px] leading-relaxed text-muted-foreground">
          <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
          Your bank number is hidden here for security. Only CAS admin can see
          the full account to process the payout.
        </p>
      </main>
    </div>
  );
}
