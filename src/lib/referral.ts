// Referral / recruitment rules: 10% one-time on a direct recruit's package,
// then 8% / 3% / 1% of each downline member's daily income for levels A / B / C.
// The database recomputes commission from the days a member ACTUALLY claimed,
// so the helpers below estimate a day where every member claims in full.
export type ReferralLevel = 1 | 2 | 3;

/** Admin-editable rates, persisted in the in-memory store. */
export type ReferralSettings = {
  /** One-time bonus on a direct (level 1) recruit's package price. */
  recruitmentBonusPercent: number;
  /** Daily commission on a downline member's daily income, for levels 1/2/3. */
  dailyCommissionPercentByLevel: [number, number, number];
};

export type CommissionMember = {
  level: ReferralLevel;
  vip: number;
  status: "Active" | "Pending";
  dailyIncome: number;
  daysActive: number;
};

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** One-time bonus for the direct (A-level) recruit's package. */
export const recruitmentBonus = (packagePrice: number, percent: number) =>
  round2((packagePrice * percent) / 100);

/** Recurring commission on a downline member's daily income. */
export const dailyCommission = (dailyIncome: number, percent: number) =>
  round2((dailyIncome * percent) / 100);

/** A member pays commission only while active and inside the package payout window. */
export const isCommissionable = (
  member: CommissionMember,
  durationDays: number,
) => member.status === "Active" && member.daysActive < durationDays;

export const highestTier = (tiers: number[]) =>
  tiers.reduce((max, tier) => Math.max(max, tier), 0);

export const teamCommissionTotal = (
  members: CommissionMember[],
  percents: [number, number, number],
  durationDays: number,
) =>
  round2(
    members.reduce((sum, member) => {
      if (!isCommissionable(member, durationDays)) return sum;
      return (
        sum +
        dailyCommission(member.dailyIncome, percents[member.level - 1] ?? 0)
      );
    }, 0),
  );

export type RecruitmentCandidate = {
  level: ReferralLevel;
  vip: number;
  status: "Active" | "Pending";
  packagePrice: number;
};

export const recruitmentBonusTotal = (
  members: RecruitmentCandidate[],
  percent: number,
) =>
  round2(
    members.reduce((sum, member) => {
      if (member.level !== 1 || member.status !== "Active") return sum;
      return sum + recruitmentBonus(member.packagePrice, percent);
    }, 0),
  );
