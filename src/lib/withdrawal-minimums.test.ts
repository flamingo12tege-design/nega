import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rewardRules, withdrawalAmounts } from "./mock-data";

describe("withdrawal minimum and fixed amounts", () => {
  it("uses a flat ETB 200 minimum for every VIP level", () => {
    expect(rewardRules.minimumWithdrawal).toBe(200);
  });

  it("offers 200, 1500, 3000, 8000, 15000, 40000 and 100000 only", () => {
    expect([...withdrawalAmounts]).toEqual([
      200, 1500, 3000, 8000, 15000, 40000, 100000,
    ]);
    expect([...rewardRules.withdrawalAmounts]).toEqual([
      200, 1500, 3000, 8000, 15000, 40000, 100000,
    ]);
  });
});

describe("withdrawal SQL", () => {
  const sql = readFileSync("WITHDRAWAL_ELIGIBILITY.sql", "utf8");

  it("no longer varies the minimum by VIP level", () => {
    expect(sql).not.toMatch(
      /create or replace function public\.withdrawal_minimum_for/,
    );
    expect(sql).toMatch(
      /drop function if exists public\.withdrawal_minimum_for\(uuid\)/,
    );
    expect(sql).not.toMatch(/when 2 then 1500/);
    expect(sql).toMatch(/key = 'minimum_withdrawal_amount'[\s\S]*?\), 200\);/);
  });

  it("accepts the new fixed amounts and rejects anything else", () => {
    expect(sql).toMatch(
      /not in \(200, 1500, 3000, 8000, 15000, 40000, 100000\)/,
    );
    expect(sql).not.toMatch(/not in \(200, 300, 500/);
    expect(sql).toMatch(/\('maximum_withdrawal_amount', '100000'\)/);
  });

  it("reserves pending withdrawals instead of letting them be re-requested", () => {
    expect(sql).toMatch(/pending_withdrawals as \(/);
    expect(sql).toMatch(
      /wallet_balance from public\.profiles where id = auth\.uid\(\)\), 0\)\s*-\s*\(select total from pending_withdrawals\)/,
    );
    expect(sql).toMatch(/v_pending := coalesce/);
    expect(sql).toMatch(/v_balance - v_pending/);
  });
});
