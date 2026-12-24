import { useEffect, useState } from "react";
import { BadgeCheck, Camera, X } from "lucide-react";
import { etb, fmtDate } from "@/lib/format";
import { supabase } from "@/lib/supabase";

type ApprovedProof = {
  id: string;
  member_id: string | null;
  amount: number;
  date: string | null;
  approved_at: string | null;
  image_path: string;
  url: string | null;
};

/**
 * Gallery of admin-approved withdrawal payment screenshots (see
 * WITHDRAWAL_PROOF.sql). Pending and rejected proofs never appear here.
 * Shown on Home and on the Lucky Wheel page.
 */
export function PaymentProofs() {
  const [proofs, setProofs] = useState<ApprovedProof[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ApprovedProof | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data, error } = await supabase.rpc(
        "get_approved_withdrawal_proofs",
      );
      if (error || !Array.isArray(data) || cancelled) {
        if (!cancelled) setLoading(false);
        return;
      }
      const rows: ApprovedProof[] = await Promise.all(
        data.map(async (row) => {
          const imagePath = String(row["image_path"] ?? "");
          const { data: signed } = imagePath
            ? await supabase.storage
                .from("withdrawal-proofs")
                .createSignedUrl(imagePath, 3600)
            : { data: null };
          return {
            id: String(row["id"] ?? ""),
            member_id: row["member_id"] ? String(row["member_id"]) : null,
            amount: Number(row["amount"]) || 0,
            date: row["date"] ? String(row["date"]) : null,
            approved_at: row["approved_at"] ? String(row["approved_at"]) : null,
            image_path: imagePath,
            url: signed?.signedUrl ?? null,
          };
        }),
      );
      if (!cancelled) {
        setProofs(rows);
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="flex items-center gap-2">
        <BadgeCheck className="h-4 w-4 shrink-0 text-success" />
        <h2 className="font-extrabold text-primary">Payment proofs</h2>
      </div>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        Real CAS payouts, approved by our team. Tap any screenshot to enlarge.
      </p>

      {loading ? (
        <p className="py-5 text-center text-sm text-muted-foreground">
          Loading payment proofs...
        </p>
      ) : proofs.length === 0 ? (
        <p className="py-5 text-center text-sm text-muted-foreground">
          No approved payment proofs yet.
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3">
          {proofs.map((proof) => (
            <button
              key={proof.id}
              type="button"
              onClick={() => proof.url && setSelected(proof)}
              className="press overflow-hidden rounded-2xl bg-muted/50 text-left ring-1 ring-border/60 transition hover:ring-accent"
            >
              {proof.url ? (
                <img
                  src={proof.url}
                  alt={`CAS payment proof of ${etb(proof.amount)}`}
                  className="aspect-[4/3] w-full object-cover"
                  loading="lazy"
                />
              ) : (
                <span className="grid aspect-[4/3] place-items-center text-muted-foreground">
                  <Camera className="h-6 w-6" />
                </span>
              )}
              <span className="block px-3 py-2">
                <span className="block truncate text-sm font-extrabold text-success">
                  {etb(proof.amount)}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {proof.member_id ?? "CAS member"}
                  {proof.date ? ` · ${fmtDate(proof.date)}` : ""}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {selected?.url && (
        <div
          role="dialog"
          aria-label="Payment proof screenshot"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/85 p-4"
          onClick={() => setSelected(null)}
        >
          <img
            src={selected.url}
            alt={`CAS payment proof of ${etb(selected.amount)}`}
            className="max-h-[80vh] w-auto max-w-full rounded-2xl object-contain"
          />
          <p className="text-center text-sm font-bold text-white">
            {etb(selected.amount)} · {selected.member_id ?? "CAS member"}
            {selected.date ? ` · ${fmtDate(selected.date)}` : ""}
          </p>
          <span className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
            <X className="h-3.5 w-3.5" /> Tap anywhere to close
          </span>
        </div>
      )}
    </>
  );
}
