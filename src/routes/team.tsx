import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Copy,
  Loader2,
  Send,
  MessageCircle,
  Users,
  Wallet,
} from "lucide-react";
import avatarIcon from "@/assets/avatar.webp";
import heroFriends from "@/assets/hero_friends.webp";
import { rewardRules, type TeamMember } from "@/lib/mock-data";
import { dailyCommission, type ReferralLevel } from "@/lib/referral";
import { etb, fmtDate } from "@/lib/format";
import { useReferral } from "@/lib/store";
import {
  useMonthlySalaryStatus,
  usePlatformSettings,
  useSessionUser,
} from "@/lib/queries";
import { MONTHLY_SALARY_RANKS } from "@/lib/monthly-salary";
import { supabase } from "@/lib/supabase";
import { PageHeader, Section } from "@/components/cas/AppShell";

export const Route = createFileRoute("/team")({
  head: () => ({
    meta: [
      { title: "My Team — CAS" },
      {
        name: "description",
        content:
          "Invite friends to CAS and track your recruitment and team rewards.",
      },
      { property: "og:title", content: "My Team — CAS" },
      {
        property: "og:description",
        content:
          "Invite friends to CAS and track your recruitment and team rewards.",
      },
    ],
  }),
  component: Page,
});

const levelName: Record<TeamMember["level"], string> = {
  1: "A-Level · direct",
  2: "B-Level",
  3: "C-Level",
};
const shortLevel: Record<TeamMember["level"], string> = {
  1: "A-Level",
  2: "B-Level",
  3: "C-Level",
};

type RawTreeMember = {
  id: string;
  member_id: string | null;
  level: number;
  vip: number | null;
  package_price: number | null;
  daily_income: number | null;
  days_active: number | null;
  status: string | null;
  joined: string | null;
  total_deposit: number | null;
};
type ReferralTree = {
  inviter_vip: number | null;
  team_deposit: number | null;
  members: RawTreeMember[] | null;
};

