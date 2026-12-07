import { supabase } from "@/lib/supabase";

export type AccountProfileStatus = "active" | "missing" | "banned" | "error";

const BANNED_NOTICE_KEY = "cas:account-banned";

/** Remember that the last session ended because the member is banned. */
export function markBannedNotice() {
  try {
    window.sessionStorage.setItem(BANNED_NOTICE_KEY, "1");
  } catch {
    // Ignore storage failures.
  }
}

/** True once, right after a banned member was signed out. */
export function consumeBannedNotice(): boolean {
  try {
    const found = window.sessionStorage.getItem(BANNED_NOTICE_KEY) === "1";
    window.sessionStorage.removeItem(BANNED_NOTICE_KEY);
    return found;
  } catch {
    return false;
  }
}

/**
 * A Supabase auth account can outlive its public.profiles row, and an admin can
 * ban a member at any time. Verify the profile after every sign-in, on page
 * load and while the app is open; sign out only when the account is definitely
 * missing or banned. A failed lookup must not lock anyone out during an outage.
 */
export async function verifyAccountProfile(
  userId: string,
): Promise<AccountProfileStatus> {
  const lookup = (columns: string) =>
    supabase.from("profiles").select(columns).eq("id", userId).maybeSingle();

  let result = await lookup("id,is_banned");

  // Until MEMBER_BAN.sql adds is_banned, keep sign-in working instead of
  // failing every profile lookup.
  if (result.error && /is_banned/i.test(result.error.message)) {
    result = await lookup("id");
  }

  if (result.error) return "error";
  if (!result.data) {
    await supabase.auth.signOut();
    return "missing";
  }
  if ((result.data as { is_banned?: boolean | null }).is_banned === true) {
    markBannedNotice();
    await supabase.auth.signOut();
    return "banned";
  }
  return "active";
}
