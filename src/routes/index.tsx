import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type UIEvent } from "react";
import { Bell, Download, Send, RotateCw, Gift } from "lucide-react";
import {
  RechargeTileIcon,
  WithdrawTileIcon,
} from "@/components/cas/MoneyIcons";
import {
  AboutIcon,
  GiftsIcon,
  InviteIcon,
  LuckyWheelIcon,
  NewsIcon,
  SupportIcon,
} from "@/components/cas/DashboardIcons";
import casLogo from "@/assets/cas_logo.webp";
import { heroSlides } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/store";
import { Logo } from "@/components/cas/Logo";
import { Section } from "@/components/cas/AppShell";
import { ProductCard } from "@/components/cas/ProductCard";
import { etb } from "@/lib/format";

const activities = [
  {
    label: "1300 ETB deposited",
    value: "+251987****89",
    icon: "deposit" as const,
  },
  {
    label: "won 50 ETB by spin",
    value: "+251911****45",
    icon: "spin" as const,
  },
  {
    label: "purchased Electric Kettle",
    value: "1300 ETB",
    icon: "package" as const,
  },
  {
    label: "1300 ETB deposited",
    value: "+251945****12",
    icon: "deposit" as const,
  },
  {
    label: "won 20 ETB by spin",
    value: "+251987****89",
    icon: "spin" as const,
  },
  {
    label: "purchased Steam Iron",
    value: "4200 ETB",
    icon: "package" as const,
  },
  {
    label: "1300 ETB deposited",
    value: "+251911****45",
    icon: "deposit" as const,
  },
  {
    label: "won 50 ETB by spin",
    value: "+251945****12",
    icon: "spin" as const,
  },
  {
    label: "purchased Blender",
    value: "12500 ETB",
    icon: "package" as const,
  },
  {
    label: "1300 ETB deposited",
    value: "+251970****67",
    icon: "deposit" as const,
  },
] as const;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CAS — Make Your Home Better" },
      {
        name: "description",
        content:
          "CAS helps Ethiopian homes earn daily income with quality appliance packages — 4.6% daily return and referral rewards. Join us on Telegram.",
      },
      { property: "og:title", content: "CAS — Make Your Home Better" },
      {
        property: "og:description",
        content:
          "CAS helps Ethiopian homes earn daily income with quality appliance packages — 4.6% daily return and referral rewards. Join us on Telegram.",
      },
    ],
  }),
  component: Home,
});

