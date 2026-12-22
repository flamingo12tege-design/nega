import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const disableSql = () => readFileSync("DISABLE_REGISTRATION_BONUS.sql", "utf8");

function claimBonusFunction(sql: string): string {
  const start = sql.indexOf(
    "create or replace function public.claim_registration_bonus",
  );
  expect(
    start,
    "no claim_registration_bonus in DISABLE_REGISTRATION_BONUS.sql",
  ).toBeGreaterThan(-1);
  const marker = sql.slice(start).match(/\$[a-z_]*\$/i)?.[0];
  expect(marker, "no dollar quote in claim function").toBeTruthy();
  const open = sql.indexOf(marker!, start);
  const close = sql.indexOf(marker!, open + marker!.length);
  return sql.slice(start, close);
}

describe("registration bonus disabled", () => {
  it("seeds the enable flag as false", () => {
    expect(disableSql()).toMatch(
      /registration_bonus_enabled['"]?\s*,\s*['"]false/i,
    );
  });

  it("returns zero before any wallet credit when the flag is off", () => {
    const fn = claimBonusFunction(disableSql());
    const guard = fn.indexOf("if not v_enabled then");
    const credit = fn.indexOf("insert into public.wallet_ledger");
    expect(guard, "master-switch guard must exist").toBeGreaterThan(-1);
    expect(
      credit,
      "ledger write must exist in the sleeping code",
    ).toBeGreaterThan(-1);
    expect(guard, "guard must run before any credit").toBeLessThan(credit);
    expect(fn.slice(guard, guard + 80)).toMatch(/return 0/i);
  });

  it("keeps the original claim body intact below the guard", () => {
    const fn = claimBonusFunction(disableSql());
    expect(fn).toMatch(/registration_bonus_claimed\s*=\s*true/i);
    expect(fn).toMatch(/'registration_bonus'/i);
  });

  it("never claims the bonus from the signup flow", () => {
    const register = readFileSync("src/routes/register.tsx", "utf8");
    expect(register).not.toMatch(/claim_registration_bonus/);
  });

  it("fresh installs ship with the bonus turned off", () => {
    const rules = readFileSync("FINANCIAL_RULES.sql", "utf8");
    expect(rules).toMatch(/registration_bonus_enabled['"]?\s*,\s*['"]false/i);
    expect(rules).not.toMatch(/registration_bonus_amount['"]?\s*,\s*['"]50/i);
  });
});
