import { todayKey } from "@/lib/daily-income";

/**
 * First EAT day the payout account holder name is mandatory.
 *
 * Mirrors `platform_settings.payout_name_required_from` and is the fallback
 * while that setting has not been created yet (WITHDRAWAL_ELIGIBILITY.sql has
 * not been re-run).
 */
export const PAYOUT_NAME_REQUIRED_FROM = "2026-12-08";

/**
 * Is the holder name mandatory on `today` (an EAT `YYYY-MM-DD` key)?
 *
 * The database stays the authority — request_withdrawal() refuses a request
 * without a name from the cutoff on — this only stops the form from blocking
 * a member before the requirement actually starts.
 */
export const payoutNameRequired = (
  setting?: string | null,
  today: string = todayKey(),
) => {
  const configured = String(setting ?? "").trim();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(configured)
    ? configured
    : PAYOUT_NAME_REQUIRED_FROM;
  return today >= from;
};

/** Human date for the cutoff, e.g. "8 Dec 2026", for hints in the UI. */
export const payoutNameRequiredFromLabel = (setting?: string | null) => {
  const configured = String(setting ?? "").trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(configured)
    ? configured
    : PAYOUT_NAME_REQUIRED_FROM;
  return new Date(`${iso}T00:00:00+03:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Addis_Ababa",
  });
};