function Hero() {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const autoScrollUntil = useRef(0);
  useEffect(() => {
    const t = setInterval(
      () => setI((v) => (v + 1) % heroSlides.length),
      10_000,
    );
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    autoScrollUntil.current = Date.now() + 700;
    el.scrollTo({ left: el.clientWidth * i, behavior: "smooth" });
  }, [i]);
  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    if (Date.now() < autoScrollUntil.current) return;
    const el = e.currentTarget;
    const n = Math.round(el.scrollLeft / el.clientWidth);
    if (n !== i) setI(n);
  };
  return (
    <div className="relative px-5">
      <div
        ref={ref}
        onPointerDown={() => {
          autoScrollUntil.current = 0;
        }}
        onScroll={handleScroll}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-[26px] shadow-lift"
      >
        {heroSlides.map((s, idx) => (
          <div
            key={s.title}
            className="relative aspect-[16/9] w-full shrink-0 snap-center sm:aspect-[3/1]"
          >
            <img
              src={s.image}
              alt=""
              width={1280}
              height={720}
              loading={idx === 0 ? "eager" : "lazy"}
              className="absolute inset-0 h-full w-full object-cover object-[center_45%]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#102B4C]/95 via-[#102B4C]/45 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6">
              <h2 className="max-w-sm text-lg font-extrabold leading-tight text-white sm:text-2xl">
                {s.title}
              </h2>
              <p className="mt-1 line-clamp-2 max-w-sm text-xs leading-snug text-white/85 sm:text-sm">
                {s.subtitle}
              </p>
              <Link
                to={s.to}
                className="press mt-3 inline-flex items-center rounded-full bg-[#FF9418] px-4 py-2 text-xs font-extrabold text-[#102B4C] shadow-card transition-transform active:scale-95"
              >
                {s.cta}
              </Link>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-center gap-1.5" aria-hidden="true">
        {heroSlides.map((_, idx) => (
          <button
            key={idx}
            aria-label={`Slide ${idx + 1}`}
            onClick={() => setI(idx)}
            className={`h-1.5 rounded-full transition-all duration-300 ${
              i === idx ? "w-6 bg-[#FF9418]" : "w-1.5 bg-[#102B4C]/20"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

function Home() {
  const packages = useStore((s) => s.packages);
  const [memberId, setMemberId] = useState("CAS Member");
  const [activityIndex, setActivityIndex] = useState(0);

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

  useEffect(() => {
    const timer: ReturnType<typeof setTimeout> = setInterval(() => {
      setActivityIndex((i) => (i + 1) % activities.length);
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const quick = [
    { to: "/news", label: "News", Icon: NewsIcon },
    { to: "/gifts", label: "Gifts", Icon: GiftsIcon },
    { to: "/lucky-wheel", label: "Lucky Wheel", Icon: LuckyWheelIcon },
    { to: "/about", label: "About", Icon: AboutIcon },
    { to: "/team", label: "Invite", Icon: InviteIcon },
    { to: "/support", label: "Support", Icon: SupportIcon },
  ] as const;

  return (
    <div>
      <div className="px-5 pt-2">
        <div className="relative px-4">
          <div className="relative h-10 overflow-hidden rounded-xl bg-card p-4 shadow-card border border-border">
            {activities.map((a, idx) => (
              <div
                key={a.label}
                className={`absolute inset-0 flex items-center gap-3 transition-all duration-500 ${
                  activityIndex === idx
                    ? "opacity-100 translate-x-0"
                    : "opacity-0 translate-x-[-100%]"
                }`}
              >
                <span
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                    a.icon === "deposit"
                      ? "bg-success/15 text-success"
                      : a.icon === "spin"
                        ? "bg-warning/20 text-primary"
                        : "bg-accent/20 text-primary"
                  }`}
                >
                  {a.icon === "deposit" ? (
                    <Send className="h-5 w-5" />
                  ) : a.icon === "spin" ? (
                    <RotateCw className="h-5 w-5" />
                  ) : (
                    <Gift className="h-5 w-5" />
                  )}
                </span>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-primary">
                  {a.label}
                </span>
                <span className="text-sm font-extrabold text-accent">
                  {a.value}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-center gap-1.5">
            {activities.map((_, idx) => (
              <button
                key={idx}
                aria-label={`Activity ${idx + 1}`}
                onClick={() => setActivityIndex(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  activityIndex === idx
                    ? "w-6 bg-[#FF9418]"
                    : "w-1.5 bg-[#102B4C]/20"
                }`}
              />
            ))}
          </div>
        </div>
      </div>
      <Hero />

      <div className="mt-5 grid grid-cols-2 gap-3 px-5">
        <Link
          to="/recharge"
          className="press flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl bg-primary text-base font-bold text-white shadow-card transition-transform duration-200 active:scale-[0.98]"
        >
          <RechargeTileIcon className="h-8 w-8 shrink-0" />
          Recharge
        </Link>
        <Link
          to="/withdraw"
          className="press flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl bg-[#FF9418] text-base font-bold text-primary shadow-card transition-transform duration-200 active:scale-[0.98]"
        >
          <WithdrawTileIcon className="h-8 w-8 shrink-0" />
          Withdraw
        </Link>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-x-3 gap-y-4 px-5 sm:grid-cols-6">
        {quick.map(({ to, label, Icon }) => (
          <Link
            key={label}
            to={to}
            className="press flex flex-col items-center gap-2"
          >
            <span className="grid h-14 w-14 place-items-center rounded-[20px] border border-border bg-card shadow-card">
              <Icon className="h-8 w-8" />
            </span>
            <span className="text-center text-[11px] font-bold leading-tight text-primary">
              {label}
            </span>
          </Link>
        ))}
      </div>

      <div className="mx-5 mt-5 flex items-center gap-3 overflow-hidden rounded-[24px] border border-[#F0D9B5] bg-[#FFF6E8] p-4 shadow-card">
        <div className="relative h-24 w-16 shrink-0 -rotate-6 rounded-[14px] border-[3px] border-primary bg-white shadow-card">
          <span className="absolute inset-x-2 top-2 h-1.5 rounded-full bg-primary/25" />
          <img
            src={casLogo}
            alt="CAS"
            className="absolute inset-x-2 top-8 mx-auto h-6 w-auto object-contain"
          />
          <span className="absolute inset-x-2 bottom-2 h-2 rounded-full bg-[#FF9418]/35" />
          <span className="absolute -bottom-2 -right-2 grid h-8 w-8 place-items-center rounded-full bg-primary text-white shadow-card">
            <Download className="h-4 w-4" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-extrabold leading-tight text-primary">
            Get the CAS App
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Invest smarter, anywhere
          </p>
        </div>
        <a
          href="/base.apk"
          download
          className="press flex shrink-0 items-center gap-1.5 rounded-2xl bg-primary px-3.5 py-3 text-xs font-extrabold text-white shadow-card transition-transform active:scale-95"
        >
          <Download className="h-3.5 w-3.5" /> Download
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
