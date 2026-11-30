import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type UIEvent } from "react";
import { Bell, Download } from "lucide-react";
import { RechargeTileIcon, WithdrawTileIcon } from "@/components/cas/MoneyIcons";
import supportIcon from "@/assets/support.webp";
import luckyWheelIcon from "@/assets/lucky-wheel.webp";
import avatarIcon from "@/assets/avatar.webp";
import giftIcon from "@/assets/gift.webp";
import downloadIcon from "@/assets/download.webp";
import newsIcon from "@/assets/news.webp";
import aboutIcon from "@/assets/about.webp";
import inviteIcon from "@/assets/invite.webp";
import casLogo from "@/assets/cas_logo.webp";
import { heroSlides } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/store";
import { Logo } from "@/components/cas/Logo";
import { Section } from "@/components/cas/AppShell";
import { ProductCard } from "@/components/cas/ProductCard";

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
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-3xl shadow-lift"
      >
        {heroSlides.map((s, idx) => (
          <div
            key={s.title}
            className="relative aspect-[2/1] w-full shrink-0 snap-center sm:aspect-[3/1]"
          >
            <img
              src={s.image}
              alt=""
              width={1280}
              height={720}
              loading={idx === 0 ? "eager" : "lazy"}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="hero-scrim absolute inset-0" />
            <div className="absolute inset-x-0 bottom-0 p-4 text-primary-foreground sm:p-6">
              <h2 className="text-base font-extrabold leading-tight sm:text-3xl">
                {s.title}
              </h2>
              <p className="mt-1 hidden max-w-md text-sm opacity-90 sm:block">
                {s.subtitle}
              </p>
              <Link
                to={s.to}
                className="press mt-2 inline-block rounded-full bg-accent px-4 py-1.5 text-xs font-bold text-accent-foreground"
              >
                {s.cta}
              </Link>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-center gap-1.5">
        {heroSlides.map((_, idx) => (
          <button
            key={idx}
            aria-label={`Slide ${idx + 1}`}
            onClick={() => setI(idx)}
            className={`h-1.5 rounded-full transition-all ${i === idx ? "w-6 bg-accent" : "w-1.5 bg-border"}`}
          />
        ))}
      </div>
    </div>
  );
}

function Home() {
  const packages = useStore((s) => s.packages);
  const [memberId, setMemberId] = useState("CAS Member");
  const quick = [
    { to: "/news", label: "News", image: newsIcon },
    { to: "/gifts", label: "Gifts", image: giftIcon },
    { to: "/lucky-wheel", label: "Lucky Wheel", image: luckyWheelIcon },
    { to: "/about", label: "About", image: aboutIcon },
    { to: "/team", label: "Invite", image: inviteIcon },
    { to: "/support", label: "Support", image: supportIcon },
  ] as const;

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
            <img
              src={avatarIcon}
              alt=""
              className="h-8 w-8 rounded-full object-cover"
            />
          </Link>
        </div>
      </header>

      <Hero />

      <div className="mt-5 grid grid-cols-2 gap-3 px-5">
        <Link
          to="/recharge"
          className="press flex items-center justify-center gap-2.5 rounded-full bg-[#0d2440] py-2.5 text-lg font-bold text-white shadow-card"
        >
          <RechargeTileIcon className="h-8 w-8 shrink-0" />
          Recharge
        </Link>
        <Link
          to="/withdraw"
          className="press flex items-center justify-center gap-2.5 rounded-full bg-[#f7930b] py-2.5 text-lg font-bold text-[#0d2440] shadow-card"
        >
          <WithdrawTileIcon className="h-8 w-8 shrink-0" />
          Withdraw
        </Link>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-x-3 gap-y-4 px-5 sm:grid-cols-6">
        {quick.map((item) => (
          <Link
            key={item.label}
            to={item.to}
            className="press flex flex-col items-center gap-2"
          >
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-card text-primary shadow-card">
              <img src={item.image} alt="" className="h-7 w-7 object-contain" />
            </span>
            <span className="text-center text-xs font-semibold leading-tight">
              {item.label}
            </span>
          </Link>
        ))}
        <a
          href="/base.apk"
          download
          className="press flex flex-col items-center gap-2"
        >
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary p-2 shadow-card">
            <img
              src={downloadIcon}
              alt=""
              className="h-full w-full object-contain"
            />
          </span>
          <span className="text-center text-xs font-semibold leading-tight">
            App
          </span>
        </a>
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
