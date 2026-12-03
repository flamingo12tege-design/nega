import {
  createFileRoute,
  Link,
  notFound,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, Lock, WalletCards } from "lucide-react";
import { etb } from "@/lib/format";
import { rewardRules } from "@/lib/mock-data";
import {
  actions,
  getPackage,
  useStore,
  MAX_PURCHASES_PER_PACKAGE,
} from "@/lib/store";
import { PurchaseSuccessModal } from "@/components/cas/PurchaseSuccessModal";
import { supabase } from "@/lib/supabase";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/appliances/$id")({
  loader: ({ params }) => {
    const a = getPackage(params.id);
    if (!a) throw notFound();
    return a;
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.name ?? "Appliance"} — CAS` },
      {
        name: "description",
        content: loaderData?.short ?? "CAS appliance package",
      },
      {
        property: "og:title",
        content: `${loaderData?.name ?? "Appliance"} — CAS`,
      },
      {
        property: "og:description",
        content: loaderData?.short ?? "CAS appliance package",
      },
    ],
  }),
  component: Page,
});

const paymentMethod = "CBE";

function Page() {
  const a = Route.useLoaderData();
  const [successOpen, setSuccessOpen] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [insufficientOpen, setInsufficientOpen] = useState(false);
  const locked = useStore((s) => s.lockedIds.includes(a.id));
  const navigate = useNavigate();
  const [ownedCount, setOwnedCount] = useState(0);
  const limitReached = ownedCount >= MAX_PURCHASES_PER_PACKAGE;

  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;
      if (!userId) return;
      const { data } = await supabase
        .from("purchases")
        .select("id,package_id,status")
        .eq("user_id", userId)
        .eq("package_id", a.id);
      if (!active) return;
      setOwnedCount((data ?? []).filter((p) => p.status === "approved").length);
    };
    void load();
    return () => {
      active = false;
    };
  }, [a.id]);

  const purchase = async () => {
    if (purchasing) return;
    setPurchasing(true);

    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      toast.error("Please log in first");
      setPurchasing(false);
      return;
    }

    const { data: ownedData } = await supabase
      .from("purchases")
      .select("id,package_id,status")
      .eq("user_id", sessionData.session.user.id)
      .eq("package_id", a.id);
    const approvedCount = (ownedData ?? []).filter(
      (p) => p.status === "approved",
    ).length;
    if (approvedCount >= MAX_PURCHASES_PER_PACKAGE) {
      setPurchasing(false);
      toast.error(
        `You can only buy this package ${MAX_PURCHASES_PER_PACKAGE} times.`,
      );
      return;
    }

    const { error } = await supabase.rpc("purchase_package", {
      p_package_id: a.id,
    });
    setPurchasing(false);

    if (error) {
      if (
        error.message.includes("Insufficient balance") ||
        error.message.includes("insufficient balance")
      ) {
        setInsufficientOpen(true);
        return;
      }
      toast.error("Purchase failed", { description: error.message });
      return;
    }

    setSuccessOpen(true);
    setOwnedCount((count) => count + 1);
  };

  return (
    <div className="lg:grid lg:grid-cols-2 lg:gap-8 lg:p-8">
      <div className="relative bg-muted lg:overflow-hidden lg:rounded-3xl">
        <img
          src={a.image}
          alt={a.name}
          width={816}
          height={816}
          className="aspect-square w-full object-cover"
        />
        <Link
          to="/appliances"
          className="absolute left-4 top-4 rounded-full bg-background/90 px-3 py-1.5 text-sm font-semibold shadow-card"
        >
          ← Back
        </Link>
      </div>
      <div className="-mt-6 rounded-t-3xl bg-background p-5 lg:mt-0 lg:rounded-3xl lg:shadow-card">
        <span className="rounded-full bg-primary px-3 py-1 text-xs font-extrabold tracking-wide text-accent">
          VIP{a.tier}
        </span>
        <h1 className="mt-3 text-2xl font-extrabold">{a.name}</h1>
        <p className="mt-1 text-muted-foreground">{a.short}</p>
        <p className="mt-4 text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Investment
        </p>
        <p className="text-3xl font-extrabold text-primary">{etb(a.price)}</p>
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-primary p-3 text-primary-foreground">
          <div>
            <p className="text-[10px] uppercase tracking-wide text-primary-foreground/60">
              Daily return
            </p>
            <p className="mt-1 text-sm font-extrabold text-accent tabular-nums">
              {etb(Math.round(a.dailyPayout))}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-primary-foreground/60">
              Duration
            </p>
            <p className="mt-1 text-sm font-extrabold tabular-nums">
              {rewardRules.packageDurationDays} Days
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-primary-foreground/60">
              Total return
            </p>
            <p className="mt-1 text-sm font-extrabold text-accent tabular-nums">
              {etb(Math.round(a.dailyPayout * rewardRules.packageDurationDays))}
            </p>
          </div>
        </div>
        <p className="mt-2 text-[11px] font-bold text-primary">
          {rewardRules.dailyReturnPercent}% daily return ·{" "}
          {rewardRules.packageDurationDays}-day recycle
        </p>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Daily claims are required to earn each day's return.
        </p>
        <ul className="mt-4 space-y-2">
          {a.details.map((d) => (
            <li key={d} className="flex items-center gap-2 text-sm">
              <Check className="h-4 w-4 text-success" />
              {d}
            </li>
          ))}
        </ul>

        <p className="mt-6 text-center text-xs font-semibold text-muted-foreground">
          Package limit · {Math.min(ownedCount, MAX_PURCHASES_PER_PACKAGE)}/
          {MAX_PURCHASES_PER_PACKAGE}
        </p>

        {locked ? (
          <div className="mt-6 flex items-center gap-3 rounded-2xl bg-muted p-4">
            <Lock className="h-5 w-5 shrink-0 text-primary" />
            <div>
              <p className="font-bold">This package is locked</p>
              <p className="text-sm text-muted-foreground">
                It will open soon. Stay tuned for updates.
              </p>
            </div>
          </div>
        ) : limitReached ? (
          <div className="mt-6">
            <button
              type="button"
              disabled
              className="w-full cursor-not-allowed rounded-2xl bg-muted py-4 font-extrabold text-muted-foreground"
            >
              You can only buy this package {MAX_PURCHASES_PER_PACKAGE} times.
            </button>
            <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5" />
              Purchase limit reached
            </p>
          </div>
        ) : (
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-5 pb-safe pt-3 shadow-[0_-8px_24px_-18px_rgba(11,40,85,0.35)] backdrop-blur-lg lg:static lg:mt-6 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none">
            <button
              type="button"
              disabled={purchasing}
              onClick={purchase}
              className={`press w-full rounded-2xl py-4 font-extrabold transition-colors ${purchasing ? "cursor-not-allowed bg-muted text-muted-foreground" : "bg-accent text-accent-foreground hover:bg-accent/90"}`}
            >
              {purchasing ? "Processing..." : "Buy Now"}
            </button>
          </div>
        )}
      </div>
      <PurchaseSuccessModal
        open={successOpen}
        onOpenChange={setSuccessOpen}
        packageName={a.name}
        pointsLabel="Amount paid"
        pointsValue={etb(a.price)}
        footer={
          <>
            <Link
              to="/wallet"
              onClick={() => setSuccessOpen(false)}
              className="press rounded-xl border border-success py-3 text-center font-bold text-success"
            >
              Orders
            </Link>
            <Link
              to="/"
              onClick={() => setSuccessOpen(false)}
              className="press rounded-xl bg-success py-3 text-center font-bold text-success-foreground"
            >
              Home
            </Link>
          </>
        }
      />

      <Dialog open={insufficientOpen} onOpenChange={setInsufficientOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-[400px] gap-0 overflow-hidden rounded-[24px] border border-border bg-card p-5 shadow-[0_24px_60px_-24px_rgba(11,40,85,0.35)] duration-300 data-[state=open]:slide-in-from-bottom-2 data-[state=closed]:slide-out-to-bottom-2 sm:rounded-[24px] sm:p-6 [&>button]:right-4 [&>button]:top-4 [&>button]:grid [&>button]:h-10 [&>button]:w-10 [&>button]:place-items-center [&>button]:rounded-full [&>button]:bg-secondary/70 [&>button]:text-muted-foreground [&>button]:opacity-100 [&>button]:transition-colors [&>button]:hover:bg-muted [&>button]:hover:text-primary">
          <DialogHeader className="text-center">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-tint-orange ring-1 ring-accent/20">
              <WalletCards className="h-8 w-8 text-primary" strokeWidth={1.8} />
            </span>
            <DialogTitle className="mt-4 text-center text-[22px] font-extrabold leading-tight tracking-tight text-primary">
              Insufficient balance
            </DialogTitle>
            <DialogDescription className="mx-auto mt-2 max-w-[19rem] text-center text-sm leading-6 text-muted-foreground">
              Your wallet balance is below the amount needed for this package.
              Recharge to continue.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 rounded-2xl border border-border bg-secondary/60 px-4 py-3.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Amount needed
            </p>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-primary tabular-nums">
              {etb(a.price)}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setInsufficientOpen(false)}
              className="press min-h-[52px] rounded-2xl bg-secondary px-4 text-sm font-bold text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => navigate({ to: "/recharge" })}
              className="press min-h-[52px] rounded-2xl bg-accent px-4 text-sm font-extrabold text-accent-foreground shadow-sm transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              Recharge
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
