import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  freeTaskNextAmount,
  NEW_USER_TASK_AMOUNT,
  NEW_USER_TASK_DAYS,
  NEW_USER_TASK_REFERENCE,
  newUserTaskState,
} from "./new-user-task";

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-11-20T09:00:00Z");
const createdAgo = (hours: number) =>
  new Date(NOW.getTime() - hours * HOUR).toISOString();

const claim = (date: string | null) => ({ date });

describe("free new user task", () => {
  it("ships standalone SQL with its own column and phone gate", () => {
    const sql = readFileSync("NEW_USER_FREE_TASK.sql", "utf8");
    expect(sql).toMatch(/add column if not exists claim_date date/i);
    expect(sql).toMatch(
      /create or replace function public\.normalized_ethiopian_phone/i,
    );
    expect(sql).toMatch(
      /create or replace function public\.has_valid_deposit_phone/i,
    );
  });

  it("pays 40 ETB per day for 3 days — 120 ETB total", () => {
    expect(NEW_USER_TASK_AMOUNT).toBe(40);
    expect(NEW_USER_TASK_DAYS).toBe(3);
    expect(NEW_USER_TASK_AMOUNT * NEW_USER_TASK_DAYS).toBe(120);
  });

  it("honours admin-edited amount and days from platform_settings", () => {
    const state = newUserTaskState(
      [],
      createdAgo(1),
      { amount: 50, days: 5 },
      NOW,
    );
    expect(state).toMatchObject({
      visible: true,
      day: 1,
      daysLeft: 5,
      claimable: true,
    });

    const expired = newUserTaskState(
      [],
      createdAgo(4 * 24),
      { amount: 50, days: 5 },
      NOW,
    );
    expect(expired.visible).toBe(true);

    const outside = newUserTaskState(
      [],
      createdAgo(6 * 24),
      { amount: 50, days: 5 },
      NOW,
    );
    expect(outside.visible).toBe(false);
  });

  it("uses a fixed ledger reference so claims are countable", () => {
    expect(NEW_USER_TASK_REFERENCE).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it("offers day 1 to a brand-new account with no claims", () => {
    const state = newUserTaskState([], createdAgo(1), NOW);
    expect(state).toEqual({
      visible: true,
      day: 1,
      daysLeft: 3,
      claimedToday: false,
      blockedSunday: false,
      claimable: true,
    });
  });

  it("pauses claims on Sunday (EAT) but keeps the card visible", () => {
    const sunday = new Date("2026-11-22T09:00:00Z"); // Sunday in EAT
    const state = newUserTaskState([], createdAgo(10), sunday);
    expect(state.visible).toBe(true);
    expect(state.blockedSunday).toBe(true);
    expect(state.claimable).toBe(false);
  });

  it("still allows claims on Saturday", () => {
    const saturday = new Date("2026-11-21T09:00:00Z"); // Saturday in EAT
    const state = newUserTaskState([], createdAgo(10), saturday);
    expect(state.blockedSunday).toBe(false);
    expect(state.claimable).toBe(true);
  });

  it("explains the Sunday pause in the standalone SQL", () => {
    const sql = readFileSync("NEW_USER_FREE_TASK.sql", "utf8");
    expect(sql).toMatch(/extract\(\s*dow\s+from/i);
    expect(sql).toMatch(/sunday/i);
  });

  it("blocks a second claim on the same day", () => {
    const state = newUserTaskState([claim("2026-11-20")], createdAgo(30), NOW);
    expect(state.claimedToday).toBe(true);
    expect(state.claimable).toBe(false);
    expect(state.day).toBe(2);
    expect(state.daysLeft).toBe(2);
  });

  it("allows the next day's claim", () => {
    const state = newUserTaskState([claim("2026-11-19")], createdAgo(48), NOW);
    expect(state.claimable).toBe(true);
    expect(state.day).toBe(2);
    expect(state.daysLeft).toBe(2);
  });

  it("stops paying once all 3 days are claimed, even inside the window", () => {
    const state = newUserTaskState(
      [claim("2026-11-18"), claim("2026-11-19"), claim("2026-11-20")],
      createdAgo(60),
      NOW,
    );
    expect(state.visible).toBe(true);
    expect(state.claimable).toBe(false);
    expect(state.daysLeft).toBe(0);
    expect(state.day).toBe(3);
  });

  it("hides the card once the account passes 3 days old", () => {
    const state = newUserTaskState([claim("2026-11-19")], createdAgo(73), NOW);
    expect(state.visible).toBe(false);
    expect(state.claimable).toBe(false);
  });

  it("keeps the card visible right up to the 3-day boundary", () => {
    const justInside = newUserTaskState([], createdAgo(71.9), NOW);
    const justOutside = newUserTaskState([], createdAgo(72.1), NOW);
    expect(justInside.visible).toBe(true);
    expect(justOutside.visible).toBe(false);
  });

  it("counts claims that are missing a claim_date", () => {
    const state = newUserTaskState(
      [claim(null), claim(null), claim(null)],
      createdAgo(10),
      NOW,
    );
    expect(state.daysLeft).toBe(0);
    expect(state.claimable).toBe(false);
  });

  it("keeps welcome bonus + free task below the ETB 200 minimum without a package", () => {
    // Old ETB 50 welcome bonus + three ETB 40 claims = 170, still below 200.
    expect(
      freeTaskNextAmount({
        taskAmount: 40,
        welcomeBonus: 50,
        claimedTotal: 0,
        hasInvestment: false,
      }),
    ).toBe(40);
    // A higher task amount is trimmed so the total never reaches 200:
    // 199 - 50 welcome - 80 already claimed = 69 left, not the full 80.
    expect(
      freeTaskNextAmount({
        taskAmount: 80,
        welcomeBonus: 50,
        claimedTotal: 80,
        hasInvestment: false,
      }),
    ).toBe(69);
    // Nothing left once free credits are one birr below the minimum.
    expect(
      freeTaskNextAmount({
        taskAmount: 40,
        welcomeBonus: 50,
        claimedTotal: 149,
        hasInvestment: false,
      }),
    ).toBe(0);
    // Once the member owns an approved package the full task amount applies.
    expect(
      freeTaskNextAmount({
        taskAmount: 40,
        welcomeBonus: 50,
        claimedTotal: 149,
        hasInvestment: true,
      }),
    ).toBe(40);
  });

  it("enforces the same cap inside claim_new_user_task()", () => {
    const sql = readFileSync("NEW_USER_FREE_TASK.sql", "utf8");
    expect(sql).toMatch(/v_min_withdrawal - 1 - v_free_before/);
    expect(sql).toMatch(/l\.type = 'registration_bonus'/);
    expect(sql).toMatch(/from public\.purchases pu/);
    expect(sql).toMatch(/v_amount := least\(v_amount, v_free_cap\)/);
    expect(sql).toMatch(/Free task limit reached/);
  });

  it("stays hidden without a usable created_at", () => {
    expect(newUserTaskState([], null, NOW).visible).toBe(false);
    expect(newUserTaskState([], undefined, NOW).visible).toBe(false);
    expect(newUserTaskState([], "not-a-date", NOW).visible).toBe(false);
  });
});
