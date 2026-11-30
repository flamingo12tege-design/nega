import { Send, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import heroKitchen from "@/assets/hero_family_kitchen.webp";
import { referralRules, rewardRules } from "@/lib/mock-data";

const TELEGRAM_GROUP = "https://t.me/CAS_Official_Channel03";

/**
 * Daily announcement popup shown on app open (dashboard load).
 * Shares the portal/dialog pattern with WelcomeModal but is scheduled by
 * notice.ts so it returns once per day instead of only for new members.
 */
export function NoticeModal({ onDismiss }: { onDismiss: () => void }) {
  // Portals only exist in the browser, so wait until after hydration.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const commission = referralRules.dailyCommissionPercentByLevel.join(" / ");

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notice-title"
        className="relative max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-3xl bg-card p-5 shadow-lift"
      >
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close"
          className="press absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-muted text-muted-foreground"
        >
          <X className="h-4 w-4" />
        </button>

        <h2 id="notice-title" className="text-center text-2xl font-extrabold tracking-tight">
          Notice
        </h2>

        <img
          src={heroKitchen}
          alt="Family enjoying a modern CAS kitchen"
          className="mt-4 h-44 w-full rounded-2xl object-cover"
        />

        <div className="mt-4 space-y-3 text-center">
          <p className="text-lg font-extrabold">Welcome to CAS!</p>
          <p className="text-sm leading-6 text-muted-foreground">
            CAS brings quality home appliances to Ethiopian families — pick a package, earn daily
            income and invite friends to grow your team.
          </p>

          <div className="space-y-1.5 text-sm font-bold">
            <p>
              Daily Income: {rewardRules.dailyReturnPercent}% · Welcome Bonus: ETB{" "}
              {rewardRules.registrationBonus}
            </p>
            <p>Referral Commission: {referralRules.recruitmentBonusPercent}%</p>
            <p className="text-muted-foreground">Team Daily: {commission}</p>
          </div>

          <p className="text-xs font-semibold text-muted-foreground">
            Join us and explore new opportunities!
          </p>
        </div>

        <div className="mt-5 space-y-3">
          <a
            href={TELEGRAM_GROUP}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onDismiss}
            className="press flex w-full items-center justify-center gap-2 rounded-2xl bg-[#229ED9] py-4 font-extrabold text-white"
          >
            <Send className="h-4 w-4" />
            Join the Telegram Group
          </a>

          <button
            type="button"
            onClick={onDismiss}
            className="press w-full rounded-2xl bg-primary/10 py-4 font-extrabold text-primary"
          >
            OK
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
