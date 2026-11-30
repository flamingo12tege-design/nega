import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  insertLedger: vi.fn(),
  insertLog: vi.fn(),
  getUser: vi.fn(),
  maybeSingleProfile: vi.fn(),
  getSettings: vi.fn(),
  downloadProof: vi.fn(),
  finalize: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    handler: (fn: (args: { data: unknown }) => unknown) => fn,
  }),
}));

vi.mock("@/lib/cbe-verify", () => ({
  verifyCbePaymentRequest: vi.fn(async () => ({
    ok: false,
    approved: false,
    transient: true,
    code: "NOT_CALLED",
  })),
}));

vi.mock("@/lib/links-et", () => ({
  isLinksEtConfigured: () => false,
  verifyCbeByImage: vi.fn(),
  verifyCbeByReference: vi.fn(),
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
                single: () => Promise.resolve({ data: { id: "ledger-1" }, error: null }),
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
      from: () => ({ download: (path: string) => mocks.downloadProof(path) }),
    },
    rpc: (name: string, args: unknown) => mocks.finalize(name, args),
  },
}));

import { submitVerifiedRecharge } from "./recharge-server";

describe("submitVerifiedRecharge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    mocks.downloadProof.mockResolvedValue({ data: null, error: null });
    mocks.finalize.mockResolvedValue(1300);
  });

  it("rejects a recharge with neither a proof image nor a transaction reference before creating a ledger row", async () => {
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
    expect(mocks.insertLog).not.toHaveBeenCalled();
  });

  it("accepts a screenshot-only recharge and stores the proof path", async () => {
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
  });
});
