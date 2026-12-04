// Red-dot state for the Tasks tab: true while a new account still has an
// unclaimed free daily task (see NEW_USER_FREE_TASK.sql).
import {
  NEW_USER_TASK_AMOUNT,
  NEW_USER_TASK_DAYS,
  newUserTaskState,
} from "./new-user-task";
import {
  useNewUserTaskClaims,
  usePlatformSettings,
  useProfile,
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
  const settings = usePlatformSettings([
    "new_user_task_amount",
    "new_user_task_days",
  ]);

  const taskAmount = settingNumber(
    settings.data?.["new_user_task_amount"],
    NEW_USER_TASK_AMOUNT,
  );
  const taskDays = settingNumber(
    settings.data?.["new_user_task_days"],
    NEW_USER_TASK_DAYS,
  );

  return newUserTaskState(
    (claims.data ?? []).map((row) => ({ date: row.claim_date })),
    profile.data?.created_at ?? null,
    { amount: taskAmount, days: taskDays },
  ).claimable;
}
