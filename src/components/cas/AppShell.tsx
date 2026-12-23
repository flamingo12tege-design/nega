import { Link, useRouterState } from "@tanstack/react-router";
import {
  ChevronLeft,
  Home,
  LayoutGrid,
  Users,
  ListChecks,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { etb } from "@/lib/format";
import {
  queryKeys,
  useMonthlySalaryStatus,
  useSessionUser,
} from "@/lib/queries";
import { walletQueryKey } from "@/lib/use-supabase-wallet";
import { useFreeTaskClaimable } from "@/lib/use-free-task";
import { Logo } from "./Logo";

const nav = [
  { to: "/", label: "Home", icon: Home },
  { to: "/appliances", label: "VIP", icon: LayoutGrid },
  { to: "/team", label: "Team", icon: Users },
  { to: "/tasks", label: "Tasks", icon: ListChecks },
  { to: "/profile", label: "Profile", icon: UserRound },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const bare =
    path.startsWith("/login") ||
    path.startsWith("/register") ||
    path.startsWith("/forgot-password") ||
    path.startsWith("/admin") ||
    path.startsWith("/casadmin") ||
    // Result screens are full-page confirmations: no shell, no bottom nav.
    path.startsWith("/recharge/success") ||
    path.startsWith("/withdraw/success") ||
    // The payment step is a focused task: keep it free of navigation.
    path.startsWith("/recharge/payment");
  if (bare) return <>{children}</>;
  const active = (to: string) =>
    to === "/" ? path === "/" : path.startsWith(to);
  // Product details replace the tab bar with a single sticky Buy action.
  const isProductDetail = /^\/appliances\/[^/]+$/.test(path);

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-sidebar p-6 text-sidebar-foreground lg:flex">
        <div className="rounded-2xl bg-background p-3">
          <Logo className="h-10 mx-auto" />
        </div>
        <nav className="mt-8 flex flex-col gap-1">
          {nav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-200 ${
                active(to)
                  ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
                  : "text-sidebar-foreground/85 hover:translate-x-1 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              }`}
            >
              <Icon className="h-5 w-5" /> {label}
            </Link>
          ))}
        </nav>
      </aside>
      <main key={path} className="fade mx-auto w-full max-w-5xl pb-28 lg:pb-10">
        {children}
      </main>
      {!isProductDetail && <BottomNav active={active} />}
      {!bare && <MonthlySalaryAutoCredit />}
    </div>
  );
}

/**
 * Automatically credits this month's CAS monthly salary when the signed-in
 * member qualifies (see MONTHLY_SALARY.sql) and refreshes their wallet.
 */
function MonthlySalaryAutoCredit() {
  const { userId } = useSessionUser();
  const queryClient = useQueryClient();
  const status = useMonthlySalaryStatus(userId);
  const notified = useRef<string | null>(null);

  useEffect(() => {
    const data = status.data;
    if (!userId || !data?.credited) return;
    const key = `${data.period}:${data.credited_amount}`;
    if (notified.current === key) return;
    notified.current = key;
    toast.success(
      `Monthly salary credited: ${etb(Number(data.credited_amount) || 0)}`,
      {
        description: `${data.credited_position ?? data.position_name ?? "Team"} salary added to your wallet.`,
      },
    );
    void queryClient.invalidateQueries({ queryKey: walletQueryKey });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.profile(userId),
    });
  }, [status.data, userId, queryClient]);

  return null;
}

function BottomNav({ active }: { active: (to: string) => boolean }) {
  const freeTaskClaimable = useFreeTaskClaimable();

  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-10px_30px_-24px_rgba(11,40,85,0.45)] backdrop-blur-xl lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-5 px-1.5 pb-1 pt-2">
        {nav.map(({ to, label, icon: Icon }) => {
          const on = active(to);
          const showDot = freeTaskClaimable && to === "/tasks";
          return (
            <Link
              key={to}
              to={to}
              aria-current={on ? "page" : undefined}
              className="group flex flex-col items-center gap-1.5 rounded-xl py-0.5 transition-transform duration-200 active:scale-95"
            >
              <span
                className={`relative grid h-9 w-[52px] place-items-center rounded-full transition-all duration-300 ${
                  on
                    ? "bg-accent text-accent-foreground shadow-[0_8px_18px_-10px_rgba(255,148,24,0.9)]"
                    : "text-muted-foreground group-hover:bg-secondary"
                }`}
              >
                <Icon
                  className="h-[21px] w-[21px]"
                  strokeWidth={on ? 2.4 : 1.9}
                />
                {showDot && (
                  <span className="absolute right-1.5 top-0.5 h-2.5 w-2.5 rounded-full bg-destructive ring-2 ring-card">
                    <span className="sr-only">Free task available</span>
                  </span>
                )}
              </span>
              <span
                className={`text-[11px] font-bold leading-none tracking-tight ${
                  on ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function PageHeader({
  title,
  subtitle,
  back,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
}) {
  return (
    <header className="bg-primary px-5 pb-8 pt-6 text-primary-foreground lg:rounded-b-3xl">
      {back && (
        <button
          type="button"
          onClick={() => history.back()}
          aria-label="Go back"
          className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-primary-foreground ring-1 ring-white/10 transition-colors hover:bg-white/15"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}
      <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-sm opacity-75">{subtitle}</p>}
    </header>
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-8 px-5">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="text-xl font-extrabold tracking-tight text-primary">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
