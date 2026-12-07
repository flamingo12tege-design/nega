import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  Check,
  Clock3,
  Gift,
  Loader2,
  PackageOpen,
  Users,
  type LucideIcon,
} from "lucide-react";
import freeTaskProduct from "@/assets/free-task-product.jpg";
import { rewardRules } from "@/lib/mock-data";
import {
  claimStatus,
  claimedDays,
  isSundayEat,
  todayKey,
  totalClaimed,
  type DailyClaim,
} from "@/lib/daily-income";
import { etb, fmtDate } from "@/lib/format";
import { normalizeEthiopianPhone } from "@/lib/phone";
import {
  NEW_USER_TASK_AMOUNT,
  NEW_USER_TASK_DAYS,
  newUserTaskState,
} from "@/lib/new-user-task";
import { actions, useStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { PageHeader, Section } from "@/components/cas/AppShell";
import { IncomeSuccessModal } from "@/components/cas/IncomeSuccessModal";
import type { TaskStatus } from "@/lib/mock-data";
import { walletQueryKey } from "@/lib/use-supabase-wallet";
import {
  queryKeys,
  useDailyClaims,
  useNewUserTaskClaims,
  usePurchases,
  usePlatformSettings,
  useProfile,
  useSessionUser,
} from "@/lib/queries";

type SuccessCard = {
  title: string;
  amount: number;
  label: string;
  note?: string | undefined;
};

/** Small allow-list so we don't pull every lucide icon into the bundle. */
const taskIcons: Record<string, LucideIcon> = { Gift };

export const Route = createFileRoute("/tasks")({
  head: () => ({
    meta: [
      { title: "Tasks — CAS" },
      {
        name: "description",
        content:
          "Claim daily income from your active packages and earn eligible rewards.",
      },
      { property: "og:title", content: "Tasks — CAS" },
      {
        property: "og:description",
        content:
          "Claim daily income from your active packages and earn eligible rewards.",
      },
    ],
  }),
  component: Page,
});

const pill: Record<TaskStatus, string> = {
  Available: "bg-secondary text-primary",
  "In Progress": "bg-accent/15 text-primary",
  "Under Review": "bg-warning/20 text-primary",
  Completed: "bg-success/15 text-success",
};

function Page() {
  const queryClient = useQueryClient();
  const [success, setSuccess] = useState<SuccessCard | null>(null);
  const { userId } = useSessionUser();
  const storedPurchases = useStore((s) => s.purchases);
  const purchasesQuery = usePurchases(userId);
  const claimsQuery = useDailyClaims(userId);
  const storedClaims = useStore((s) => s.claims);
  const liveClaims = useMemo<DailyClaim[] | null>(() => {
    if (!claimsQuery.isSuccess) return null;
    return (claimsQuery.data ?? []).map((row) => ({
      id: row.id,
      purchaseId: String(row.reference_id ?? ""),
      // claim_date is stored in EAT by CLAIM_DAILY_INCOME.sql.
      date: row.claim_date ?? todayKey(new Date(row.created_at ?? Date.now())),
      amount: Number(row.amount) || 0,
    }));
  }, [claimsQuery.data, claimsQuery.isSuccess]);
  const claims = liveClaims ?? storedClaims;
  const [claiming, setClaiming] = useState<string | null>(null);
  const tasks = useStore((s) => s.tasks);
  const allPackages = useStore((s) => s.packages);
  const claimedToday = claims.filter((c) => c.date === todayKey()).length;

  // Team commission is computed by the database from the team's real claims.
  const [teamDue, setTeamDue] = useState(0);
  const [teamClaimedToday, setTeamClaimedToday] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void Promise.all([
      supabase.rpc("team_commission_due"),
      supabase
        .from("wallet_ledger")
        .select("id")
        .eq("user_id", userId)
        .eq("type", "team_commission")
        .eq("claim_date", todayKey())
        .limit(1),
    ]).then(([due, claimed]) => {
      if (cancelled) return;
      if (!due.error) setTeamDue(Number(due.data) || 0);
      if (!claimed.error) {
        setTeamClaimedToday((claimed.data ?? []).length > 0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const commissionSettings = usePlatformSettings([
    "team_commission_level1_percent",
    "team_commission_level2_percent",
    "team_commission_level3_percent",
  ]);
  const commissionRate = (key: string, fallback: number) => {
    const value = Number(commissionSettings.data?.[key]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const commissionRates = [
    commissionRate("team_commission_level1_percent", 8),
    commissionRate("team_commission_level2_percent", 3),
    commissionRate("team_commission_level3_percent", 1),
  ];

  // Free new user task: amount and window come from platform_settings.
  const profileQuery = useProfile(userId);
  const newTaskClaims = useNewUserTaskClaims(userId);
  const taskSettings = usePlatformSettings([
    "new_user_task_amount",
    "new_user_task_days",
  ]);
  const taskSettingNumber = (key: string, fallback: number) => {
    const value = Number(taskSettings.data?.[key]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
  };
  const taskAmount = taskSettingNumber(
    "new_user_task_amount",
    NEW_USER_TASK_AMOUNT,
  );
  const taskDays = taskSettingNumber("new_user_task_days", NEW_USER_TASK_DAYS);
  const freeTask = newUserTaskState(
    (newTaskClaims.data ?? []).map((row) => ({ date: row.claim_date })),
    profileQuery.data?.created_at ?? null,
    { amount: taskAmount, days: taskDays },
  );
  const [claimingTask, setClaimingTask] = useState(false);
  const taskClaimedDays = Math.max(0, taskDays - freeTask.daysLeft);
  const taskProgress = Math.min(
    100,
    Math.round((taskClaimedDays / taskDays) * 100),
  );
  // The RPC rejects claims without a valid Ethiopian phone. Surface that here
  // instead of leaving a button that looks ready but always fails.
  const freeTaskPhoneMissing =
    freeTask.visible &&
    profileQuery.isSuccess &&
    !normalizeEthiopianPhone(profileQuery.data?.phone ?? "");
  const freeTaskLabel = claimingTask
    ? "Claiming…"
    : freeTask.claimedToday
      ? "Claimed today"
      : freeTaskPhoneMissing
        ? "Phone required"
        : freeTask.blockedSunday
          ? "No claim on Sunday"
          : freeTask.claimable
            ? "Claim today"
            : "Completed";
  const FreeTaskButtonIcon = claimingTask
    ? Loader2
    : freeTaskPhoneMissing
      ? Check
      : freeTask.claimable && !freeTask.claimedToday
        ? ArrowRight
        : Check;

  const purchases = useMemo(
    () =>
      purchasesQuery.data && purchasesQuery.data.length > 0
        ? purchasesQuery.data.map((p) => ({
            id: p.id,
            applianceId: p.package_id,
            method: "Wallet balance",
            status: /approved|completed/i.test(String(p.status ?? ""))
              ? "Approved"
              : "Pending",
            date: p.created_at,
          }))
        : storedPurchases,
    [purchasesQuery.data, storedPurchases],
  );

  const packages = useMemo(() => {
    const byId = new Map(allPackages.map((a) => [a.id, a]));
    return purchases.flatMap((purchase) => {
      const appliance = byId.get(purchase.applianceId);
      return appliance ? [{ purchase, appliance }] : [];
    });
  }, [purchases, allPackages]);

  const claimsByPurchase = useMemo(() => {
    const map = new Map<string, DailyClaim[]>();
    for (const claim of claims) {
      const list = map.get(claim.purchaseId) ?? [];
      list.push(claim);
      map.set(claim.purchaseId, list);
    }
    return map;
  }, [claims]);

  const active = packages.filter(
    ({ purchase }) => purchase.status === "Approved",
  );
  const pending = packages.filter(
    ({ purchase }) => purchase.status === "Pending",
  );
  const claimable = active.reduce(
    (sum, { purchase, appliance }) =>
      claimStatus(
        claimsByPurchase.get(purchase.id) ?? [],
        purchase.id,
        rewardRules.packageDurationDays,
      ) === "claimable"
        ? sum + Math.round(appliance.dailyPayout)
        : sum,
    Math.round(teamDue),
  );
  const claimed = totalClaimed(claims);
  // Sunday closes task/income claims for everyone, including active packages.
  const sundayClosed = isSundayEat();
  const claimableToday = sundayClosed ? 0 : claimable;

  const claim = async (id: string, applianceId?: string) => {
    if (claiming) return;
    if (sundayClosed) {
      toast("No claim on Sunday", {
        description:
          "Daily income is paused on Sundays for everyone, including active packages. Come back Monday.",
      });
      return;
    }
    setClaiming(id);

    // Persist the claim first so it shows in wallet history and profile totals.
    const { data, error } = await supabase.rpc("claim_daily_income", {
      p_purchase_id: id,
    });
    setClaiming(null);

    if (error) {
      const message = error.message ?? "";
      if (/already claimed/i.test(message)) {
        toast("Already claimed today", {
          description: "Your next daily income unlocks tomorrow.",
        });
        if (userId)
          void queryClient.invalidateQueries({
            queryKey: queryKeys.dailyClaims(userId),
          });
      } else if (/package completed/i.test(message)) {
        toast("Package completed", {
          description: "This package has reached its daily income limit.",
        });
      } else if (/sunday/i.test(message)) {
        toast("No claim on Sunday", {
          description:
            "Daily income is paused on Sundays for everyone. Come back Monday.",
        });
      } else if (/not active/i.test(message)) {
        toast.error("This package is not active yet");
      } else if (/not found/i.test(message)) {
        toast.error("Purchase not found", {
          description: "Refresh the page and try again.",
        });
      } else {
        toast.error("Could not claim daily income", {
          description: message || "Please try again.",
        });
      }
      return;
    }

    const amount = Number(data) || 0;
    const appliance = allPackages.find((a) => a.id === applianceId);
    if (userId) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dailyClaims(userId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.profile(userId),
      });
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.teamCommission });
    setSuccess({
      title: "Income!",
      amount: Math.round(amount),
      label: appliance?.name ?? "Daily income",
    });
    void queryClient.invalidateQueries({ queryKey: walletQueryKey });
  };

  const claimTeam = async () => {
    if (sundayClosed) {
      toast("No claim on Sunday", {
        description: "Team commission is paused on Sundays. Come back Monday.",
      });
      return;
    }
    const { data, error } = await supabase.rpc("claim_team_commission");
    if (error) {
      const message = error.message ?? "";
      if (/already claimed/i.test(message)) {
        toast("Already claimed today", {
          description: "Your next team commission unlocks tomorrow.",
        });
      } else if (/sunday/i.test(message)) {
        toast("No claim on Sunday", {
          description:
            "Team commission is paused on Sundays. Come back Monday.",
        });
      } else if (/no team commission due/i.test(message)) {
        toast("No team commission due", {
          description: "Eligible active members are needed to earn.",
        });
      } else if (
        /could not find the function|does not exist|unknown function/i.test(
          message,
        )
      ) {
        toast.error("Team commission needs an update", {
          description: "Please run TEAM_COMMISSION.sql in Supabase.",
        });
      } else {
        toast.error("Could not claim team commission", {
          description: message,
        });
      }
      return;
    }

    const amount = Number(data) || 0;
    setTeamDue(0);
    setTeamClaimedToday(true);
    setSuccess({
      title: "Income!",
      amount: Math.round(amount),
      label: "Team commission",
    });
    void queryClient.invalidateQueries({ queryKey: walletQueryKey });
    void queryClient.invalidateQueries({ queryKey: queryKeys.teamCommission });
    if (userId)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.profile(userId),
      });
  };

  const claimFreeTask = async () => {
    if (claimingTask) return;
    setClaimingTask(true);
    const { data, error } = await supabase.rpc("claim_new_user_task");
    setClaimingTask(false);

    if (error) {
      const message = error.message ?? "";
      if (/already claimed today/i.test(message)) {
        toast("Already claimed today", {
          description: "Your next free claim unlocks tomorrow.",
        });
        if (userId)
          void queryClient.invalidateQueries({
            queryKey: queryKeys.newUserTaskClaims(userId),
          });
      } else if (/expired/i.test(message)) {
        toast.error("Free task expired", {
          description: `The free task only covers an account's first ${taskDays} days.`,
        });
      } else if (/all days claimed/i.test(message)) {
        toast(`All ${taskDays} days claimed`, {
          description: `You've received the full ${etb(taskAmount * taskDays)}.`,
        });
      } else if (/sunday/i.test(message)) {
        toast("No claim on Sunday", {
          description:
            "Free task claims are paused on Sundays. Come back Monday.",
        });
      } else if (/phone number/i.test(message)) {
        toast.error("Phone number required", {
          description: "Add a valid phone number to claim the free task.",
        });
      } else if (
        /could not find the function|does not exist|unknown function/i.test(
          message,
        )
      ) {
        toast.error("Free task is not available right now", {
          description: "Please try again later or contact support.",
        });
      } else {
        toast.error("Could not claim free task", {
          description: message || "Please try again.",
        });
      }
      return;
    }

    const amount = Number(data) || 0;
    if (userId) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.newUserTaskClaims(userId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.profile(userId),
      });
    }
    void queryClient.invalidateQueries({ queryKey: walletQueryKey });
    setSuccess({
      title: "Income!",
      amount: Math.round(amount),
      label: "Free Water Bottle",
    });
  };

  const act = (
    id: string,
    status: TaskStatus,
    reward?: number,
    taskTitle?: string,
  ) => {
    if (status === "Available") {
      actions.setTask(id, "In Progress");
      toast("Task started");
    } else if (status === "In Progress") {
      actions.setTask(id, "Under Review");
      setSuccess({
        title: "Income!",
        amount: Math.round(reward ?? 0),
        label: taskTitle ?? "Bonus task",
        note: "Reward is credited after verification.",
      });
    }
  };

  return (
    <div>
      <PageHeader
        title="Task Center"
        subtitle="Claim daily income from your active packages"
      />

      <div className="-mt-4 px-5">
        <div className="rounded-3xl bg-card p-5 shadow-card">
          <p className="text-xs text-muted-foreground">Ready to claim today</p>
          <p className="mt-1 text-3xl font-extrabold text-primary">
            {etb(claimableToday)}
          </p>
          {sundayClosed && (
            <p className="mt-2 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
              Claims are paused on Sundays for everyone — including active
              packages. Come back on Monday.
            </p>
          )}
          <div className="mt-4 grid grid-cols-3 gap-3 border-t pt-4">
            <div>
              <p className="text-xs text-muted-foreground">Active packages</p>
              <p className="font-bold">{active.length}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Total claimed</p>
              <p className="font-bold">{etb(Math.round(claimed))}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Claimed today</p>
              <p className="font-bold">
                {claimedToday} {claimedToday === 1 ? "package" : "packages"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {freeTask.visible && (
        <Section
          title="Free Daily Task"
          action={
            <span className="rounded-full bg-secondary px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              One claim / day
            </span>
          }
        >
          <div className="rounded-3xl bg-card p-4 shadow-card ring-1 ring-border/50">
            <div className="flex items-start gap-3">
              <span className="grid h-24 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white ring-1 ring-border/50">
                <img
                  src={freeTaskProduct}
                  alt="Free task product"
                  className="h-full w-full object-contain"
                  loading="lazy"
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[15px] font-extrabold leading-tight text-primary">
                    Free Water Bottle
                  </p>
                  <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-primary">
                    Free
                  </span>
                </div>
                <p className="mt-1 text-xs font-semibold text-muted-foreground">
                  Day {freeTask.day} of {taskDays}
                </p>
                <p className="mt-0.5 break-words text-xs text-muted-foreground">
                  {etb(taskAmount)} per day
                </p>
                <p className="mt-1 text-sm font-extrabold text-accent">
                  {etb(taskAmount * taskDays)} total
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2" aria-hidden="true">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
                  style={{ width: `${taskProgress}%` }}
                />
              </div>
              <span className="text-[11px] font-bold tabular-nums text-muted-foreground">
                {taskClaimedDays}/{taskDays}
              </span>
            </div>

            {freeTask.claimedToday ? (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock3 className="h-3.5 w-3.5" />
                Next claim unlocks tomorrow.
              </p>
            ) : freeTask.daysLeft === 0 ? (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Check className="h-3.5 w-3.5" />
                All {taskDays} days claimed.
              </p>
            ) : freeTask.blockedSunday ? (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock3 className="h-3.5 w-3.5" />
                Claims are paused on Sundays. Come back on Monday.
              </p>
            ) : null}

            {freeTaskPhoneMissing && (
              <p className="mt-3 rounded-xl bg-tint-rose px-3 py-2 text-xs leading-5 text-destructive">
                Your account needs a valid Ethiopian phone number to claim this
                task.{" "}
                <Link to="/support" className="font-bold underline">
                  Contact support
                </Link>
                .
              </p>
            )}

            <button
              type="button"
              disabled={
                !freeTask.claimable || claimingTask || freeTaskPhoneMissing
              }
              aria-label={
                freeTask.claimable && !freeTaskPhoneMissing
                  ? `Claim ${etb(taskAmount)} daily reward`
                  : freeTaskLabel
              }
              onClick={() => void claimFreeTask()}
              className="press mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-bold text-accent-foreground transition-[background-color,opacity] duration-200 hover:brightness-[1.03] disabled:bg-secondary disabled:text-muted-foreground"
            >
              <FreeTaskButtonIcon
                className={`h-4 w-4 ${claimingTask ? "animate-spin" : ""}`}
              />
              <span aria-live="polite">{freeTaskLabel}</span>
            </button>
          </div>
        </Section>
      )}

      <Section
        title="Daily Income"
        action={
          <Link to="/wallet" className="text-sm font-bold text-accent">
            Wallet
          </Link>
        }
      >
        {active.length === 0 ? (
          <div className="rounded-2xl bg-card p-6 text-center shadow-card">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-secondary text-primary">
              <PackageOpen className="h-6 w-6" />
            </span>
            <p className="mt-3 font-bold">No active packages yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Daily income unlocks as soon as your package purchase is approved.
            </p>
            <Link
              to="/appliances"
              className="press mt-4 inline-block rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
            >
              Browse packages
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {active.map(({ purchase, appliance }) => {
              const ownClaims = claimsByPurchase.get(purchase.id) ?? [];
              const status = claimStatus(
                ownClaims,
                purchase.id,
                rewardRules.packageDurationDays,
              );
              const days = claimedDays(ownClaims, purchase.id);
              const earned = days * Math.round(appliance.dailyPayout);
              const pct = Math.min(
                100,
                (days / rewardRules.packageDurationDays) * 100,
              );
              return (
                <div
                  key={purchase.id}
                  className="rounded-2xl bg-card p-4 shadow-card"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={appliance.image}
                      alt=""
                      className="h-14 w-14 shrink-0 rounded-xl object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{appliance.name}</p>
                      <p className="text-xs text-muted-foreground">
                        VIP {appliance.tier} · activated{" "}
                        {fmtDate(purchase.date)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-primary">
                      Active
                    </span>
                  </div>

                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Daily income
                      </p>
                      <p className="text-lg font-extrabold text-primary">
                        +{etb(Math.round(appliance.dailyPayout))}
                      </p>
                    </div>
                    <button
                      disabled={
                        sundayClosed ||
                        status !== "claimable" ||
                        claiming !== null
                      }
                      onClick={() =>
                        void claim(purchase.id, purchase.applianceId)
                      }
                      className="press rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground disabled:bg-muted disabled:text-muted-foreground"
                    >
                      {claiming === purchase.id
                        ? "Claiming..."
                        : sundayClosed && status === "claimable"
                          ? "No claim on Sunday"
                          : status === "claimable"
                            ? "Claim today"
                            : status === "claimed"
                              ? "Claimed today"
                              : "Completed"}
                    </button>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        Day{" "}
                        {Math.min(
                          days + (status === "claimable" ? 1 : 0),
                          rewardRules.packageDurationDays,
                        )}{" "}
                        of {rewardRules.packageDurationDays}
                      </span>
                      <span>
                        {days} {days === 1 ? "claim" : "claims"} · {etb(earned)}{" "}
                        earned
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-accent transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {status === "claimed" && (
                    <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
                      <Clock3 className="h-3.5 w-3.5" />
                      Next claim unlocks tomorrow.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {pending.length > 0 && (
          <p className="mt-3 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
            {pending.length} package request{pending.length === 1 ? "" : "s"}{" "}
            awaiting approval. Daily income starts after approval.
          </p>
        )}
      </Section>

      <Section title="Daily Team Commission">
        <div className="rounded-2xl bg-card p-4 shadow-card">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary text-accent">
              <Users className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">Team commission</p>
              <p className="text-xs text-muted-foreground">
                {commissionRates.map((p) => `${p}%`).join(" · ")} from A / B / C
                levels · on real claims
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-primary">
                {etb(teamDue)} ready to claim
              </p>
            </div>
            <button
              disabled={sundayClosed || teamClaimedToday || teamDue <= 0}
              onClick={() => void claimTeam()}
              className="press shrink-0 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground disabled:bg-muted disabled:text-muted-foreground"
            >
              {sundayClosed
                ? "No claim on Sunday"
                : teamClaimedToday
                  ? "Claimed today"
                  : teamDue <= 0
                    ? "Nothing due"
                    : "Claim today"}
            </button>
          </div>
          <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
            <Clock3 className="h-3.5 w-3.5" />
            Earned from the daily income your team actually claims, for up to{" "}
            {rewardRules.packageDurationDays} claim days per package. Days you
            skip stay owed and are paid with your next claim.
          </p>
        </div>
      </Section>

      {tasks.length > 0 && (
        <Section title="Bonus Tasks">
          <div className="grid gap-3 sm:grid-cols-2">
            {tasks.map((t) => {
              const Icon = taskIcons[t.icon] ?? Gift;
              const btn =
                t.status === "Available"
                  ? "Start Task"
                  : t.status === "In Progress"
                    ? "Complete Task"
                    : t.status;
              const disabled =
                t.status === "Under Review" || t.status === "Completed";
              return (
                <div key={t.id} className="rounded-2xl bg-card p-4 shadow-card">
                  <div className="flex items-start gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary text-accent">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{t.title}</p>
                      <p className="text-sm text-muted-foreground">{t.desc}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${pill[t.status]}`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <span className="text-sm font-extrabold text-primary">
                      +{etb(t.reward)}
                    </span>
                    <button
                      disabled={disabled}
                      onClick={() => act(t.id, t.status, t.reward, t.title)}
                      className="press rounded-xl bg-accent px-4 py-2 text-sm font-bold text-accent-foreground disabled:bg-muted disabled:text-muted-foreground"
                    >
                      {btn}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <IncomeSuccessModal
        open={success !== null}
        onOpenChange={(open) => {
          if (!open) setSuccess(null);
        }}
        title={success?.title ?? "Income!"}
        amount={success?.amount ?? 0}
        label={success?.label}
        note={success?.note}
      />
    </div>
  );
}
