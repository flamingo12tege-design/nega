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

  it("counts free-task, lucky wheel, monthly salary and admin adjustment credits once a package is active", () => {
    // The list is repeated for eligibility, the validity re-check and the
    // request RPC itself.
    expect(
      (sql.match(/'lucky_wheel', 'adjustment', 'monthly_salary'/g) ?? [])
        .length,
    ).toBeGreaterThanOrEqual(3);
    // Credits claimed before the package (e.g. the free task) must count too.
    expect(sql).not.toMatch(/l\.created_at >= (?:fp|fi)\.invested_at/);
    // Welcome bonus stays excluded from earned income.
    expect(sql).not.toMatch(
      /in \(\s*'daily_income', 'team_commission', 'recruitment_bonus',\s*'referral_bonus', 'task_reward', 'commission', 'pay_income',\s*'registration_bonus'/,
    );
  });

  it("allows every ledger type the app writes", () => {
    expect(sql).toMatch(/add constraint wallet_ledger_type_allowed/);
    expect(sql).toMatch(/'daily_income', 'team_commission'/);
    expect(sql).toMatch(
      /'registration_bonus', 'task_reward', 'lucky_wheel', 'monthly_salary', 'gift_code'/,
    );
  });
});

describe("lucky wheel wallet credit", () => {
  const sql = readFileSync("LUCKY_WHEEL.sql", "utf8");

  it("credits real prizes to wallet_ledger and wallet_balance", () => {
    expect(sql).toMatch(/if v_amount > 0 then/);
    expect(sql).toMatch(
      /insert into public\.wallet_ledger \([\s\S]*?'lucky_wheel'[\s\S]*?'completed'/,
    );
    expect(sql).toMatch(
      /set wallet_balance = coalesce\(wallet_balance, 0\) \+ v_amount/,
    );
  });

  it("pays Try again / 5 / 100 / 200 / 500 / 1,000 / 2,000 capped at ETB 2,000 in the backend", () => {
    // Explicit cumulative thresholds (no array indexing to collapse):
    // regular >=100 on 30% of spins, VIP-boosted 44%.
    expect(sql).toMatch(/when v_draw < 36 then 'Try again'/);
    expect(sql).toMatch(/when v_draw < 70 then 'ETB 5'/);
    expect(sql).toMatch(/when v_draw < 82 then 'ETB 100'/);
    expect(sql).toMatch(/when v_draw < 98 then 'ETB 1,000'/);
    expect(sql).toMatch(/when v_draw < 96 then 'ETB 1,000'/);
    expect(sql).not.toMatch(/v_weights\[v_index\]/);
    expect(sql).toMatch(/v_amount := least\(greatest\(v_amount, 0\), 2000\)/);
    expect(sql).toMatch(/when 'ETB 1,000' then 1000/);
    expect(sql).toMatch(/when 'ETB 2,000' then 2000\s*else 0/);

    const page = readFileSync("src/routes/lucky-wheel.tsx", "utf8");
    expect(page).toMatch(/label: "ETB 5"/);
    expect(page).toMatch(/label: "ETB 1,000"/);
    expect(page).toMatch(/label: "ETB 2,000"/);
    expect(page).toMatch(/Spin to win up to \{etb\(2000\)\}/);
    // The popup shows the server-awarded prize verbatim.
    expect(page).toMatch(/setResult\(prize\)/);
    // The wheel lands by awarded amount, not label, so an older backend
    // prize set cannot silently default every win onto the ETB 5 slice.
    expect(page).toMatch(/segmentAmount\(s\.label\) === prizeAmount/);
  });

  it("backfills older positive spins once without double-crediting", () => {
    expect(sql).toMatch(
      /not exists \([\s\S]*?l\.type = 'lucky_wheel'[\s\S]*?l\.reference_id = s\.id/,
    );
    expect(sql).toMatch(/add constraint wallet_ledger_type_allowed/);
  });
});
