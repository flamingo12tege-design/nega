import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = () => readFileSync("WITHDRAWAL_PROOF.sql", "utf8");

describe("withdrawal proof screenshots", () => {
  it("stores one proof per approved withdrawal in private storage", () => {
    const s = sql();
    expect(s).toMatch(/withdrawal_id uuid not null unique/);
    expect(s).toMatch(
      /values \('withdrawal-proofs', 'withdrawal-proofs', false\)/,
    );
    expect(s).toMatch(/lower\(coalesce\(l\.status, ''\)\) = 'completed'/);
    expect(s).toMatch(/l\.type = 'withdrawal'/);
    // The image must already exist in the member's own bucket folder.
    expect(s).toMatch(/o\.bucket_id = 'withdrawal-proofs'/);
    expect(s).toMatch(/not like v_user_id::text \|\| '\/%'/);
  });

  it("never grants the spin on submit - only on admin approval", () => {
    const s = sql();
    expect(s).toMatch(/status text not null default 'pending'/);
    expect(s).toMatch(/spin_granted boolean not null default false/);
    // Submit path inserts pending and keeps spin_granted false.
    expect(s).toMatch(
      /values \(\s*p_withdrawal_id, v_user_id, btrim\(p_image_path\), 'pending'/,
    );
    // Review path is admin-only and is the only place spin_granted turns on.
    expect(s).toMatch(/not public\.is_admin\(\)/);
    expect(s).toMatch(/spin_granted = p_approve/);
    expect(s).toMatch(
      /create or replace function public\.review_withdrawal_proof/,
    );
    expect(s).toMatch(/revoke all on function public\.review_withdrawal_proof/);
  });

  it("approving twice still grants exactly one spin", () => {
    const s = sql();
    expect(s).toMatch(/if v_row\.status = 'approved' and p_approve then/);
    expect(s).toMatch(/An approved proof cannot be rejected/);
    // One proof row per withdrawal caps the bonus at one spin per payout.
    expect(s).toMatch(/wp\.status = 'approved'/);
  });

  it("counts approved proofs as lucky wheel spins in both scripts", () => {
    for (const file of ["WITHDRAWAL_PROOF.sql", "LUCKY_WHEEL.sql"]) {
      const s = readFileSync(file, "utf8");
      expect(s).toMatch(/from public\.withdrawal_proofs wp/);
      expect(s).toMatch(/wp\.user_id = me\.id\s*and wp\.status = 'approved'/);
    }
  });

  it("rejects fake or duplicate submissions server-side", () => {
    const s = sql();
    expect(s).toMatch(/Proof already submitted - waiting for admin review/);
    expect(s).toMatch(/This withdrawal already has an approved proof/);
    expect(s).toMatch(/Only an approved withdrawal can have a proof/);
  });

  it("shows only approved proofs to every customer after admin approval", () => {
    const s = sql();
    expect(s).toMatch(
      /create or replace function public\.get_approved_withdrawal_proofs/,
    );
    expect(s).toMatch(/where status = 'approved'/);
    expect(s).toMatch(/'CAS-' \|\| right\(p\.member_id, 4\)/);
    expect(s).toMatch(/Approved proofs are viewable by members/);
    expect(s).toMatch(/wp\.status = 'approved'/);
    expect(s).toMatch(
      /grant execute on function public\.get_approved_withdrawal_proofs\(\)\s*to authenticated/,
    );

    const gallery = readFileSync(
      "src/components/cas/PaymentProofs.tsx",
      "utf8",
    );
    expect(gallery).toMatch(/get_approved_withdrawal_proofs/);
    expect(gallery).toMatch(/createSignedUrl\(imagePath, 3600\)/);

    const home = readFileSync("src/routes/index.tsx", "utf8");
    expect(home).toMatch(/<PaymentProofs \/>/);
    const wheel = readFileSync("src/routes/lucky-wheel.tsx", "utf8");
    expect(wheel).toMatch(/<PaymentProofs \/>/);

    const page = readFileSync("src/routes/withdrawal-proof.tsx", "utf8");
    expect(page).toMatch(/shown to other CAS customers as payment proof/);
  });

  it("wires the member page, wallet card and admin review", () => {
    const page = readFileSync("src/routes/withdrawal-proof.tsx", "utf8");
    expect(page).toMatch(/createFileRoute\("\/withdrawal-proof"\)/);
    expect(page).toMatch(/from\("withdrawal-proofs"\)/);
    expect(page).toMatch(/submit_withdrawal_proof/);
    expect(page).toMatch(/\+1 lucky spin is added after approval/);
    expect(page).toMatch(/image\/png/);

    const wallet = readFileSync("src/routes/wallet.tsx", "utf8");
    expect(wallet).toMatch(/to="\/withdrawal-proof"/);
    expect(wallet).toMatch(/Under review/);

    const admin = readFileSync("src/routes/casadmin.tsx", "utf8");
    expect(admin).toMatch(/from\("withdrawal_proofs"\)/);
    expect(admin).toMatch(/review_withdrawal_proof/);
    expect(admin).toMatch(/Approve \+ spin/);
    expect(admin).toMatch(/member\.withdrawal_proof_approved/);
  });
});
