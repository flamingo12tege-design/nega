import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  insertLedger: vi.fn(),
  insertResult: { current: null as null | { message: string } },
  insertLog: vi.fn(),
  getUser: vi.fn(),
  maybeSingleProfile: vi.fn(),
  getSettings: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    handler: (fn: (args: { data: unknown }) => unknown) => fn,
  }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    auth: {
      getUser: (token: string) => mocks.getUser(token),
    },
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => mocks.maybeSingleProfile() }),
          }),
        };
      }
      if (table === "platform_settings") {
        return { select: () => ({ in: () => mocks.getSettings() }) };
      }
      if (table === "wallet_ledger") {
        return {
          insert: (row: unknown) => {
            mocks.insertLedger(row);
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: mocks.insertResult.current
                      ? null
                      : { id: "ledger-1" },
                    error: mocks.insertResult.current ?? null,
                  }),
              }),
            };
          },
        };
      }
      if (table === "deposit_verification_logs") {
        return { insert: (row: unknown) => mocks.insertLog(row) };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
    storage: {
      from: () => ({ download: vi.fn() }),
    },
    rpc: (name: string, args: unknown) => mocks.rpc(name, args),
  },
}));

import { submitVerifiedRecharge } from "./recharge-server";

describe("submitVerifiedRecharge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insertResult.current = null;
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "test-service-role-key";
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
    mocks.maybeSingleProfile.mockResolvedValue({
      data: { phone: "+251911234567" },
      error: null,
    });
    mocks.getSettings.mockResolvedValue({ data: [], error: null });
    mocks.insertLog.mockResolvedValue({ data: null, error: null });
  });

  it("rejects a deposit with neither a proof image nor a transaction reference before creating a ledger row", async () => {
    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300,
        transactionRef: "   ",
        proofPath: null,
        method: "CBE",
      },
    });

    expect(result).toMatchObject({
      ok: false,
      outcome: "error",
      code: "MISSING_PROOF",
    });
    expect(mocks.insertLedger).not.toHaveBeenCalled();
  });

  it("accepts a screenshot-only deposit as a pending manual review, never auto-approving", async () => {
    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300,
        transactionRef: "",
        proofPath: "user-1/receipt.webp",
        method: "CBE",
      },
    });

    expect(result).toMatchObject({
      ok: true,
      outcome: "manual_review",
      ledgerId: "ledger-1",
    });
    expect(mocks.insertLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        amount: 1300,
        type: "recharge",
        status: "pending",
        transaction_ref: null,
        proof_url: "user-1/receipt.webp",
      }),
    );
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("accepts a typed FT reference without a screenshot and keeps it pending", async () => {
    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 4200,
        transactionRef: " ft26 ab12 cd34 ",
        proofPath: null,
        method: "CBE",
      },
    });

    expect(result).toMatchObject({
      ok: true,
      outcome: "manual_review",
      ledgerId: "ledger-1",
    });
    expect(mocks.insertLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "pending",
        transaction_ref: "FT26AB12CD34",
        proof_url: null,
      }),
    );
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("blocks a deposit beyond the 2-per-day limit with a clear message", async () => {
    mocks.insertResult.current = {
      message:
        "You can submit at most 2 deposit requests per day. Try again tomorrow.",
    };
    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300,
        transactionRef: "FT26THIRD",
        proofPath: null,
        method: "CBE",
      },
    });

    expect(result).toMatchObject({
      ok: false,
      outcome: "rejected",
      message:
        "You have reached the limit of 2 deposit requests per day. Try again tomorrow.",
    });
  });

  it("requires a registered Ethiopian phone before accepting a deposit", async () => {
    mocks.maybeSingleProfile.mockResolvedValue({
      data: { phone: "nope" },
      error: null,
    });

    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300,
        transactionRef: "FT26NO",
        proofPath: null,
        method: "CBE",
      },
    });

    expect(result).toMatchObject({ ok: false, outcome: "error" });
    expect(mocks.insertLedger).not.toHaveBeenCalled();
  });

  it("enforces the whole-ETB amount and published range", async () => {
    const fractional = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300.5,
        transactionRef: "FT26FRACTION",
        proofPath: null,
        method: "CBE",
      },
    });
    expect(fractional).toMatchObject({ ok: false, outcome: "error" });

    const outOfRange = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 100,
        transactionRef: "FT26LOW",
        proofPath: null,
        method: "CBE",
      },
    });
    expect(outOfRange).toMatchObject({ ok: false, outcome: "error" });
    expect(mocks.insertLedger).not.toHaveBeenCalled();
  });
});
