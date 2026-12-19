// Referral / recruitment rules: fixed one-time bonus on a direct recruit's
// package price (see BONUS_BY_PACKAGE map below), then 8% / 3% / 1% of each
// downline member's daily income for levels A / B / C.
// The database recomputes commission from the days a member ACTUALLY claimed,
// so the helpers below estimate a day where every member claims in full.
export type ReferralLevel = 1 | 2 | 3;

/** Admin-editable rates, persisted in the in-memory store. */
export type ReferralSettings = {
  /** Legacy field kept for stored settings; recruitment bonus is fixed by package now. */
  recruitmentBonusPercent: number;
  /** Daily commission on a downline member's daily income, for levels 1/2/3. */
  dailyCommissionPercentByLevel: [number, number, number];
};

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Fixed one-time bonus amounts per package price. */
export const BONUS_BY_PACKAGE = new Map([
  [1300, 200],
  [4200, 500],
  [12500, 1000],
  [18000, 1500],
]);

/** Look up the bonus for a given package price; falls back to 0 if unknown. */
export const recruitmentBonus = (packagePrice: number) =>
  BONUS_BY_PACKAGE.get(packagePrice) ?? 0;

/** Recruitment bonus total for a list of candidates. */
export const recruitmentBonusTotal = (members: RecruitmentCandidate[]) =>
  round2(
    members.reduce((sum, member) => {
      if (member.level !== 1 || member.status !== "Active") return sum;
      return sum + recruitmentBonus(member.packagePrice);
    }, 0),
  );

/** Recurring commission on a downline member's daily income. */
export const dailyCommission = (dailyIncome: number, percent: number) =>
  round2((dailyIncome * percent) / 100);

/** A member pays commission only while active and inside the package payout window. */
export const isCommissionable = (
  member: CommissionMember,
  durationDays: number,
) => member.status === "Active" && member.daysActive < durationDays;

/** Highest tier number from a list. */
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

/** Commission member type. */
export type CommissionMember = {
  level: ReferralLevel;
  vip: number;
  status: "Active" | "Pending";
  dailyIncome: number;
  daysActive: number;
};

/** Recruitment candidate type. */
export type RecruitmentCandidate = {
  level: ReferralLevel;
  vip: number;
  status: "Active" | "Pending";
  packagePrice: number;
};

/** Daily commission percent by level: [A, B, C] = [8, 3, 1]. */
export const DEFAULT_COMMISSION_PERCENTS = [8, 3, 1];
