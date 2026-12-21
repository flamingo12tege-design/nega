import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  rewardRules,
  withdrawalMinimumForTier,
  withdrawalMinimumsByTier,
} from "./mock-data";

describe("VIP withdrawal minimums", () => {
  it("maps VIP1..VIP7+ to 200, 1500, 3000, 8000, 15000, 40000, 100000", () => {
    expect([...withdrawalMinimumsByTier]).toEqual([
      200, 1500, 3000, 8000, 15000, 40000, 100000,
    ]);
    expect(withdrawalMinimumForTier(1)).toBe(200);
    expect(withdrawalMinimumForTier(2)).toBe(1500);
    expect(withdrawalMinimumForTier(3)).toBe(3000);
    expect(withdrawalMinimumForTier(4)).toBe(8000);
    expect(withdrawalMinimumForTier(5)).toBe(15000);
    expect(withdrawalMinimumForTier(6)).toBe(40000);
    expect(withdrawalMinimumForTier(7)).toBe(100000);
    expect(withdrawalMinimumForTier(8)).toBe(100000);
    expect(withdrawalMinimumForTier(0)).toBe(200);
  });

  it("uses the same amounts as the fixed withdrawal choices", () => {
    expect([...rewardRules.withdrawalAmounts]).toEqual([
      200, 1500, 3000, 8000, 15000, 40000, 100000,
    ]);
  });
});

describe("withdrawal SQL", () => {
  const sql = readFileSync("WITHDRAWAL_ELIGIBILITY.sql", "utf8");

  it("defines the per-VIP minimum function and uses it for eligibility", () => {
    expect(sql).toMatch(
      /create or replace function public\.withdrawal_minimum_for/,
    );
    expect(sql).toMatch(/when 2 then 1500/);
    expect(sql).toMatch(/when 6 then 40000/);
    expect(sql).toMatch(/else 100000/);
    expect(sql).toMatch(
      /public\.withdraw_eligibility\(\)[\s\S]*?public\.withdrawal_minimum_for\(auth\.uid\(\)\)/,
    );
  });

  it("accepts the new fixed amounts and rejects anything else", () => {
    expect(sql).toMatch(
      /not in \(200, 1500, 3000, 8000, 15000, 40000, 100000\)/,
    );
    expect(sql).not.toMatch(/not in \(200, 300, 500/);
    expect(sql).toMatch(/\('maximum_withdrawal_amount', '100000'\)/);
  });
});
