import { supabase } from "@/lib/supabase";

export type AccountProfileStatus = "active" | "missing" | "error";

/**
 * A Supabase auth account can outlive its public.profiles row. Such an account
 * can sign in but cannot deposit, withdraw, or claim bonuses. Verify the
 * profile after every sign-in and sign out only when it is definitively gone;
 * a failed lookup must not lock out users during a network outage.
 */
export async function verifyAccountProfile(userId: string): Promise<AccountProfileStatus> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (error) return "error";
  if (!data) {
    await supabase.auth.signOut();
    return "missing";
  }
  return "active";
}
