import { useEffect, useRef, useState, type UIEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { BadgeCheck, Camera } from "lucide-react";
import { etb, fmtDate } from "@/lib/format";
import { supabase } from "@/lib/supabase";

type ApprovedProof = {
  id: string;
  member_id: string | null;
  amount: number;
  date: string | null;
  approved_at: string | null;
  image_path: string;
  caption: string | null;
  url: string | null;
};

/**
 * Animated carousel of admin-approved withdrawal payment screenshots (see
 * WITHDRAWAL_PROOF.sql). Pending and rejected proofs never appear here.
 * Shown on Home and on the Lucky Wheel page. Tapping a slide opens the full
 * /proofs gallery at that screenshot. View-only: customers see the approved
 * proof and the optional words the member added when uploading.
 */
export function PaymentProofs() {
  const navigate = useNavigate();
  const [proofs, setProofs] = useState<ApprovedProof[]>([]);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const autoScrollUntil = useRef(0);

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
        data.slice(0, 12).map(async (row) => {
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

  const scrollToIndex = (i: number, behavior: ScrollBehavior = "smooth") => {
    const el = scrollerRef.current;
    const slide = el?.querySelectorAll<HTMLElement>("[data-proof-slide]")[i];
    if (!el || !slide) return;
    const left = slide.offsetLeft - (el.clientWidth - slide.clientWidth) / 2;
    el.scrollTo({ left: Math.max(0, left), behavior });
  };

  // Auto-advance like the home hero carousel; pause while the member swipes.
  useEffect(() => {
    if (proofs.length < 2) return;
    const timer = setInterval(() => {
      if (Date.now() < autoScrollUntil.current) return;
      setIndex((current) => {
        const next = (current + 1) % proofs.length;
        scrollToIndex(next);
        return next;
      });
    }, 4_000);
    return () => clearInterval(timer);
  }, [proofs.length]);

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    if (Date.now() < autoScrollUntil.current) return;
    const el = e.currentTarget;
    const slides = el.querySelectorAll<HTMLElement>("[data-proof-slide]");
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    slides.forEach((slide, i) => {
      const center = slide.offsetLeft + slide.clientWidth / 2 - el.scrollLeft;
      const distance = Math.abs(center - el.clientWidth / 2);
      if (distance < best) {
        best = distance;
        nearest = i;
      }
    });
    setIndex(nearest);
  };

  const openGallery = (proofId: string) =>
    navigate({ to: "/proofs", search: { proof: proofId } });

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BadgeCheck className="h-4 w-4 shrink-0 text-success" />
          <h2 className="font-extrabold text-primary">Payment proofs</h2>
        </div>
        {proofs.length > 0 && (
          <button
            type="button"
            onClick={() => openGallery(proofs[index]?.id ?? proofs[0]!.id)}
            className="shrink-0 text-xs font-bold text-accent"
          >
            See all
          </button>
        )}
      </div>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        Real CAS payouts, approved by our team. Tap a screenshot to see all
        payment proofs.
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
        <>
          <div
            ref={scrollerRef}
            onPointerDown={() => {
              autoScrollUntil.current = 0;
            }}
            onScroll={handleScroll}
            className="no-scrollbar relative -mx-1 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1"
          >
            {proofs.map((proof) => (
              <button
                key={proof.id}
                type="button"
                data-proof-slide
                onClick={() => openGallery(proof.id)}
                aria-label={`View payment proof of ${etb(proof.amount)} and all proofs`}
                className="press relative w-[82%] shrink-0 snap-center overflow-hidden rounded-2xl bg-muted/50 text-left ring-1 ring-border/60 transition hover:ring-accent"
              >
                {proof.url ? (
                  <img
                    src={proof.url}
                    alt={`CAS payment proof of ${etb(proof.amount)}`}
                    className="aspect-[4/3] w-full object-cover"
                    loading="lazy"
                    draggable={false}
                  />
                ) : (
                  <span className="grid aspect-[4/3] place-items-center text-muted-foreground">
                    <Camera className="h-8 w-8" />
                  </span>
                )}
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2.5 pt-8">
                  <span className="block truncate text-base font-extrabold text-white">
                    {etb(proof.amount)}
                  </span>
                  <span className="block truncate text-[11px] text-white/80">
                    {proof.member_id ?? "CAS member"}
                    {proof.date ? ` · ${fmtDate(proof.date)}` : ""} · approved
                    payout
                  </span>
                  {proof.caption && (
                    <span className="mt-0.5 block truncate text-[11px] italic text-white/75">
                      “{proof.caption}”
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
          {proofs.length > 1 && (
            <div className="mt-2 flex justify-center gap-1.5">
              {proofs.map((proof, i) => (
                <button
                  key={proof.id}
                  type="button"
                  aria-label={`Go to proof ${i + 1}`}
                  onClick={() => {
                    setIndex(i);
                    scrollToIndex(i);
                  }}
                  className={`h-1.5 rounded-full transition-all ${
                    i === index ? "w-5 bg-accent" : "w-1.5 bg-border"
                  }`}
                />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
