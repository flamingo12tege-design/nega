import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MONTHLY_SALARY_RANKS, monthlySalaryRankFor } from "./monthly-salary";

describe("CAS monthly salary structure", () => {
  it("matches the seven positions, thresholds and fixed salaries", () => {
    expect(
      MONTHLY_SALARY_RANKS.map((r) => [
        r.rank,
        r.position,
        r.direct,
        r.subordinate,
        r.total,
        r.salary,
      ]),
    ).toEqual([
      [1, "Team Leader", 7, 5, 12, 1000],
      [2, "Senior Team Leader", 10, 10, 20, 2500],
      [3, "Reserver Supervisor", 0, 0, 50, 5000],
      [4, "Senior Supervisor", 0, 0, 120, 12000],
      [5, "Marketing Manager", 0, 0, 250, 30000],
      [6, "General Manager", 0, 0, 500, 100000],
      [7, "Executive Director", 0, 0, 1200, 200000],
    ]);
  });

  it("picks the highest qualified position", () => {
    expect(monthlySalaryRankFor(6, 5)).toBeNull(); // total 11 < 12
    expect(monthlySalaryRankFor(8, 4)).toBeNull(); // B+C 4 < 5
    expect(monthlySalaryRankFor(12, 0)).toBeNull(); // direct only, no 50 total
    expect(monthlySalaryRankFor(7, 5)?.position).toBe("Team Leader");
    expect(monthlySalaryRankFor(10, 10)?.position).toBe("Senior Team Leader");
    // 50 total with few direct still reaches Reserver Supervisor.
    expect(monthlySalaryRankFor(2, 48)?.salary).toBe(5000);
    expect(monthlySalaryRankFor(120, 0)?.position).toBe("Senior Supervisor");
    expect(monthlySalaryRankFor(250, 0)?.position).toBe("Marketing Manager");
    expect(monthlySalaryRankFor(500, 0)?.position).toBe("General Manager");
    expect(monthlySalaryRankFor(30, 1170)?.position).toBe("Executive Director");
  });

  it("auto-credits once per month from active A / B / C team size", () => {
    const sql = readFileSync("MONTHLY_SALARY.sql", "utf8");
    // Active team reuses the same downline and active-package rules.
    expect(sql).toMatch(/team_members_with_level_for\(p_user\)/);
    expect(sql).toMatch(/public\.has_active_package\(d\.downline_id\)/);
    // Exact position thresholds and salaries from the poster.
    expect(sql).toMatch(
      /\(7, 'Executive Director', 200000::numeric, 0, 0, 1200\)/,
    );
    expect(sql).toMatch(
      /\(2, 'Senior Team Leader', 2500::numeric, 10, 10, 20\)/,
    );
    expect(sql).toMatch(/\(1, 'Team Leader', 1000::numeric, 7, 5, 12\)/);
    // Automatic: no claim step, wallet credit + balance update.
    expect(sql).toMatch(
      /create or replace function public\.credit_my_monthly_salary/,
    );
    expect(sql).toMatch(
      /create or replace function public\.credit_all_monthly_salaries/,
    );
    expect(sql).toMatch(
      /insert into public\.wallet_ledger \([\s\S]*?'monthly_salary',\s*'completed'/,
    );
    expect(sql).toMatch(
      /set wallet_balance = coalesce\(wallet_balance, 0\) \+ v_salary/,
    );
    // One payout per member per month, even with concurrent calls.
    expect(sql).toMatch(/unique \(user_id, period_month\)/);
    expect(sql).toMatch(/for update/);
    // Scheduled daily run plus an immediate credit for the current month.
    expect(sql).toMatch(/cron\.schedule\(\s*'cas-monthly-salary'/);
    expect(sql).toMatch(/select public\.credit_all_monthly_salaries\(\);/);
  });

  it("keeps monthly salary immediately withdrawable once credited", () => {
    const sql = readFileSync("WITHDRAWAL_ELIGIBILITY.sql", "utf8");
    expect(
      (sql.match(/'lucky_wheel', 'adjustment', 'monthly_salary'/g) ?? [])
        .length,
    ).toBeGreaterThanOrEqual(3);
    for (const file of [
      "AUDIT_INVALID_WITHDRAWALS.sql",
      "DIAGNOSE_WITHDRAWAL.sql",
      "DIAGNOSE_MEMBER_BALANCE.sql",
      "PAYOUT_NAME_FOLLOWUP.sql",
    ]) {
      expect(readFileSync(file, "utf8")).toMatch(
        /'lucky_wheel', 'adjustment', 'monthly_salary'/,
      );
    }
  });

  it("auto-credits from the app shell without a claim button", () => {
    const shell = readFileSync("src/components/cas/AppShell.tsx", "utf8");
    expect(shell).toMatch(/MonthlySalaryAutoCredit/);
    expect(shell).toMatch(/Monthly salary credited/);
    const queries = readFileSync("src/lib/queries.ts", "utf8");
    expect(queries).toMatch(/credit_my_monthly_salary/);
  });

  it("keeps a salary log on the member profile that admins can read", () => {
    const admin = readFileSync("src/routes/casadmin.tsx", "utf8");
    expect(admin).toMatch(/from\("monthly_salary_payouts"\)/);
    expect(admin).toMatch(/Monthly salary/);
    expect(admin).toMatch(/No monthly salary credited yet/);
    // Members see their own rows; admins see everyone's.
    const sql = readFileSync("MONTHLY_SALARY.sql", "utf8");
    expect(sql).toMatch(/user_id = auth\.uid\(\) or public\.is_admin\(\)/);
  });
});
