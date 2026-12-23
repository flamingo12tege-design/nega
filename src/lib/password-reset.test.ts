import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = () => readFileSync("PASSWORD_RESET.sql", "utf8");

describe("forgotten login password", () => {
  it("creates reset codes only for admins", () => {
    const s = sql();
    expect(s).toMatch(
      /create or replace function public\.admin_create_member_reset_code/,
    );
    expect(s).toMatch(/not public\.is_admin\(\)/);
    expect(s).toMatch(
      /grant execute on function public\.admin_create_member_reset_code\(uuid\)\s*to authenticated/,
    );
    // Members can never read codes directly.
    expect(s).toMatch(
      /alter table public\.password_reset_codes enable row level security/,
    );
    expect(s).not.toMatch(/create policy .*password_reset_codes/i);
  });

  it("expires codes, keeps them single use and burns them after 5 tries", () => {
    const s = sql();
    expect(s).toMatch(/interval '30 minutes'/);
    expect(s).toMatch(/used_at is null/);
    expect(s).toMatch(/expires_at > now\(\)/);
    expect(s).toMatch(/set used_at = now\(\)/);
    expect(s).toMatch(/attempts \+ 1 >= 5/);
    // A new code invalidates older unused ones.
    expect(s).toMatch(
      /update public\.password_reset_codes\s*set used_at = now\(\)\s*where user_id = p_user_id\s*and used_at is null/,
    );
  });

  it("stores only a hash and never echoes it", () => {
    const s = sql();
    expect(s).toMatch(/code_hash text not null/);
    expect(s).toMatch(/'code', v_code/);
    expect(s).not.toMatch(/'code_hash', v_hash/);
  });

  it("writes the bcrypt hash Supabase Auth verifies at login", () => {
    const s = sql();
    expect(s).toMatch(/update auth\.users set encrypted_password = %I\.crypt/);
    expect(s).toMatch(/gen_salt\(''bf'', 10\)/);
    // pgcrypto may live in public or extensions.
    expect(s).toMatch(/from pg_proc p[\s\S]*?where p\.proname = 'crypt'/);
  });

  it("gives the same answer for an unknown phone and a wrong code", () => {
    const s = sql();
    const generic = s.match(/Invalid phone number or reset code/g) ?? [];
    expect(generic.length).toBeGreaterThanOrEqual(3);
  });

  it("wires the login page, the reset page and the admin dashboard", () => {
    const login = readFileSync("src/routes/login.tsx", "utf8");
    expect(login).toMatch(/to="\/forgot-password"/);
    expect(login).not.toMatch(/nav\(\{ to: "\/profile", replace: true \}\)/);

    const page = readFileSync("src/routes/forgot-password.tsx", "utf8");
    expect(page).toMatch(/createFileRoute\("\/forgot-password"\)/);
    expect(page).toMatch(/reset_password_with_code/);
    expect(page).toMatch(/normalizeEthiopianPhone/);

    // The route must stay reachable while signed out, or the auth guard
    // bounces the member back to /login before they can reset anything.
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).toMatch(
      /const isPublicPath[\s\S]*?path === "\/forgot-password"/,
    );
    const shell = readFileSync("src/components/cas/AppShell.tsx", "utf8");
    expect(shell).toMatch(/path\.startsWith\("\/forgot-password"\)/);

    const admin = readFileSync("src/routes/casadmin.tsx", "utf8");
    expect(admin).toMatch(/admin_create_member_reset_code/);
    expect(admin).toMatch(/Create reset code/);
    expect(admin).toMatch(/member\.password_reset_code/);
  });
});
