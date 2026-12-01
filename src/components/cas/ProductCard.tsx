import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { type Appliance, rewardRules } from "@/lib/mock-data";
import { etb } from "@/lib/format";
import { useStore } from "@/lib/store";

export function ProductCard({ a }: { a: Appliance }) {
  const locked = useStore((s) => s.lockedIds.includes(a.id));
  return (
    <Link
      to="/appliances/$id"
      params={{ id: a.id }}
      className="press group flex h-full flex-col overflow-hidden rounded-[22px] border border-border bg-card shadow-card transition-transform duration-200 hover:-translate-y-0.5"
    >
      <div className="relative aspect-square overflow-hidden bg-surface p-3">
        <img
          src={a.image}
          alt={a.name}
          loading="lazy"
          decoding="async"
          width={816}
          height={816}
          className="h-full w-full object-contain transition-transform duration-500 group-hover:scale-[1.04]"
        />
        {locked && (
          <div className="absolute inset-0 grid place-items-center bg-primary/55 backdrop-blur-[2px]">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-primary shadow-card">
              <Lock className="h-5 w-5" />
            </span>
          </div>
        )}
        <span className="absolute left-2.5 top-2.5 z-10 rounded-full bg-primary px-2 py-1 text-[10px] font-extrabold text-primary-foreground shadow-sm">
          VIP {a.tier}
        </span>
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <h3 className="line-clamp-1 text-[15px] font-bold leading-tight text-primary">
          {a.name}
        </h3>
        <p className="mt-1 line-clamp-2 min-h-[2.1rem] text-xs leading-4 text-muted-foreground">
          {a.short}
        </p>
        <p className="mt-2.5 text-lg font-extrabold tracking-tight text-primary">
          {etb(a.price)}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] font-semibold text-muted-foreground">
          <span className="font-extrabold text-accent">
            {etb(Math.round(a.dailyPayout))}
          </span>
          daily · {rewardRules.packageDurationDays} days
        </p>

        {locked ? (
          <span className="mt-auto flex items-center justify-center gap-1 rounded-2xl bg-muted py-2.5 text-xs font-bold text-muted-foreground">
            <Lock className="h-3 w-3" /> Locked
          </span>
        ) : (
          <span className="mt-auto rounded-2xl bg-accent py-2.5 text-center text-xs font-extrabold text-accent-foreground">
            Buy Now
          </span>
        )}
      </div>
    </Link>
  );
}
