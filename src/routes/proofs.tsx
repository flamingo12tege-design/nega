import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Camera, Loader2, X } from "lucide-react";
import { etb, fmtDate, fmtDateTime } from "@/lib/format";
import { PageHeader } from "@/components/cas/AppShell";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/proofs")({
  validateSearch: (search: Record<string, unknown>) => ({
    proof: typeof search["proof"] === "string" ? search["proof"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Payment Proofs · CAS" },
      {
        name: "description",
        content: "See real CAS withdrawal payment proofs approved by our team.",
      },
      { property: "og:title", content: "Payment Proofs · CAS" },
      {
        property: "og:description",
        content: "See real CAS withdrawal payment proofs approved by our team.",
      },
    ],
  }),
  component: Page,
});

const PAGE_SIZE = 12;

type Proof = {
  id: string;
  member_id: string | null;
  amount: number;
  date: string | null;
  approved_at: string | null;
  image_path: string;
  /** Optional words the member added when uploading (never customer chat). */
  caption: string | null;
  url: string | null;
};

async function signProofs(
  rows: Array<Record<string, unknown>>,
): Promise<Proof[]> {
  return Promise.all(
    rows.map(async (row) => {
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
        caption: row["caption"] ? String(row["caption"]) : null,
        url: signed?.signedUrl ?? null,
      };
    }),
  );
}

// View-only gallery: customers can see approved proofs (and the uploader's
// own optional words) but cannot comment or chat.
function Page() {
  const { proof: requestedId } = Route.useSearch();
  const [proofs, setProofs] = useState<Proof[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [done, setDone] = useState(false);
  const [selected, setSelected] = useState<Proof | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef(0);
  const loadingRef = useRef(false);
  const scrolledToRef = useRef<string | null>(null);

  const loadPage = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoadingMore(offsetRef.current > 0);
    const { data, error } = await supabase.rpc(
      "get_approved_withdrawal_proofs_page",
      { p_limit: PAGE_SIZE, p_offset: offsetRef.current },
    );
    loadingRef.current = false;
    setLoadingMore(false);
    setLoading(false);
    if (error || !Array.isArray(data)) {
      setDone(true);
      return;
    }
    const rows = await signProofs(data);
    offsetRef.current += rows.length;
    if (rows.length < PAGE_SIZE) setDone(true);
    setProofs((current) => {
      const seen = new Set(current.map((p) => p.id));
      return [...current, ...rows.filter((r) => !seen.has(r.id))];
    });
  }, []);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  // Scroll down = automatically load the next batch of proofs.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !done) void loadPage();
      },
      { rootMargin: "480px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadPage, done]);

  // Deep link from the carousel: scroll to that proof and highlight it.
  useEffect(() => {
    if (!requestedId || scrolledToRef.current === requestedId) return;
    const exists = proofs.some((p) => p.id === requestedId);
    if (!exists) return;
    scrolledToRef.current = requestedId;
    setHighlightId(requestedId);
    document
      .getElementById(`proof-${requestedId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = window.setTimeout(() => setHighlightId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [proofs, requestedId]);

  return (
    <div>
      <PageHeader
        title="Payment Proofs"
        subtitle="Real payouts approved by CAS — scroll to see them all"
        back
      />

      <div className="mx-5 mt-5 space-y-4 pb-4">
        <p className="flex items-start gap-1.5 rounded-xl bg-muted px-3 py-2.5 text-xs leading-5 text-muted-foreground">
          <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
          Every screenshot below belongs to an approved CAS withdrawal. Tap any
          image to enlarge it.
        </p>

        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Loading payment proofs...
          </p>
        ) : proofs.length === 0 ? (
          <p className="rounded-2xl bg-card px-4 py-8 text-center text-sm text-muted-foreground shadow-card">
            No approved payment proofs yet. Approved payouts with a member
            screenshot will appear here.
          </p>
        ) : (
          proofs.map((proof) => (
            <article
              key={proof.id}
              id={`proof-${proof.id}`}
              className={`overflow-hidden rounded-3xl bg-card shadow-card ring-1 transition ${
                highlightId === proof.id
                  ? "ring-2 ring-accent"
                  : "ring-border/50"
              }`}
            >
              <div className="flex items-center justify-between gap-2 px-4 pt-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-primary">
                    {proof.member_id ?? "CAS member"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {proof.date ? fmtDate(proof.date) : ""} · approved payout
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-success/15 px-2.5 py-1 text-sm font-extrabold tabular-nums text-success">
                  {etb(proof.amount)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => proof.url && setSelected(proof)}
                className="press mt-3 block w-full"
                aria-label={`Enlarge payment proof of ${etb(proof.amount)}`}
              >
                {proof.url ? (
                  <img
                    src={proof.url}
                    alt={`CAS payment proof of ${etb(proof.amount)}`}
                    className="aspect-[4/3] w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="grid aspect-[4/3] place-items-center bg-muted text-muted-foreground">
                    <Camera className="h-8 w-8" />
                  </span>
                )}
              </button>

              {proof.caption && (
                <p className="break-words px-4 py-3 text-sm leading-5 text-foreground">
                  “{proof.caption}”
                </p>
              )}
            </article>
          ))
        )}

        <div ref={sentinelRef} className="h-2" />
        {loadingMore && (
          <p className="flex items-center justify-center gap-2 py-2 text-xs font-semibold text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading more proofs...
          </p>
        )}
        {!loading && done && proofs.length > 0 && (
          <p className="py-2 text-center text-[11px] text-muted-foreground">
            You have seen all approved payment proofs.
          </p>
        )}
      </div>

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
            className="max-h-[78vh] w-auto max-w-full rounded-2xl object-contain"
          />
          <p className="text-center text-sm font-bold text-white">
            {etb(selected.amount)} · {selected.member_id ?? "CAS member"}
            {selected.date ? ` · ${fmtDateTime(selected.date)}` : ""}
          </p>
          {selected.caption && (
            <p className="max-w-md text-center text-sm leading-5 text-white/85">
              “{selected.caption}”
            </p>
          )}
          <span className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
            <X className="h-3.5 w-3.5" /> Tap anywhere to close
          </span>
        </div>
      )}
    </div>
  );
}
