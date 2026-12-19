import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SUNDAY_GUARD = /extract\(\s*dow\s+from\s+v_today\s*\)\s*=\s*0/i;

describe("Sunday claim closure", () => {
  it.each(["NEW_USER_FREE_TASK.sql", "CLAIM_DAILY_INCOME.sql"])(
    "blocks claims on Sunday in %s",
    (file) => {
      const sql = readFileSync(file, "utf8");
      expect(sql).toMatch(SUNDAY_GUARD);
      expect(sql).toMatch(/No claim on Sunday/i);
    },
  );
});

describe("team commission claim", () => {
  it("records earned commission and pays it only from claim_team_commission()", () => {
    const sql = readFileSync("TEAM_COMMISSION.sql", "utf8");
    expect(sql).toMatch(
      /create or replace function public\.claim_team_commission\(\)/,
    );
    expect(sql).toMatch(/Team commission · %s/);
    expect(sql).not.toMatch(/create trigger on_daily_income_award_team/i);
    expect(sql).toMatch(/drop trigger if exists on_daily_income_award_team/i);
  });
});
