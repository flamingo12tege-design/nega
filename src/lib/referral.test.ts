import { describe, expect, it } from "vitest";
import {
  dailyCommission,
  highestTier,
  recruitmentBonus,
  recruitmentBonusTotal,
  teamCommissionTotal,
  type CommissionMember,
} from "./referral";

const member = (
  overrides: Partial<CommissionMember> = {},
): CommissionMember => ({
  level: 1,
  vip: 1,
  status: "Active",
  dailyIncome: 300,
  daysActive: 10,
  ...overrides,
});

describe("recruitment bonus", () => {
  it("pays fixed amounts by package price", () => {
    expect(recruitmentBonus(1300)).toBe(200);
    expect(recruitmentBonus(4200)).toBe(500);
    expect(recruitmentBonus(12500)).toBe(1000);
    expect(recruitmentBonus(18000)).toBe(1500);
    expect(recruitmentBonus(999)).toBe(0);
  });

  it("pays only for active direct (level 1) recruits", () => {
    const candidates = [
      {
        level: 1 as const,
        vip: 1,
        status: "Active" as const,
        packagePrice: 1300,
      },
      {
        level: 2 as const,
        vip: 1,
        status: "Active" as const,
        packagePrice: 5000,
      },
      {
        level: 1 as const,
        vip: 0,
        status: "Pending" as const,
        packagePrice: 800,
      },
    ];
    expect(recruitmentBonusTotal(candidates)).toBe(200);
  });

  it("pays whatever the recruit's VIP level", () => {
    const candidates = [
      {
        level: 1 as const,
        vip: 3,
        status: "Active" as const,
        packagePrice: 18000,
      },
    ];
    expect(recruitmentBonusTotal(candidates)).toBe(1500);
  });
});

describe("daily commission", () => {
  it("uses the level percentages", () => {
    expect(dailyCommission(120, 6)).toBe(7.2);
    expect(dailyCommission(120, 4)).toBe(4.8);
    expect(dailyCommission(120, 2)).toBe(2.4);
  });

  it("pays commission whatever the recruit's VIP level", () => {
    const members = [
      member({ level: 1, dailyIncome: 300 }), // 6% = 18
      member({ level: 2, dailyIncome: 120 }), // 4% = 4.8
      member({ level: 3, vip: 3, dailyIncome: 750 }), // 2% = 15
      member({ level: 3, vip: 1, dailyIncome: 120 }), // 2% = 2.4
      member({ level: 1, status: "Pending", dailyIncome: 300 }), // pending
      member({ level: 1, daysActive: 90, dailyIncome: 300 }), // package finished
    ];
    expect(teamCommissionTotal(members, [6, 4, 2], 90)).toBe(40.2);
  });

  it("reads the highest owned tier as VIP", () => {
    expect(highestTier([])).toBe(0);
    expect(highestTier([1, 3, 2])).toBe(3);
  });
});
