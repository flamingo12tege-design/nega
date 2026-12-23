import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { normalizeEthiopianPhone } from "@/lib/phone";
import {
  AuthLayout,
  Field,
  PasswordField,
  PhoneField,
} from "@/components/cas/AuthUi";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Forgot password · CAS" },
      {
        name: "description",
        content: "Reset your CAS login password with a one-time code.",
      },
      { property: "og:title", content: "Forgot password · CAS" },
      {
        property: "og:description",
        content: "Reset your CAS login password with a one-time code.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  const nav = useNavigate();
  const [f, setF] = useState({ phone: "", code: "", pw: "", pw2: "" });
  const [err, setErr] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);

  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const phone = normalizeEthiopianPhone(f.phone);
    const code = f.code.replace(/\D/g, "");
    const next = {
      phone: phone ? undefined : "Enter a valid Ethiopian number",
      code: code.length === 6 ? undefined : "Enter the 6-digit reset code",
      pw: f.pw.length >= 8 ? undefined : "At least 8 characters",
      pw2: f.pw === f.pw2 ? undefined : "Passwords do not match",
    };
    setErr(next);
    if (Object.values(next).some(Boolean) || !phone) return;

    setBusy(true);
    const { error } = await supabase.rpc("reset_password_with_code", {
      p_phone: phone,
      p_code: code,
      p_new_password: f.pw,
    });
    setBusy(false);

    if (error) {
      const missing = /find the function|does not exist|schema cache/i.test(
        error.message,
      );
      toast.error("Could not reset password", {
        description: missing
          ? "Password reset is not available yet. Please contact support."
          : error.message,
      });
      return;
    }

    toast.success("Password updated", {
      description: "Log in with your new password.",
    });
    nav({ to: "/login" });
  };

  return (
    <AuthLayout
      title="Forgot password"
      subtitle="Reset it with a one-time code from support"
    >
      <form onSubmit={submit} className="space-y-4">
        <PhoneField
          inputMode="tel"
          placeholder="Enter your mobile number"
          value={f.phone}
          onChange={up("phone")}
          error={err["phone"]}
        />
        <Field
          label="Reset code"
          inputMode="numeric"
          maxLength={6}
          placeholder="6-digit code"
          value={f.code}
          onChange={up("code")}
          error={err["code"]}
        />
        <PasswordField
          label="New password"
          placeholder="At least 8 characters"
          value={f.pw}
          onChange={up("pw")}
          error={err["pw"]}
        />
        <PasswordField
          label="Confirm new password"
          placeholder="Repeat the new password"
          value={f.pw2}
          onChange={up("pw2")}
          error={err["pw2"]}
        />
        <button
          disabled={busy}
          className="press w-full rounded-2xl bg-accent py-4 font-extrabold text-accent-foreground disabled:opacity-60"
        >
          {busy ? "Resetting..." : "Reset password"}
        </button>
        <p className="rounded-xl bg-muted p-3 text-xs leading-5 text-muted-foreground">
          Don't have a code? Contact CAS support with your registered phone
          number and they will create one for you. This resets your login
          password only; your withdrawal password is changed in Profile →
          Security after you log in.
        </p>
        <p className="text-center text-xs text-muted-foreground">
          Remembered it?{" "}
          <Link to="/login" className="font-semibold text-accent">
            Back to login
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
