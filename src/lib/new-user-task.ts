// Free task for brand-new accounts: 40 ETB per day for the first 3 days
// (120 ETB total). Pure helpers so the Tasks page state stays easy to test.
// The matching SQL lives in NEW_USER_FREE_TASK.sql.
import { todayKey } from "./daily-income";

export const NEW_USER_TASK_AMOUNT = 40;
export const NEW_USER_TASK_DAYS = 3;
/** wallet_ledger reference_id sentinel so these claims are exactly countable. */
export const NEW_USER_TASK_REFERENCE = "f0000000-0000-4000-8000-000000000007";

export type NewUserTaskClaim = { date: string | null };
export type NewUserTaskRules = { amount: number; days: number };

export type NewUserTaskState = {
  /** The card renders only while the account is inside its 3-day window. */
  visible: boolean;
  /** Next claim day, 1..3. */
  day: number;
  /** Claims still available (40 ETB each). */
  daysLeft: number;
  claimedToday: boolean;
  /** Free task claims are paused on Sunday (EAT), like the daily income. */
  blockedSunday: boolean;
  claimable: boolean;
};

const eatWeekdayFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Africa/Addis_Ababa",
  weekday: "short",
});

/** Sunday in Ethiopian (EAT) time, so the block matches the SQL RPC. */
export const isSundayEat = (now: Date = new Date()): boolean =>
  eatWeekdayFormatter.format(now) === "Sun";

const positiveRule = (value: number | undefined, fallback: number) =>
  Number.isFinite(value) && Number(value) > 0
    ? Math.floor(Number(value))
    : fallback;

const rulesFrom = (
  value: Partial<NewUserTaskRules> | Date | undefined,
): NewUserTaskRules => ({
  amount: positiveRule(
    value instanceof Date ? undefined : value?.amount,
    NEW_USER_TASK_AMOUNT,
  ),
  days: positiveRule(
    value instanceof Date ? undefined : value?.days,
    NEW_USER_TASK_DAYS,
  ),
});

export const newUserTaskState = (
  claims: NewUserTaskClaim[],
  createdAt: string | null | undefined,
  rulesOrNow: Partial<NewUserTaskRules> | Date = {},
  maybeNow: Date = new Date(),
): NewUserTaskState => {
  const rules = rulesFrom(rulesOrNow);
  const now = rulesOrNow instanceof Date ? rulesOrNow : maybeNow;
  const windowMs = rules.days * 24 * 60 * 60 * 1000;
  const createdMs = createdAt ? Date.parse(createdAt) : NaN;
  const inWindow =
    Number.isFinite(createdMs) && now.getTime() < createdMs + windowMs;

  const used = claims.length;
  const claimedToday = claims.some((c) => c.date === todayKey(now));
  const daysLeft = Math.max(0, rules.days - used);
  const blockedSunday = isSundayEat(now);

  return {
    visible: inWindow,
    day: Math.min(used + 1, rules.days),
    daysLeft,
    claimedToday,
    blockedSunday,
    claimable: inWindow && !claimedToday && daysLeft > 0 && !blockedSunday,
  };
};
