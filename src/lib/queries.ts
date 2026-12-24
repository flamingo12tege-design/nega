import { useQuery } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { NEW_USER_TASK_REFERENCE } from "./new-user-task";
import type { MonthlySalaryStatus } from "./monthly-salary";

export const queryKeys = {
  session: ["auth-session"] as const,
  profile: (userId: string) => ["profile", userId] as const,
  purchases: (userId: string) => ["purchases", userId] as const,
  dailyClaims: (userId: string) => ["daily-claims", userId] as const,
  newUserTaskClaims: (userId: string) =>
    ["new-user-task-claims", userId] as const,
  freeTaskCredits: (userId: string) => ["free-task-credits", userId] as const,
  monthlySalaryStatus: (userId: string) =>
    ["monthly-salary-status", userId] as const,
  withdrawalProofs: (userId: string) => ["withdrawal-proofs", userId] as const,
  teamCommission: ["team-commission"] as const,
  luckyWheelSpins: (userId: string) => ["lucky-wheel-spins", userId] as const,
  luckyWheelJackpot: (userId: string) =>
    ["lucky-wheel-jackpot", userId] as const,
  platformSettings: ["platform-settings"] as const,
  withdrawalSecurity: ["withdrawal-security"] as const,
};

export function useSessionUser() {
  const query = useQuery({
    queryKey: queryKeys.session,
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session?.user ?? null;
    },
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });

  const user = query.data ?? null;
  return {
    user: user as User | null,
    userId: user?.id ?? null,
    loading: query.isLoading,
  };
}

export type ProfileRow = {
  id: string;
  member_id: string | null;
  phone: string | null;
  role: string | null;
  wallet_balance: number | null;
  referral_code: string | null;
  payout_account: string | null;
  /** Name printed on the payout bank account. */
  payout_account_name: string | null;
  created_at: string | null;
};

const PROFILE_COLUMNS =
  "id,member_id,phone,role,wallet_balance,referral_code,payout_account,payout_account_name,created_at";
const PROFILE_COLUMNS_LEGACY =
  "id,member_id,phone,role,wallet_balance,referral_code,payout_account,created_at";

