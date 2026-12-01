import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  insertLedger: vi.fn(),
  insertLog: vi.fn(),
  getUser: vi.fn(),
  maybeSingleProfile: vi.fn(),
  getSettings: vi.fn(),
  downloadProof: vi.fn(),
  finalize: vi.fn(),
  isLinksEnabled: vi.fn(),
  verifyByImage: vi.fn(),
  verifyByReference: vi.fn(),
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
  isLinksEtConfigured: () => mocks.isLinksEnabled(),
  verifyCbeByImage: (args: unknown) => mocks.verifyByImage(args),
  verifyCbeByReference: (args: unknown) => mocks.verifyByReference(args),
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
                  Promise.resolve({ data: { id: "ledger-1" }, error: null }),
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
    mocks.isLinksEnabled.mockReturnValue(false);
    mocks.verifyByImage.mockResolvedValue({
      ok: false,
      approved: false,
      transient: true,
      code: "NOT_CALLED",
    });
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

  it("requires a screenshot for reference-only deposits when auto-approval is paused", async () => {
    mocks.getSettings.mockResolvedValue({
      data: [{ key: "auto_approve_deposits", value: "false" }],
      error: null,
    });
    mocks.isLinksEnabled.mockReturnValue(true);
    mocks.verifyByReference.mockResolvedValue({
      ok: true,
      approved: true,
      transient: false,
      verifiedRef: "TXN-PAUSED",
      verifiedAmount: 1300,
    });

    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300,
        transactionRef: "TXN-PAUSED",
        proofPath: null,
        method: "CBE",
      },
    });

    expect(result).toMatchObject({
      ok: false,
      outcome: "error",
      code: "MISSING_PROOF",
    });
    expect(mocks.verifyByReference).not.toHaveBeenCalled();
    expect(mocks.insertLedger).not.toHaveBeenCalled();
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

  it("keeps a bank-approved recharge pending when auto-approval is explicitly paused", async () => {
    mocks.getSettings.mockResolvedValue({
      data: [{ key: "auto_approve_deposits", value: "false" }],
      error: null,
    });
    mocks.isLinksEnabled.mockReturnValue(true);
    mocks.downloadProof.mockResolvedValue({
      data: { arrayBuffer: async () => new ArrayBuffer(8) },
      error: null,
    });
    mocks.verifyByReference.mockResolvedValue({
      ok: false,
      approved: false,
      transient: true,
      code: "NOT_CALLED",
    });
    mocks.verifyByImage.mockResolvedValue({
      ok: true,
      approved: true,
      transient: false,
      verifiedRef: "TXN-1",
      verifiedAmount: 1300,
    });

    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300,
        transactionRef: "TXN-1",
        proofPath: "user-1/receipt.webp",
        method: "CBE",
      },
    });

    expect(
      mocks.verifyByImage.mock.calls.length,
      `verify calls; result=${JSON.stringify(result)}`,
    ).toBe(1);
    expect(result).toMatchObject({
      ok: true,
      outcome: "manual_review",
      ledgerId: "ledger-1",
    });
    expect(mocks.insertLedger).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending" }),
    );
    expect(mocks.finalize).not.toHaveBeenCalled();
  });

  it("auto-approves a bank-approved recharge by default", async () => {
    mocks.isLinksEnabled.mockReturnValue(true);
    mocks.verifyByReference.mockResolvedValue({
      ok: true,
      approved: true,
      transient: false,
      verifiedRef: "TXN-2",
      verifiedAmount: 1300,
    });

    const result = await submitVerifiedRecharge({
      data: {
        accessToken: "access-token",
        amount: 1300,
        transactionRef: "TXN-2",
        proofPath: null,
        method: "CBE",
      },
    });

    expect(result).toMatchObject({ ok: true, outcome: "approved" });
    expect(mocks.finalize).toHaveBeenCalledWith(
      "finalize_verified_recharge",
      expect.objectContaining({ p_ledger_id: "ledger-1" }),
    );
  });
});
