import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SUNDAY_GUARD = /extract\(\s*dow\s+from\s+v_today\s*\)\s*=\s*0/i;

describe("Sunday claim closure", () => {
  it.each([
    "NEW_USER_FREE_TASK.sql",
    "CLAIM_DAILY_INCOME.sql",
    "TEAM_COMMISSION.sql",
  ])("blocks claims on Sunday in %s", (file) => {
    const sql = readFileSync(file, "utf8");
    expect(sql).toMatch(SUNDAY_GUARD);
    expect(sql).toMatch(/No claim on Sunday/i);
  });
});