export function useProfile(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.profile(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async () => {
      const select = async (columns: string) =>
        supabase
          .from("profiles")
          .select(columns)
          .eq("id", userId!)
          .maybeSingle();

      const first = await select(PROFILE_COLUMNS);
      let data = first.data;

      // Until WITHDRAWAL_ELIGIBILITY.sql adds payout_account_name, keep the
      // profile loading instead of failing the whole app.
      if (first.error && /payout_account_name/i.test(first.error.message)) {
        const fallback = await select(PROFILE_COLUMNS_LEGACY);
        data = fallback.data;
      }

      return (data ?? null) as ProfileRow | null;
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export type PurchaseRow = {
  id: string;
  package_id: string;
  amount: number;
  payment_method: string | null;
  status: string;
  created_at: string;
};

export function usePurchases(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.purchases(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data } = await supabase
        .from("purchases")
        .select("id,package_id,amount,payment_method,status,created_at")
        .eq("user_id", userId!)
        .order("created_at", { ascending: false });
      return (data ?? []).map((row) => ({
        id: String(row.id),
        package_id: String(row.package_id),
        amount: Number(row.amount) || 0,
        payment_method: row.payment_method ? String(row.payment_method) : null,
        status: String(row.status ?? ""),
        created_at: String(row.created_at ?? ""),
      })) as PurchaseRow[];
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export type DailyClaimRow = {
  id: string;
  amount: number;
  created_at: string;
  claim_date: string | null;
  reference_id: string | null;
};

export function useDailyClaims(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.dailyClaims(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data } = await supabase
        .from("wallet_ledger")
        .select("id,amount,created_at,claim_date,reference_id")
        .eq("user_id", userId!)
        .eq("type", "daily_income")
        .order("created_at", { ascending: false })
        .limit(200);
      return (data ?? []).map((row) => ({
        id: String(row.id),
        amount: Number(row.amount) || 0,
        created_at: String(row.created_at ?? ""),
        claim_date: row.claim_date ? String(row.claim_date) : null,
        reference_id: row.reference_id ? String(row.reference_id) : null,
      })) as DailyClaimRow[];
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Rows from the free new user task (see NEW_USER_FREE_TASK.sql). */
export function useNewUserTaskClaims(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.newUserTaskClaims(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data } = await supabase
        .from("wallet_ledger")
        .select("id,claim_date,amount")
        .eq("user_id", userId!)
        .eq("type", "task_reward")
        .eq("reference_id", NEW_USER_TASK_REFERENCE)
        .order("created_at", { ascending: false })
        .limit(10);
      return (data ?? []).map((row) => ({
        id: String(row.id),
        claim_date: row.claim_date ? String(row.claim_date) : null,
        amount: Number(row.amount) || 0,
      })) as { id: string; claim_date: string | null; amount: number }[];
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/**
 * Completed free credits already in the wallet: the old welcome bonus and the
 * free-task claims. Used to keep their sum below the ETB 200 withdrawal minimum
 * until the member buys a package.
 */
export function useFreeTaskCreditTotals(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.freeTaskCredits(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data } = await supabase
        .from("wallet_ledger")
        .select("type,reference_id,amount,status")
        .eq("user_id", userId!)
        .in("type", ["registration_bonus", "task_reward"])
        .eq("status", "completed")
        .limit(50);
      let welcomeBonus = 0;
      let taskClaimed = 0;
      for (const row of data ?? []) {
        const amount = Number(row.amount) || 0;
        if (amount <= 0) continue;
        if (row.type === "registration_bonus") welcomeBonus += amount;
        else if (
          row.type === "task_reward" &&
          row.reference_id === NEW_USER_TASK_REFERENCE
        ) {
          taskClaimed += amount;
        }
      }
      return { welcomeBonus, taskClaimed };
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export type PlatformSettings = Record<string, string>;

/** Cached platform settings. Rules change rarely, so avoid a query per page mount. */
export function usePlatformSettings(keys?: string[]) {
  return useQuery({
    queryKey: keys?.length
      ? ([...queryKeys.platformSettings, keys.join(",")] as const)
      : queryKeys.platformSettings,
    queryFn: async () => {
      let query = supabase.from("platform_settings").select("key,value");
      if (keys?.length) query = query.in("key", keys);
      const { data, error } = await query;
      if (error) throw error;
      return Object.fromEntries(
        (data ?? []).map((row) => [
          String(row.key),
          String(row.value ?? "").trim(),
        ]),
      ) as PlatformSettings;
    },
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export type WithdrawalSecurityStatus = {
  hasPassword: boolean;
  hasKeywords: boolean;
  unavailable: boolean;
};

const missingRpc = (message: string) =>
  /could not find the function|does not exist|not found/i.test(message);

/** Shared security-status cache for Profile settings and the withdraw form. */
export function useWithdrawalSecurityStatus() {
  return useQuery({
    queryKey: queryKeys.withdrawalSecurity,
    queryFn: async (): Promise<WithdrawalSecurityStatus> => {
      const { data, error } = await supabase.rpc("withdrawal_security_status");
      if (!error) {
        const row = Array.isArray(data) ? data[0] : data;
        return {
          hasPassword: row?.has_password === true,
          hasKeywords: row?.has_keywords === true,
          unavailable: false,
        };
      }

      // Fallback for databases that only have the original password RPC.
      const { data: legacy, error: legacyError } = await supabase.rpc(
        "has_withdrawal_password",
      );
      if (legacyError) throw legacyError;
      return {
        hasPassword: legacy === true,
        hasKeywords: false,
        unavailable: missingRpc(error.message),
      };
    },
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export type LuckyWheelSpinsStatus = {
  available: number;
  error: string | null;
  unavailable: boolean;
};

/** Earned spins for the signed-in member. Errors resolve to zero so no free spin is offered. */
export function useLuckyWheelSpins(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.luckyWheelSpins(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async (): Promise<LuckyWheelSpinsStatus> => {
      const { data, error } = await supabase.rpc("lucky_wheel_spins_available");
      if (error) {
        return {
          available: 0,
          error: error.message,
          unavailable: missingRpc(error.message),
        };
      }
      return {
        available: Math.max(0, Number(data) || 0),
        error: null,
        unavailable: false,
      };
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** ETB 2,000 is reserved for locked-package / upper-tier VIP members. */
export function useLuckyWheelJackpot(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.luckyWheelJackpot(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "lucky_wheel_jackpot_unlocked",
      );
      if (error) return false;
      return data === true;
    },
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/**
 * CAS Monthly Salary Structure (see MONTHLY_SALARY.sql). Calling this query
 * invokes credit_my_monthly_salary(), so opening the app both checks the
 * member's active team and auto-credits this month's salary when qualified.
 */
export function useMonthlySalaryStatus(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.monthlySalaryStatus(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async (): Promise<MonthlySalaryStatus | null> => {
      const { data, error } = await supabase.rpc("credit_my_monthly_salary");
      if (error) return null;
      return (data as MonthlySalaryStatus | null) ?? null;
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export type WithdrawalProof = {
  id: string;
  withdrawal_id: string;
  image_path: string;
  status: "pending" | "approved" | "rejected";
  spin_granted: boolean;
  submitted_at: string;
};

/**
 * The signed-in member's withdrawal proof screenshots and their admin review
 * state (see WITHDRAWAL_PROOF.sql). Missing table resolves to no proofs.
 */
export function useWithdrawalProofs(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.withdrawalProofs(userId ?? "anon"),
    enabled: Boolean(userId),
    queryFn: async (): Promise<WithdrawalProof[]> => {
      const { data, error } = await supabase
        .from("withdrawal_proofs")
        .select("id,withdrawal_id,image_path,status,spin_granted,submitted_at")
        .eq("user_id", userId!)
        .order("submitted_at", { ascending: false })
        .limit(50);
      if (error) return [];
      return (data ?? []).map((row) => ({
        id: String(row.id),
        withdrawal_id: String(row.withdrawal_id),
        image_path: String(row.image_path),
        status:
          row.status === "approved"
            ? "approved"
            : row.status === "rejected"
              ? "rejected"
              : "pending",
        spin_granted: row.spin_granted === true,
        submitted_at: String(row.submitted_at ?? ""),
      })) as WithdrawalProof[];
    },
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