function Page() {
  const { userId } = useSessionUser();
  const monthlySalaryQuery = useMonthlySalaryStatus(userId);
  const salary = monthlySalaryQuery.data ?? null;
  const salaryRank = Number(salary?.rank_no ?? 0);
  const [origin, setOrigin] = useState("");
  const [levelTab, setLevelTab] = useState<1 | 2 | 3>(1);
  const [myCode, setMyCode] = useState("");
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [vip, setVip] = useState(0);
  const [teamDeposit, setTeamDeposit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  // Load the caller's own shareable code plus their real A / B / C downline.
  useEffect(() => {
    const load = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = sessionData.session?.user;
        if (!authUser) return;

        const { data: profile } = await supabase
          .from("profiles")
          .select("member_id")
          .eq("id", authUser.id)
          .maybeSingle();
        const memberId = profile?.member_id as string | undefined;
        if (memberId)
          setMyCode(memberId.replace(/[^a-zA-Z0-9]/g, "").toUpperCase());

        const [paidResult, todayResult, dueResult, recruitmentResult] =
          await Promise.all([
            supabase.rpc("team_commission_paid"),
            supabase.rpc("team_commission_today"),
            supabase.rpc("team_commission_due"),
            supabase
              .from("wallet_ledger")
              .select("amount")
              .eq("user_id", authUser.id)
              .eq("type", "recruitment_bonus")
              .eq("status", "completed"),
          ]);
        if (!paidResult.error) setTeamCommission(Number(paidResult.data) || 0);
        if (!todayResult.error) setTeamToday(Number(todayResult.data) || 0);
        if (!dueResult.error) setTeamDue(Number(dueResult.data) || 0);
        if (!recruitmentResult.error) {
          setRecruitmentBonus(
            (recruitmentResult.data ?? []).reduce(
              (sum, row) => sum + Number(row.amount || 0),
              0,
            ),
          );
        }

        const { data, error } = await supabase.rpc("get_referral_tree");
        if (error) {
          setLoadError(true);
          return;
        }
        const payload = data as ReferralTree | null;
        setVip(Number(payload?.inviter_vip ?? 0));
        const rawMembers = payload?.members ?? [];
        // Prefer the server total; fall back to summing the rows so the page
        // still works before GET_REFERRAL_TREE.sql is re-run.
        setTeamDeposit(
          payload?.team_deposit == null
            ? rawMembers.reduce(
                (sum, m) => sum + Number(m.total_deposit ?? 0),
                0,
              )
            : Number(payload.team_deposit) || 0,
        );
        setTeam(
          rawMembers.map((m) => ({
            name: m.member_id ?? "CAS member",
            joined: m.joined ?? new Date().toISOString(),
            status: m.status === "Active" ? "Active" : "Pending",
            level: (m.level === 2 ? 2 : m.level === 3 ? 3 : 1) as ReferralLevel,
            vip: Number(m.vip ?? 0),
            applianceId: "",
            packagePrice: Number(m.package_price ?? 0),
            dailyIncome: Number(m.daily_income ?? 0),
            daysActive: Number(m.days_active ?? 0),
          })),
        );
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);
  const link = `${origin}/register?ref=${myCode}`;
  const msg = encodeURIComponent(
    `Join me on CAS — quality home appliances and rewards: ${link}`,
  );
  const { settings } = useReferral();
  const commissionSettings = usePlatformSettings([
    "team_commission_level1_percent",
    "team_commission_level2_percent",
    "team_commission_level3_percent",
  ]);
  const commissionRate = (key: string, fallback: number) => {
    const value = Number(commissionSettings.data?.[key]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const commissionRates: [number, number, number] = [
    commissionRate(
      "team_commission_level1_percent",
      settings.dailyCommissionPercentByLevel[0],
    ),
    commissionRate(
      "team_commission_level2_percent",
      settings.dailyCommissionPercentByLevel[1],
    ),
    commissionRate(
      "team_commission_level3_percent",
      settings.dailyCommissionPercentByLevel[2],
    ),
  ];
  const [teamCommission, setTeamCommission] = useState(0);
  const [teamToday, setTeamToday] = useState(0);
  const [teamDue, setTeamDue] = useState(0);
  const [claimingCommission, setClaimingCommission] = useState(false);
  const [recruitmentBonus, setRecruitmentBonus] = useState(0);

  const claimCommission = async () => {
    if (claimingCommission) return;
    setClaimingCommission(true);
    const { data, error } = await supabase.rpc("claim_team_commission");
    if (error) {
      setClaimingCommission(false);
      if (
        /could not find the function|does not exist|unknown function/i.test(
          error.message,
        )
      ) {
        toast.error("Team commission claim is not available yet", {
          description: "Please run TEAM_COMMISSION.sql in Supabase.",
        });
      } else {
        toast.error("Could not claim team commission", {
          description: error.message || "Please try again.",
        });
      }
      return;
    }

    const claimed = Number(data) || 0;
    if (claimed > 0) {
      toast.success(`Claimed ${etb(claimed)} team commission`, {
        description: "Added to your wallet balance.",
      });
    } else {
      toast("Nothing to claim right now", {
        description:
          "Commission appears here when your team members claim daily income.",
      });
    }

    // Re-read the server totals: earned, paid and remaining due.
    const [paidResult, todayResult, dueResult] = await Promise.all([
      supabase.rpc("team_commission_paid"),
      supabase.rpc("team_commission_today"),
      supabase.rpc("team_commission_due"),
    ]);
    if (!paidResult.error) setTeamCommission(Number(paidResult.data) || 0);
    if (!todayResult.error) setTeamToday(Number(todayResult.data) || 0);
    if (!dueResult.error) setTeamDue(Number(dueResult.data) || 0);
    setClaimingCommission(false);
  };

  const memberPercent = (m: TeamMember) => commissionRates[m.level - 1] ?? 0;
  const memberNote = (m: TeamMember) => {
    if (m.status !== "Active") return "Not earning yet";
    if (m.daysActive >= rewardRules.packageDurationDays)
      return "This package has no claim days left";
    return `${memberPercent(m)}% of what they claim`;
  };

  const exampleRows = (
    [
      ["A-Level", 20],
      ["B-Level", 40],
      ["C-Level", 90],
    ] as const
  ).map(([label, count], i) => ({
    label: `${count} × ${etb(3000)} × ${commissionRates[i]}%`,
    amount: dailyCommission(3000 * count, commissionRates[i] ?? 0),
  }));
  const exampleTotal = exampleRows.reduce((sum, row) => sum + row.amount, 0);

  const groups = ([1, 2, 3] as const).map((level) => ({
    level,
    label: levelName[level],
    short: shortLevel[level],
    percent: commissionRates[level - 1] ?? 0,
    members: team.filter((m) => m.level === level),
  }));
  const activeGroup = groups.find((g) => g.level === levelTab) ?? groups[0]!;

  const stats = [
    { l: "Invited", v: team.length },
    { l: "Active", v: team.filter((t) => t.status === "Active").length },
    { l: "Pending", v: team.filter((t) => t.status === "Pending").length },
    { l: "Your VIP", v: vip },
  ];
  const copy = async () => {
    await navigator.clipboard.writeText(link);
    toast.success("Referral link copied");
  };
  const share = async () => {
    if (navigator.share)
      await navigator.share({ title: "CAS", url: link }).catch(() => {});
    else copy();
  };

  return (
    <div>
      <PageHeader
        title="My Team"
        subtitle="Invite friends. Build your chain."
      />

      <section className="mt-4 mx-5 min-w-0 overflow-hidden rounded-3xl bg-primary text-primary-foreground shadow-card">
        <div className="relative">
          <img
            src={heroFriends}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover opacity-20"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-primary via-primary/95 to-primary/70" />
          <div className="relative grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:p-6">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary-foreground/70">
                Referral team
              </p>
              <h2 className="mt-2 max-w-md text-3xl font-extrabold leading-[1.05] tracking-tight text-balance sm:text-4xl">
                Invite friends.
                <br className="hidden sm:block" /> Earn every day.
              </h2>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-primary-foreground/80">
                A one-time bonus when a direct invite activates a package, plus
                daily commission from your A / B / C chain.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="rounded-full bg-background/15 px-3 py-1 text-xs font-bold">
                  VIP {vip}
                </span>
                <span className="rounded-full bg-background/15 px-3 py-1 text-xs font-bold">
                  {team.length} invites
                </span>
                <span className="rounded-full bg-background/15 px-3 py-1 text-xs font-bold tabular-nums">
                  {etb(teamCommission)} total claimed
                </span>
                <span className="rounded-full bg-background/15 px-3 py-1 text-xs font-bold tabular-nums">
                  {etb(teamToday)} earned today
                </span>
              </div>
            </div>

            <div className="w-full min-w-0 self-start rounded-2xl bg-background p-3 text-primary shadow-xl shadow-primary-foreground/10 sm:p-4">
              <p className="text-xs text-muted-foreground">Your invite code</p>
              <p className="text-lg font-extrabold tracking-tight">
                {myCode || "—"}
              </p>
              <div className="mt-2 flex min-w-0 items-center gap-2 overflow-hidden rounded-xl bg-muted p-2">
                <span className="min-w-0 flex-1 truncate text-xs">{link}</span>
                <button
                  onClick={copy}
                  aria-label="Copy referral link"
                  className="press flex shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-bold text-primary-foreground transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${msg}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="press flex items-center justify-center gap-1.5 rounded-xl bg-secondary py-2.5 text-xs font-bold transition hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Send className="h-3.5 w-3.5" />
                  Telegram
                </a>
                <a
                  href={`https://wa.me/?text=${msg}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="press flex items-center justify-center gap-1.5 rounded-xl bg-secondary py-2.5 text-xs font-bold transition hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
              </div>
              <button
                onClick={share}
                className="press mt-2 w-full rounded-xl bg-accent py-3 text-sm font-extrabold text-accent-foreground transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Invite Friends
              </button>
            </div>
          </div>

          <div className="relative grid grid-cols-4 border-t border-primary-foreground/15 bg-primary-foreground/5">
            {stats.map(({ l, v }) => (
              <div key={l} className="min-w-0 px-2 py-3 text-center sm:px-4">
                <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-primary-foreground/60">
                  {l}
                </p>
                <p className="mt-0.5 text-base font-extrabold tabular-nums sm:text-xl">
                  {v}
                </p>
              </div>
            ))}
          </div>

          <div className="relative flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-primary-foreground/15 bg-primary-foreground/5 px-4 py-3 sm:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-primary-foreground/60">
              Total team deposit
            </p>
            <p className="text-lg font-extrabold tabular-nums text-accent">
              {etb(teamDeposit)}
            </p>
          </div>
        </div>
      </section>

      <Section title="Team commission">
        <div className="rounded-2xl bg-card p-4 shadow-card sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-muted-foreground">
                Available to claim
              </p>
              <p className="mt-1 text-3xl font-extrabold tracking-tight text-primary tabular-nums">
                {etb(teamDue)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {etb(teamCommission)} claimed so far · {etb(teamToday)} earned
                today
              </p>
            </div>
            <button
              type="button"
              onClick={() => void claimCommission()}
              disabled={claimingCommission || teamDue <= 0}
              className="press flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-accent px-6 text-sm font-extrabold text-accent-foreground transition hover:bg-accent/90 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground"
            >
              {claimingCommission ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Wallet className="h-4 w-4" />
              )}
              {claimingCommission
                ? "Claiming..."
                : teamDue > 0
                  ? `Claim ${etb(teamDue)}`
                  : "Nothing to claim"}
            </button>
          </div>
          <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
            <Users className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Your A / B / C share is earned when a team member claims daily
            income. Tap Claim to move it into your wallet — nothing is added
            automatically.
          </p>
        </div>
      </Section>

      <Section title="Monthly salary">
        <div className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="p-4 sm:p-5">
            {salary ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Your position
                    </p>
                    <p className="mt-1 text-2xl font-extrabold tracking-tight text-primary">
                      {salary.position_name || "Not qualified yet"}
                    </p>
                    <p className="mt-1 text-3xl font-extrabold tabular-nums text-primary">
                      {etb(Number(salary.amount) || 0)}
                      <span className="text-xs font-semibold text-muted-foreground">
                        {" "}
                        / month
                      </span>
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-success/15 px-2.5 py-1 text-[11px] font-bold text-success">
                    Auto-credited
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  {[
                    {
                      l: "Direct active (A)",
                      v: Number(salary.direct_active) || 0,
                    },
                    {
                      l: "Subordinate (B + C)",
                      v: Number(salary.subordinate_active) || 0,
                    },
                    { l: "Total active", v: Number(salary.total_active) || 0 },
                  ].map(({ l, v }) => (
                    <div
                      key={l}
                      className="rounded-xl bg-muted/60 px-2 py-2.5 text-center"
                    >
                      <p className="text-[10px] font-semibold uppercase leading-tight tracking-wide text-muted-foreground">
                        {l}
                      </p>
                      <p className="mt-1 text-lg font-extrabold tabular-nums text-primary">
                        {v}
                      </p>
                    </div>
                  ))}
                </div>

                <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
                  <Wallet className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {salary.already_credited
                    ? `${salary.period} salary of ${etb(Number(salary.credited_amount) || 0)} is already in your wallet - available to withdraw.`
                    : salary.credited
                      ? `This month's salary (${etb(Number(salary.credited_amount) || 0)}) was just added to your wallet.`
                      : "Credited automatically once each month when your active team reaches a position - no claim needed. Once credited it is immediately available to withdraw."}
                </p>
              </>
            ) : (
              <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
                {monthlySalaryQuery.isLoading
                  ? "Checking your active team..."
                  : "Monthly salary status is not available yet."}
              </p>
            )}

            <div className="mt-4 overflow-x-auto rounded-xl border border-muted">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="bg-primary text-primary-foreground">
                  <tr>
                    <th className="px-3 py-2 font-bold">No.</th>
                    <th className="px-3 py-2 font-bold">Position</th>
                    <th className="px-3 py-2 text-center font-bold">Level A</th>
                    <th className="px-3 py-2 text-center font-bold">
                      Level B + C
                    </th>
                    <th className="px-3 py-2 text-center font-bold">
                      Total active
                    </th>
                    <th className="px-3 py-2 text-right font-bold">
                      Monthly salary
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-muted">
                  {MONTHLY_SALARY_RANKS.map((r) => (
                    <tr
                      key={r.rank}
                      className={
                        r.rank === salaryRank
                          ? "bg-accent/15 font-bold"
                          : undefined
                      }
                    >
                      <td className="px-3 py-2 tabular-nums">{r.rank}</td>
                      <td className="px-3 py-2">{r.position}</td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {r.direct > 0 ? r.direct : "-"}
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {r.subordinate > 0 ? r.subordinate : "-"}
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {r.total}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {etb(r.salary)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              Only team members with an active package count. The highest
              qualified position pays once per calendar month.
            </p>
          </div>
        </div>
      </Section>

      <Section title="How the chain pays">
        <div className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <div className="border-b p-4 sm:border-b-0 sm:border-r sm:border-muted">
              <p className="text-xs font-semibold text-muted-foreground">
                Daily rates
              </p>
              <div className="mt-3 space-y-3">
                {groups.map((g) => (
                  <div key={g.level} className="flex items-center gap-3">
                    <span className="w-16 shrink-0 text-xs font-bold">
                      {g.short}
                    </span>
                    <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-accent transition-all"
                        style={{ width: `${g.percent * 10}%` }}
                      />
                    </div>
                    <span className="w-10 shrink-0 text-right text-sm font-extrabold tabular-nums text-primary">
                      {g.percent}%
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-muted p-3">
                <div>
                  <p className="text-xs text-muted-foreground">
                    Recruitment earned
                  </p>
                  <p className="text-lg font-extrabold tabular-nums text-primary">
                    {etb(recruitmentBonus)}
                  </p>
                </div>
                <span className="shrink-0 rounded-lg bg-background px-2 py-1 text-[11px] font-bold tabular-nums">
                  200 / 500 / 1,000 / 1,500 ETB
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                Fixed by package price, paid once when your direct invite's
                deposit and package are approved.
              </p>
            </div>

            <div className="bg-muted/30 p-4">
              <p className="text-xs font-semibold text-muted-foreground">
                Example · {etb(3000)} claimed per person daily
              </p>
              <div className="mt-3 space-y-1.5">
                {exampleRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="min-w-0 truncate text-muted-foreground">
                      {row.label}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums text-primary">
                      +{etb(row.amount)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-muted pt-3">
                <span className="text-sm font-bold">Total per day</span>
                <span className="text-xl font-extrabold tabular-nums text-primary">
                  {etb(exampleTotal)}
                </span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-muted bg-muted/30 px-4 py-3 text-[11px] text-muted-foreground">
            <span className="rounded-full bg-card px-2 py-1">
              {rewardRules.packageDurationDays} claim days per package
            </span>
            <span className="rounded-full bg-card px-2 py-1">
              Paid on real claims only
            </span>
            <span className="rounded-full bg-card px-2 py-1">
              Claim from this page
            </span>
          </div>
        </div>
      </Section>

      <Section
        title="Your team tree"
        action={
          <span className="text-xs font-semibold text-muted-foreground">
            {team.length} members
          </span>
        }
      >
        <div className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-muted p-3">
            {groups.map((g) => (
              <button
                key={g.level}
                onClick={() => setLevelTab(g.level)}
                aria-pressed={levelTab === g.level}
                className={`press flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${levelTab === g.level ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:bg-muted"}`}
              >
                {g.short}{" "}
                <span
                  className={`tabular-nums ${levelTab === g.level ? "opacity-75" : "opacity-60"}`}
                >
                  {g.members.length}
                </span>
              </button>
            ))}
          </div>

          <div className="grid lg:grid-cols-[200px_minmax(0,1fr)]">
            <div className="border-b border-muted p-4 lg:border-b-0 lg:border-r">
              <p className="font-bold">{activeGroup.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {activeGroup.percent}% of daily income
              </p>
              <p className="mt-4 text-2xl font-extrabold tabular-nums text-primary">
                {activeGroup.percent}%
                <span className="text-sm font-semibold text-muted-foreground">
                  {" "}
                  of what they claim
                </span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                from {activeGroup.members.length} member
                {activeGroup.members.length === 1 ? "" : "s"}
              </p>
              <div className="mt-4 flex items-center gap-1.5 rounded-xl bg-muted px-3 py-2 text-[11px] text-muted-foreground">
                <Users className="h-3.5 w-3.5 shrink-0" />
                Each package pays commission for up to{" "}
                {rewardRules.packageDurationDays} claim days.
              </div>
            </div>

            <div className="divide-y">
              {activeGroup.members.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {loading
                    ? "Loading your team…"
                    : loadError
                      ? "Team data is temporarily unavailable. Please refresh."
                      : "No members at this level yet."}
                </p>
              ) : (
                activeGroup.members.map((m) => (
                  <div
                    key={m.name}
                    className="flex items-center gap-3 p-4 transition hover:bg-muted/40"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-secondary">
                      <img
                        src={avatarIcon}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{m.name}</p>
                      <p className="text-xs text-muted-foreground">
                        VIP {m.vip} ·{" "}
                        <span className="tabular-nums">
                          {etb(m.dailyIncome)}/day
                        </span>{" "}
                        · {fmtDate(m.joined)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {memberNote(m)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${m.status === "Active" ? "bg-success/15 text-success" : "bg-warning/20 text-primary"}`}
                      >
                        {m.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}
