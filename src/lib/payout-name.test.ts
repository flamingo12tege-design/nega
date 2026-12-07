import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { payoutNameRequired } from "@/lib/payout-name";

describe("payout account holder name cutoff", () => {
  it("does not require the name before the cutoff", () => {
    expect(payoutNameRequired("2026-12-08", "2026-12-07")).toBe(false);
    expect(payoutNameRequired("2026-12-08", "2026-01-01")).toBe(false);
  });

  it("requires the name on and after the cutoff", () => {
    expect(payoutNameRequired("2026-12-08", "2026-12-08")).toBe(true);
    expect(payoutNameRequired("2026-12-08", "2026-12-09")).toBe(true);
  });

  it("falls back to the built-in date when the setting is missing or malformed", () => {
    expect(payoutNameRequired(null, "2026-12-07")).toBe(false);
    expect(payoutNameRequired(undefined, "2026-12-08")).toBe(true);
    expect(payoutNameRequired("not-a-date", "2026-12-08")).toBe(true);
  });

  it("follows a moved cutoff date", () => {
    expect(payoutNameRequired("2027-01-15", "2026-12-20")).toBe(false);
    expect(payoutNameRequired("2027-01-15", "2027-01-15")).toBe(true);
  });
});

describe("withdrawal SQL honours the cutoff", () => {
  const sql = readFileSync("WITHDRAWAL_ELIGIBILITY.sql", "utf8");

  it("gates the holder name behind payout_name_required_from", () => {
    expect(sql).toMatch(/payout_name_required_from/);
    expect(sql).toMatch(/v_now::date >= v_name_required_from/);
  });

  it("lets an account number be saved without a name", () => {
    expect(sql).toMatch(/payout_account_name = nullif\(v_name, ''\)/);
  });

  it("tells the admin queue whether the name is mandatory yet", () => {
    expect(sql).toMatch(/name_required boolean/);
  });

  it("never stamps a placeholder holder name into the request text", () => {
    expect(sql).not.toMatch(/name not on file/i);
  });
});
