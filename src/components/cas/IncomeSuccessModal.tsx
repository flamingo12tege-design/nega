import { ArrowRight, Check, Heart, Wallet } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Logo } from "@/components/cas/Logo";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string | undefined;
  amount: number;
  label?: string | undefined;
  note?: string | undefined;
};

/** Soft skyline silhouette behind the check mark, tinted with the CAS green. */
function Skyline() {
  return (
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[88px] w-full [mask-image:linear-gradient(to_bottom,black_72%,transparent)]"
    >
      <g fill="#16a34a" fillOpacity="0.08">
        {/* Rolling hills */}
        <path d="M0 100 C48 86 96 82 148 92 C196 101 238 84 296 78 C324 75 346 80 360 88 L360 100 Z" />
        {/* Left houses and apartments */}
        <rect x="18" y="66" width="26" height="34" rx="2" />
        <path d="M14 68 L31 54 L48 68 Z" />
        <rect x="50" y="54" width="32" height="46" rx="2" />
        <rect x="88" y="72" width="24" height="28" rx="2" />
        <path d="M84 74 L100 60 L116 74 Z" />
        <rect x="126" y="42" width="38" height="58" rx="2" />
        <rect x="170" y="62" width="28" height="38" rx="2" />
        {/* Centre tower */}
        <path d="M222 100 V46 h8 V34 h4 v12 h8 v54 Z" />
        <path d="M235 34 L240 8 L245 34 Z" />
        {/* Right apartments */}
        <rect x="256" y="58" width="34" height="42" rx="2" />
        <rect x="296" y="70" width="26" height="30" rx="2" />
        <rect x="328" y="62" width="24" height="38" rx="2" />
      </g>
      <g fill="#ffffff" fillOpacity="0.7">
        <rect x="57" y="61" width="5" height="6" rx="1" />
        <rect x="68" y="61" width="5" height="6" rx="1" />
        <rect x="57" y="73" width="5" height="6" rx="1" />
        <rect x="68" y="73" width="5" height="6" rx="1" />
        <rect x="134" y="50" width="6" height="7" rx="1" />
        <rect x="146" y="50" width="6" height="7" rx="1" />
        <rect x="134" y="63" width="6" height="7" rx="1" />
        <rect x="146" y="63" width="6" height="7" rx="1" />
        <rect x="264" y="66" width="5" height="6" rx="1" />
        <rect x="275" y="66" width="5" height="6" rx="1" />
        <rect x="264" y="78" width="5" height="6" rx="1" />
        <rect x="275" y="78" width="5" height="6" rx="1" />
      </g>
    </svg>
  );
}

/** Small three-stroke sparkle at the top-right of the success check. */
function CheckSpark() {
  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="absolute -right-7 -top-2 h-10 w-10"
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

/** Income confirmation card: brand header, success check over a soft skyline,
 *  mint amount pill and a bold green Ok button. */
export function IncomeSuccessModal({
  open,
  onOpenChange,
  title = "Income!",
  amount,
  label,
  note,
}: Props) {
  const amountLabel = `ETB ${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const amountSize =
    amountLabel.length > 15
      ? "text-[19px]"
      : amountLabel.length > 12
        ? "text-[22px]"
        : "text-[26px]";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-1.5rem)] w-[calc(100%-2rem)] max-w-[360px] gap-0 overflow-y-auto rounded-[28px] border-0 bg-card p-0 shadow-2xl [&>button]:right-3 [&>button]:top-3 [&>button]:z-20 [&>button]:grid [&>button]:h-9 [&>button]:w-9 [&>button]:place-items-center [&>button]:rounded-full [&>button]:bg-foreground/[0.06] [&>button]:p-0 [&>button]:text-foreground/60 [&>button]:opacity-100 [&>button]:transition [&>button_svg]:h-[18px] [&>button_svg]:w-[18px] [&>button:hover]:bg-foreground/10 [&>button:hover]:text-foreground"
      >
        <div className="relative overflow-hidden bg-[linear-gradient(180deg,#e9f9ef_0%,#f6fcf8_32%,#ffffff_58%)]">
          <div className="flex items-start px-5 pr-14 pt-5">
            <div>
              <Logo className="h-9 mix-blend-multiply" />
              <p className="mt-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                Make Your Home Better
              </p>
            </div>
          </div>

          <div className="relative -mt-3 flex h-[136px] items-end justify-center">
            <Skyline />
            <div className="relative z-10 mb-1 grid h-[88px] w-[88px] place-items-center rounded-full bg-success/15">
              <div className="grid h-[74px] w-[74px] place-items-center rounded-full bg-success text-white shadow-[0_12px_24px_-10px_rgba(22,163,74,0.65)] ring-4 ring-white/85">
                <Check className="h-[38px] w-[38px]" strokeWidth={3.4} />
              </div>
              <CheckSpark />
            </div>
          </div>

          <div className="relative px-6 pb-6 pt-3">
            <DialogTitle className="text-center text-[34px] font-extrabold leading-none tracking-tight text-foreground">
              {title}
            </DialogTitle>
            <p className="mx-auto mt-3 max-w-[280px] text-center text-[15px] font-medium leading-snug text-muted-foreground">
              Your earnings have been recorded successfully.
            </p>

            <div className="mt-5 flex items-center gap-3.5 rounded-2xl bg-tint-green px-4 py-4 sm:gap-4 sm:px-5">
              <span className="grid h-11 w-11 shrink-0 place-items-center text-success">
                <Wallet
                  className="h-10 w-10"
                  strokeWidth={1.6}
                  fill="currentColor"
                />
              </span>
              <span className="h-10 w-px shrink-0 bg-success/30" />
              <div className="min-w-0 flex-1 text-left">
                <p
                  className={`whitespace-nowrap font-extrabold leading-none tracking-tight text-foreground tabular-nums ${amountSize}`}
                >
                  {amountLabel}
                </p>
                {label && (
                  <p className="mt-1.5 truncate text-sm font-medium text-muted-foreground">
                    {label}
                  </p>
                )}
              </div>
            </div>

            {note && (
              <p className="mt-2 text-center text-xs text-muted-foreground">
                {note}
              </p>
            )}

            <p className="mt-4 flex items-center justify-center gap-2 text-sm font-medium text-foreground">
              <Heart className="h-4 w-4 text-success" strokeWidth={2.4} />
              Thank you for using CAS!
            </p>

            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="press mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-success py-3.5 text-[17px] font-bold text-white shadow-[0_12px_24px_-10px_rgba(22,163,74,0.55)] transition hover:bg-success/90"
            >
              Ok
              <ArrowRight className="h-[18px] w-[18px]" strokeWidth={2.6} />
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
