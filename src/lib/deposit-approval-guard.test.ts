import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function approveRechargeSql(file = "AUTO_APPROVE_RECHARGE.sql"): string {
  const sql = readFileSync(file, "utf8");
  const start = sql.indexOf(
    "create or replace function public.approve_recharge",
  );
  expect(start, `no approve_recharge in ${file}`).toBeGreaterThan(-1);
  const marker = sql.slice(start).match(/\$[a-z_]*\$/i)?.[0];
  expect(marker, `no dollar quote in ${file}`).toBeTruthy();
  const open = sql.indexOf(marker!, start);
  const close = sql.indexOf(marker!, open + marker!.length);
  return sql.slice(start, close);
}

function approveRechargeUi(): string {
  const source = readFileSync("src/routes/casadmin.tsx", "utf8");
  const start = source.indexOf("const approveRecharge = async");
  const end = source.indexOf("const rejectRecharge = async", start);
  return source.slice(start, end);
}

describe("deposit approval guards", () => {
  it("refuses to approve a recharge with neither a receipt image nor a reference", () => {
    expect(approveRechargeSql()).toMatch(
      /receipt image or FT transaction reference is required/i,
    );
    expect(approveRechargeSql()).toMatch(/v_proof/);
    expect(approveRechargeSql()).toMatch(/v_ref/);
  });

  it("refuses a receipt path that has no uploaded file", () => {
    expect(approveRechargeSql()).toMatch(/storage\.objects/);
    expect(approveRechargeSql()).toMatch(/receipt image was not found/i);
  });

  it("does not write a second audit entry from the browser after approving", () => {
    expect(approveRechargeUi()).not.toMatch(
      /logAdmin\(\s*["']deposit\.approved["']/,
    );
  });

  it("rejects a fabricated receipt path when the ledger row is created", () => {
    const sql = readFileSync("REQUIRE_DEPOSIT_PROOF.sql", "utf8");
    expect(sql).toMatch(/create trigger wallet_ledger_recharge_proof_guard/i);
    expect(sql).toMatch(/storage\.objects/);
    expect(sql).toMatch(/receipt image was not found/i);
  });

  it("does not let any setup script restore a permissive approval function", () => {
    for (const file of [
      "AUTO_APPROVE_RECHARGE.sql",
      "HARDEN_APPROVE_RECHARGE.sql",
      "SUPABASE_AUTH_SETUP.sql",
    ]) {
      const fn = approveRechargeSql(file);
      expect(fn, file).toMatch(
        /receipt image or FT transaction reference is required/i,
      );
      expect(fn, file).toMatch(/storage\.objects/);
      expect(fn, file).toMatch(/receipt image was not found/i);
    }
  });
});
