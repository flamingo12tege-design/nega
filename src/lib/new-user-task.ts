// Free task for brand-new accounts: 40 ETB per day for the first 3 days
// (120 ETB total). Pure helpers so the Tasks page state stays easy to test.
// The matching SQL lives in NEW_USER_FREE_TASK.sql.
import { todayKey } from "./daily-income";

export const NEW_USER_TASK_AMOUNT = 40;
export const NEW_USER_TASK_DAYS = 3;
/** wallet_ledger reference_id sentinel so these claims are exactly countable. */
export const NEW_USER_TASK_REFERENCE =
  "f0000000-0000-4000-8000-000000000007";

export type NewUserTaskClaim = { date: string | null };

export type NewUserTaskState = {
  /** The card renders only while the account is inside its 3-day window. */
  visible: boolean;
  /** Next claim day, 1..3. */
  day: number;
  /** Claims still available (40 ETB each). */
  daysLeft: number;
  claimedToday: boolean;
  claimable: boolean;
};

const WINDOW_MS = NEW_USER_TASK_DAYS * 24 * 60 * 60 * 1000;

export const newUserTaskState = (
  claims: NewUserTaskClaim[],
  createdAt: string | null | undefined,
  now: Date = new Date(),
): NewUserTaskState => {
  const createdMs = createdAt ? Date.parse(createdAt) : NaN;
  const inWindow =
    Number.isFinite(createdMs) && now.getTime() < createdMs + WINDOW_MS;

  const used = claims.length;
  const claimedToday = claims.some((c) => c.date === todayKey(now));
  const daysLeft = Math.max(0, NEW_USER_TASK_DAYS - used);

  return {
    visible: inWindow,
    day: Math.min(used + 1, NEW_USER_TASK_DAYS),
    daysLeft,
    claimedToday,
    claimable: inWindow && !claimedToday && daysLeft > 0,
  };
};
