import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { normalizeEthiopianPhone } from "@/lib/phone";
import { actions } from "@/lib/store";
import { AuthLayout, PasswordField, PhoneField } from "@/components/cas/AuthUi";
import { supabase, phoneToEmail } from "@/lib/supabase";
import {
  consumeBannedNotice,
  verifyAccountProfile,
} from "@/lib/account-profile";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Log in — CAS" },
      {
        name: "description",
        content: "Log in to your CAS account with your phone number.",
      },
      { property: "og:title", content: "Log in — CAS" },
      {
        property: "og:description",
        content: "Log in to your CAS account with your phone number.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  const nav = useNavigate();
  const [phone, setPhone] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<{
    phone?: string | undefined;
    pw?: string | undefined;
  }>({});

  // A banned member is signed out by the session guard; explain why once here.
  useEffect(() => {
    if (consumeBannedNotice()) {
      toast.error("Account suspended", {
        description:
          "This account has been banned, so you were signed out. Contact support if you think this is a mistake.",
      });
    }
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = normalizeEthiopianPhone(phone);
    const next = {
      phone: n
        ? undefined
        : "Enter a valid Ethiopian number (09…, 07… or +251…)",
      pw: pw.length >= 8 ? undefined : "Password must be at least 8 characters",
    };
    setErr(next);
    if (next.phone || next.pw) return;

    const { data, error } = await supabase.auth.signInWithPassword({
      email: phoneToEmail(n!),
      password: pw,
    });

    if (error) {
      toast.error("Login failed", { description: error.message });
      return;
    }

    if (data.user) {
      const status = await verifyAccountProfile(data.user.id);
      if (status === "banned") {
        toast.error("Account suspended", {
          description:
            "This account has been banned. Contact support if you think this is a mistake.",
        });
        return;
      }
      if (status === "missing") {
        toast.error("This account no longer exists", {
          description: "Contact support if you believe this is a mistake.",
        });
        return;
      }
    }

    actions.setLoggedIn(true);
    toast.success("Welcome back!");
    // Root auth guard redirects to "/" once the session state is observed.
  };
  return (
    <AuthLayout title="Welcome back" subtitle="Log in with your phone number">
      <form onSubmit={submit} className="space-y-4">
        <PhoneField
          inputMode="tel"
          placeholder="Enter your mobile number"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={err.phone}
        />
        <PasswordField
          label="Password"
          placeholder="••••••••"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          error={err.pw}
        />
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              defaultChecked
              className="h-4 w-4 accent-accent"
            />
            Remember me
          </label>
          <button
            type="button"
            onClick={() => nav({ to: "/profile", replace: true })}
            className="font-semibold text-accent"
          >
            Forgot password?
          </button>
        </div>
        <button className="press w-full rounded-2xl bg-accent py-4 font-extrabold text-accent-foreground">
          Log in
        </button>
        <p className="text-center text-xs text-muted-foreground">
          New here?{" "}
          <Link
            to="/register"
            search={{ ref: undefined }}
            className="font-semibold text-accent"
          >
            Create an account
          </Link>{" "}
          — invite links are optional.
        </p>
      </form>
    </AuthLayout>
  );
}
