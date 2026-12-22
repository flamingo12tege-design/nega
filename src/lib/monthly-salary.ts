// CAS Monthly Salary Structure (from the official structure poster).
// Pure helpers so the Team page and tests share the same thresholds.
// The matching SQL lives in MONTHLY_SALARY.sql.

export type MonthlySalaryRank = {
  /** Row number on the poster (1..7). Higher number = higher position. */
  rank: number;
  position: string;
  /** Minimum active direct (Level A) team members; 0 = no separate minimum. */
  direct: number;
  /** Minimum active B + C subordinate members; 0 = no separate minimum. */
  subordinate: number;
  /** Minimum total active team size (A + B + C). */
  total: number;
  /** Fixed monthly salary in ETB. */
  salary: number;
};

export const MONTHLY_SALARY_RANKS: readonly MonthlySalaryRank[] = [
  {
    rank: 1,
    position: "Team Leader",
    direct: 7,
    subordinate: 5,
    total: 12,
    salary: 1000,
  },
  {
    rank: 2,
    position: "Senior Team Leader",
    direct: 10,
    subordinate: 10,
    total: 20,
    salary: 2500,
  },
  {
    rank: 3,
    position: "Reserver Supervisor",
    direct: 0,
    subordinate: 0,
    total: 50,
    salary: 5000,
  },
  {
    rank: 4,
    position: "Senior Supervisor",
    direct: 0,
    subordinate: 0,
    total: 120,
    salary: 12000,
  },
  {
    rank: 5,
    position: "Marketing Manager",
    direct: 0,
    subordinate: 0,
    total: 250,
    salary: 30000,
  },
  {
    rank: 6,
    position: "General Manager",
    direct: 0,
    subordinate: 0,
    total: 500,
    salary: 100000,
  },
  {
    rank: 7,
    position: "Executive Director",
    direct: 0,
    subordinate: 0,
    total: 1200,
    salary: 200000,
  },
];

/** Highest position whose active-team thresholds are all met, or null. */
export function monthlySalaryRankFor(
  directActive: number,
  subordinateActive: number,
): MonthlySalaryRank | null {
  const direct = Math.max(0, Math.floor(Number(directActive) || 0));
  const subordinate = Math.max(0, Math.floor(Number(subordinateActive) || 0));
  const total = direct + subordinate;
  for (let i = MONTHLY_SALARY_RANKS.length - 1; i >= 0; i -= 1) {
    const rank = MONTHLY_SALARY_RANKS[i]!;
    if (
      direct >= rank.direct &&
      subordinate >= rank.subordinate &&
      total >= rank.total
    ) {
      return rank;
    }
  }
  return null;
}

export type MonthlySalaryStatus = {
  credited: boolean;
  already_credited: boolean;
  period: string;
  rank_no: number;
  position_name: string | null;
  direct_active: number;
  subordinate_active: number;
  total_active: number;
  amount: number;
  credited_amount: number;
  credited_position: string | null;
};
