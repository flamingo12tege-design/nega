import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bell, ChevronRight, Download, ExternalLink, RotateCcw } from "lucide-react";
import avatarIcon from "@/assets/avatar.webp";
import casLogo from "@/assets/cas_logo.webp";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/store";
import { Logo } from "@/components/cas/Logo";
import { Section } from "@/components/cas/AppShell";
import { ProductCard } from "@/components/cas/ProductCard";
import {
  About3DIcon,
  Gift3DIcon,
  Invite3DIcon,
  News3DIcon,
  Support3DIcon,
  Wheel3DIcon,
} from "@/components/cas/QuickIcons3D";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CAS — Make Your Home Better" },
      {
        name: "description",
        content:
          "CAS helps Ethiopian homes earn daily income with quality appliance packages — 4.6% daily return, ETB 50 welcome bonus and referral rewards. Join us on Telegram.",
      },
      { property: "og:title", content: "CAS — Make Your Home Better" },
      {
        property: "og:description",
        content:
          "CAS helps Ethiopian homes earn daily income with quality appliance packages — 4.6% daily return, ETB 50 welcome bonus and referral rewards. Join us on Telegram.",
      },
    ],
  }),
  component: Home,
});

const quick = [
  { to: "/news", label: "News", Icon: News3DIcon },
  { to: "/gifts", label: "Gifts", Icon: Gift3DIcon },
  { to: "/lucky-wheel", label: "Lucky Wheel", Icon: Wheel3DIcon },
  { to: "/about", label: "About", Icon: About3DIcon },
  { to: "/team", label: "Invite", Icon: Invite3DIcon },
  { to: "/support", label: "Support", Icon: Support3DIcon },
] as const;

function Home() {
  const packages = useStore((s) => s.packages);
  const [memberId, setMemberId] = useState("CAS Member");

  useEffect(() => {
    const loadProfile = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;
      if (!userId) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("member_id")
        .eq("id", userId)
        .maybeSingle();
      if (profile?.member_id) setMemberId(profile.member_id);
    };
    void loadProfile();
  }, []);

  return (
    <div>
      <header className="flex items-center justify-between gap-3 px-5 pb-4 pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <Logo className="h-10 lg:hidden" />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Welcome back</p>
            <p className="truncate font-extrabold">Hello, {memberId}!</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/notifications"
            aria-label="Notifications"
            className="press relative grid h-10 w-10 place-items-center rounded-full bg-card shadow-card"
          >
            <Bell className="h-5 w-5" />
          </Link>
          <Link
            to="/profile"
            aria-label="Profile"
            className="grid h-10 w-10 place-items-center rounded-full bg-card shadow-card"
          >
            <img src={avatarIcon} alt="" className="h-8 w-8 rounded-full object-cover" />
          </Link>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 px-5">
        <Link
          to="/recharge"
          className="press flex items-center gap-3 rounded-[26px] bg-gradient-to-br from-[#4338ca] to-[#6d28d9] p-5 text-white shadow-lift"
        >
          <RotateCcw className="h-8 w-8 shrink-0" strokeWidth={2.25} />
          <div className="min-w-0 flex-1">
            <p className="text-lg font-extrabold leading-tight">Recharge</p>
            <p className="text-xs text-white/70">Top up your wallet</p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 opacity-80" />
        </Link>
        <Link
          to="/withdraw"
          className="press flex items-center gap-3 rounded-[26px] bg-gradient-to-br from-[#fb923c] to-[#ea580c] p-5 text-white shadow-lift"
        >
          <ExternalLink className="h-8 w-8 shrink-0" strokeWidth={2.25} />
          <div className="min-w-0 flex-1">
            <p className="text-lg font-extrabold leading-tight">Withdraw</p>
            <p className="text-xs text-white/70">Get your earnings</p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 opacity-80" />
        </Link>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 px-5">
        {quick.map(({ to, label, Icon }) => (
          <Link
            key={label}
            to={to}
            className="press flex flex-col items-center justify-center gap-2 rounded-[26px] bg-card p-4 shadow-card"
          >
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-white to-[#f1f0ff] shadow-sm">
              <Icon className="h-10 w-10" />
            </span>
            <span className="text-center text-sm font-extrabold leading-tight">
              {label}
            </span>
          </Link>
        ))}
      </div>

      <div className="mx-5 mt-4 flex items-center gap-4 overflow-hidden rounded-[26px] bg-gradient-to-r from-[#fff3dc] to-[#ffe2c2] p-4 shadow-card">
        <div className="relative h-24 w-16 shrink-0 -rotate-6 rounded-xl border-4 border-[#1f1b3a] bg-white shadow-lg">
          <img
            src={casLogo}
            alt="CAS"
            className="absolute inset-x-0 top-7 mx-auto h-7 w-12 object-contain"
          />
          <span className="absolute -bottom-3 -right-3 grid h-8 w-8 place-items-center rounded-full bg-[#4338ca] text-white shadow">
            <Download className="h-4 w-4" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-extrabold leading-tight">Get the CAS App</p>
          <p className="text-xs text-muted-foreground">Invest smarter, anywhere</p>
        </div>
        <a
          href="/base.apk"
          download
          className="press flex shrink-0 items-center gap-1.5 rounded-full bg-[#4338ca] px-4 py-3 text-xs font-extrabold text-white shadow"
        >
          Download <Download className="h-4 w-4" />
        </a>
      </div>

      <Section
        title="Featured Appliances"
        action={
          <Link to="/appliances" className="text-sm font-bold text-accent">
            See all
          </Link>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {packages.slice(0, 4).map((a) => (
            <ProductCard key={a.id} a={a} />
          ))}
        </div>
      </Section>
    </div>
  );
}
