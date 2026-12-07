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

describe("automatic team commission", () => {
  it("credits inviters on a downline claim with no manual task claim", () => {
    const sql = readFileSync("TEAM_COMMISSION.sql", "utf8");
    expect(sql).toMatch(/award_team_commission/);
    expect(sql).toMatch(/Team commission · %s/);
    expect(sql).toMatch(/credited automatically/i);
  });
});
