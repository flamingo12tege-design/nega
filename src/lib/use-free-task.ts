// Red-dot state for the Tasks tab: true while a new account still has an
// unclaimed free daily task (see NEW_USER_FREE_TASK.sql).
import {
  freeTaskNextAmount,
  NEW_USER_TASK_AMOUNT,
  NEW_USER_TASK_DAYS,
  newUserTaskState,
} from "./new-user-task";
import {
  useFreeTaskCreditTotals,
  useNewUserTaskClaims,
  usePlatformSettings,
  useProfile,
  usePurchases,
  useSessionUser,
} from "./queries";

const settingNumber = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

export function useFreeTaskClaimable() {
  const { userId } = useSessionUser();
  const profile = useProfile(userId);
  const claims = useNewUserTaskClaims(userId);
  const credits = useFreeTaskCreditTotals(userId);
  const purchases = usePurchases(userId);
  const settings = usePlatformSettings([
    "new_user_task_amount",
    "new_user_task_days",
    "minimum_withdrawal_amount",
  ]);

  const taskAmount = settingNumber(
    settings.data?.["new_user_task_amount"],
    NEW_USER_TASK_AMOUNT,
  );
  const taskDays = settingNumber(
    settings.data?.["new_user_task_days"],
    NEW_USER_TASK_DAYS,
  );
  const minimumWithdrawal = settingNumber(
    settings.data?.["minimum_withdrawal_amount"],
    200,
  );
  const state = newUserTaskState(
    (claims.data ?? []).map((row) => ({ date: row.claim_date })),
    profile.data?.created_at ?? null,
    { amount: taskAmount, days: taskDays },
  );
  if (!state.claimable) return false;

  const hasInvestment = (purchases.data ?? []).some((p) =>
    /approved|completed/i.test(String(p.status ?? "")),
  );
  const nextAmount = freeTaskNextAmount({
    taskAmount,
    welcomeBonus: credits.data?.welcomeBonus ?? 0,
    claimedTotal: credits.data?.taskClaimed ?? 0,
    hasInvestment,
    minimumWithdrawal,
  });
  return nextAmount > 0;
}
