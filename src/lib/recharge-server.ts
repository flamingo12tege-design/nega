import { createServerFn } from "@tanstack/react-start";
import { depositAccount as defaultDepositAccount } from "@/lib/mock-data";

export type SubmitRechargeInput = {
  /** Supabase access token; validated server-side before any write. */
  accessToken: string;
  amount: number;
  transactionRef: string;
  proofPath?: string | null;
  method?: string;
};

export type SubmitRechargeResult = {
  ok: boolean;
  outcome: "manual_review" | "rejected" | "error";
  ledgerId?: string | null;
  amount?: number | undefined;
  message?: string | undefined;
  code?: string | undefined;
};

function normalizeEthiopianPhone(value: unknown): string | null {
  const phone = String(value ?? "").replace(/[^\d+]/g, "");
  if (/^\+251[79]\d{8}$/.test(phone)) return phone;
  if (/^251[79]\d{8}$/.test(phone)) return `+${phone}`;
  if (/^0[79]\d{8}$/.test(phone)) return `+251${phone.slice(1)}`;
  return null;
}

function numericSetting(
  values: Record<string, string>,
  key: string,
  fallback: number,
): number {
  const parsed = Number(values[key] ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function safeProofPath(
  value: unknown,
  userId: string,
): string | null | "invalid" {
  const path = String(value ?? "").trim();
  if (!path) return null;
  if (
    !path.startsWith(`${userId}/`) ||
    path.includes("..") ||
    path.includes("\\")
  ) {
    return "invalid";
  }
  return path;
}

/**
 * Deposit requests are reviewed by an admin. Nothing is credited here: the
 * member's screenshot or FT reference becomes a pending wallet_ledger row and
 * stays there until an admin approves or rejects it in the console.
 */
const submitVerifiedRechargeFn = createServerFn({ method: "POST" }).handler(
  async ({ data }): Promise<SubmitRechargeResult> => {
    const input = (data ?? {}) as SubmitRechargeInput;
    const amount = Number(input.amount);
    const transactionRef = String(input.transactionRef ?? "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "")
      .slice(0, 80);
    const method = String(input.method ?? "CBE").slice(0, 40) || "CBE";

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount !== Math.floor(amount)
    ) {
      return {
        ok: false,
        outcome: "error",
        message: "Enter a whole ETB amount",
      };
    }

    if (!process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      return {
        ok: false,
        outcome: "error",
        message:
          "Server payment configuration is missing. Set SUPABASE_SERVICE_ROLE_KEY in hosting.",
      };
    }

    let supabaseAdmin: (typeof import("./supabase-admin"))["supabaseAdmin"];
    try {
      ({ supabaseAdmin } = await import("./supabase-admin"));
    } catch (error) {
      return {
        ok: false,
        outcome: "error",
        message:
          error instanceof Error
            ? error.message
            : "Server payment configuration is unavailable",
      };
    }

    // Never trust a client-supplied user id. The access token is the only
    // identity proof accepted here.
    const { data: authData, error: authError } =
      await supabaseAdmin.auth.getUser(String(input.accessToken ?? ""));
    if (authError || !authData?.user) {
      return { ok: false, outcome: "error", message: "Please log in again" };
    }
    const userId = authData.user.id;

    const proofPath = safeProofPath(input.proofPath, userId);
    if (proofPath === "invalid") {
      return {
        ok: false,
        outcome: "error",
        message: "The uploaded proof is not linked to this account",
      };
    }

    // A deposit request must carry at least one proof of payment: a receipt
    // screenshot or the FT reference from the CBE SMS.
    if (!transactionRef && !proofPath) {
      return {
        ok: false,
        outcome: "error",
        code: "MISSING_PROOF",
        message: "Add a screenshot or transaction number",
      };
    }

    const [{ data: profile }, { data: settingRows }] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("phone")
        .eq("id", userId)
        .maybeSingle(),
      supabaseAdmin
        .from("platform_settings")
        .select("key,value")
        .in("key", [
          "minimum_deposit_amount",
          "maximum_deposit_amount",
          "deposit_account",
          "deposit_name",
        ]),
    ]);

    if (!normalizeEthiopianPhone(profile?.phone)) {
      return {
        ok: false,
        outcome: "error",
        message: "A valid Ethiopian phone number is required before depositing",
      };
    }

    const settings: Record<string, string> = {};
    for (const row of settingRows ?? []) {
      settings[String(row.key)] = String(row.value ?? "");
    }

    const minDeposit = numericSetting(settings, "minimum_deposit_amount", 1300);
    const maxDeposit = numericSetting(
      settings,
      "maximum_deposit_amount",
      300000,
    );

    if (amount < minDeposit || amount > maxDeposit) {
      return {
        ok: false,
        outcome: "error",
        message: `Deposits must be between ETB ${minDeposit} and ETB ${maxDeposit}`,
      };
    }

    // Keep the configured receiving account referenced so a misconfigured
    // deposit page is noticed at submit time rather than after review.
    const depositAccount =
      String(settings["deposit_account"] ?? "").trim() ||
      defaultDepositAccount.account;
    if (!depositAccount) {
      return {
        ok: false,
        outcome: "error",
        message:
          "Deposits are temporarily unavailable. Please try again later.",
      };
    }

    const logFailure = async (reason: string) => {
      try {
        await supabaseAdmin.from("deposit_verification_logs").insert({
          user_id: userId,
          amount,
          transaction_ref: transactionRef || null,
          proof_url: proofPath || null,
          reason: reason || "Awaiting admin review",
          outcome: "manual_review",
        });
      } catch {
        // Logging is best effort; it must never block a valid deposit request.
      }
    };

    // Create the pending ledger row. The database still enforces phone, amount
    // range, whole birr, proof presence, the 2-per-day request cap and the
    // unique transaction reference.
    const { data: inserted, error: insertError } = await supabaseAdmin
      .from("wallet_ledger")
      .insert({
        user_id: userId,
        amount,
        type: "recharge",
        status: "pending",
        transaction_ref: transactionRef || null,
        proof_url: proofPath || null,
        description: `CBE recharge via ${method}`,
      })
      .select("id")
      .single();

    if (insertError || !inserted?.id) {
      const duplicate = /duplicate|unique|already used/i.test(
        insertError?.message ?? "",
      );
      const dailyLimit =
        /at most 2 deposit requests per day|already awaiting review/i.test(
          insertError?.message ?? "",
        );
      const message = duplicate
        ? "This transaction reference was already used"
        : dailyLimit
          ? "You have reached the limit of 2 deposit requests per day. Try again tomorrow."
          : (insertError?.message ?? "Deposit request failed");
      await logFailure(message);
      return {
        ok: false,
        outcome: duplicate || dailyLimit ? "rejected" : "error",
        message,
      };
    }

    const ledgerId = String(inserted.id);
    await logFailure("Deposit request sent for admin review");

    return {
      ok: true,
      outcome: "manual_review",
      ledgerId,
      amount,
      message: "Deposit request sent for admin review",
    };
  },
);

export const submitVerifiedRecharge =
  submitVerifiedRechargeFn as unknown as (opts: {
    data: SubmitRechargeInput;
  }) => Promise<SubmitRechargeResult>;
