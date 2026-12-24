import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Camera,
  Check,
  Clock3,
  ImageUp,
  Loader2,
  RotateCw,
  X,
} from "lucide-react";
import { etb, fmtDate } from "@/lib/format";
import { PageHeader, Section } from "@/components/cas/AppShell";
import { supabase } from "@/lib/supabase";
import {
  queryKeys,
  useSessionUser,
  useWithdrawalProofs,
  type WithdrawalProof,
} from "@/lib/queries";
import { useSupabaseWallet } from "@/lib/use-supabase-wallet";

export const Route = createFileRoute("/withdrawal-proof")({
  validateSearch: (search: Record<string, unknown>) => ({
    withdrawal:
      typeof search["withdrawal"] === "string"
        ? search["withdrawal"]
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Withdrawal Proof · CAS" },
      {
        name: "description",
        content:
          "Upload your withdrawal payment screenshot and earn a lucky wheel spin after admin approval.",
      },
      { property: "og:title", content: "Withdrawal Proof · CAS" },
      {
        property: "og:description",
        content:
          "Upload your withdrawal payment screenshot and earn a lucky wheel spin after admin approval.",
      },
    ],
  }),
  component: Page,
});

const ACCEPTED_PROOF_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

type CompletedWithdrawal = {
  id: string;
  amount: number;
  date: string;
};

const proofLabel = (proof: WithdrawalProof | undefined) =>
  proof?.status === "approved"
    ? "+1 spin earned"
    : proof?.status === "pending"
      ? "Under review"
      : proof?.status === "rejected"
        ? "Rejected — upload again"
        : "Add proof · earn 1 spin";

function Page() {
  const nav = useNavigate();
  const queryClient = useQueryClient();
  const { withdrawal: requestedId } = Route.useSearch();
  const { userId } = useSessionUser();
  const wallet = useSupabaseWallet();
  const proofsQuery = useWithdrawalProofs(userId);
  const proofs = proofsQuery.data ?? [];
  const proofByWithdrawal = new Map(proofs.map((p) => [p.withdrawal_id, p]));

  const withdrawals: CompletedWithdrawal[] = wallet.ledger
    .filter((r) => r.type === "withdrawal" && r.status === "completed")
    .map((r) => ({
      id: r.id,
      amount: Math.abs(r.amount),
      date: r.created_at,
    }));

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    withdrawals.find((w) => w.id === (selectedId ?? requestedId)) ??
    withdrawals.find(
      (w) => proofByWithdrawal.get(w.id)?.status !== "approved",
    ) ??
    withdrawals[0] ??
    null;
  const selectedProof = selected
    ? proofByWithdrawal.get(selected.id)
    : undefined;
  const canUpload =
    Boolean(selected) &&
    selectedProof?.status !== "approved" &&
    selectedProof?.status !== "pending";

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  /** Optional words shown with the approved proof. View-only for everyone else. */
  const [caption, setCaption] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Clear the chosen image when the member picks a different withdrawal.
  useEffect(() => {
    setFile(null);
    setPreview("");
    setFileName("");
    setFileError("");
    setCaption("");
  }, [selected?.id]);

  useEffect(
    () => () => {
      if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    if (!ACCEPTED_PROOF_TYPES.includes(picked.type)) {
      setFileError("Use a PNG, JPG or WebP image.");
      return;
    }
    if (picked.size > MAX_PROOF_BYTES) {
      setFileError("The screenshot must be 5 MB or smaller.");
      return;
    }
    setFileError("");
    setFile(picked);
    setFileName(picked.name);
    setPreview(URL.createObjectURL(picked));
  };

  const submit = async () => {
    if (!selected || !file || submitting) return;
    const { data: sessionData } = await supabase.auth.getSession();
    const uid = sessionData.session?.user.id;
    if (!uid) {
      toast.error("Please log in first");
      return;
    }

    setSubmitting(true);
    const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "-");
    const path = `${uid}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from("withdrawal-proofs")
      .upload(path, file, { upsert: false, contentType: file.type });
    if (uploadError) {
      setSubmitting(false);
      toast.error("Screenshot upload failed", {
        description: uploadError.message,
      });
      return;
    }

    const { error } = await supabase.rpc("submit_withdrawal_proof", {
      p_withdrawal_id: selected.id,
      p_image_path: path,
      p_caption: caption.trim() || null,
    });
    setSubmitting(false);

    if (error) {
      const missing = /find the function|does not exist|schema cache/i.test(
        error.message,
      );
      toast.error("Could not submit proof", {
        description: missing
          ? "Withdrawal proof is not available yet. Please contact support."
          : error.message,
      });
      return;
    }

    setFile(null);
    setPreview("");
    setFileName("");
    setCaption("");
    toast.success("Proof submitted", {
      description:
        "Waiting for admin review — your +1 lucky spin is added after approval.",
    });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.withdrawalProofs(uid),
    });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.luckyWheelSpins(uid),
    });
  };

  return (
    <div>
      <PageHeader
        title="Withdrawal Proof"
        subtitle="Share your payment screenshot and earn a free spin"
        back
      />

      {!selected ? (
        <Section title="Your approved withdrawals">
          <p className="rounded-2xl bg-card p-4 text-sm text-muted-foreground shadow-card">
            {wallet.loading
              ? "Loading your withdrawals..."
              : "No approved withdrawal yet. Once CAS approves and sends a payout, you can upload its screenshot here for +1 lucky spin."}
          </p>
        </Section>
      ) : (
        <>
          <Section title="Approved withdrawal">
            <div className="space-y-2">
              {withdrawals.slice(0, 8).map((w) => {
                const proof = proofByWithdrawal.get(w.id);
                const active = w.id === selected.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setSelectedId(w.id)}
                    aria-pressed={active}
                    className={`press flex w-full items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3 text-left shadow-card ring-1 transition ${
                      active
                        ? "ring-accent"
                        : "ring-border/50 hover:bg-muted/40"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-extrabold text-primary">
                        {etb(w.amount)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        Approved · {fmtDate(w.date)}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        proof?.status === "approved"
                          ? "bg-success/15 text-success"
                          : proof?.status === "pending"
                            ? "bg-warning/20 text-primary"
                            : proof?.status === "rejected"
                              ? "bg-destructive/10 text-destructive"
                              : "bg-secondary text-primary"
                      }`}
                    >
                      {proofLabel(proof)}
                    </span>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Payment screenshot">
            {selectedProof?.status === "pending" && (
              <div className="rounded-2xl bg-card p-4 shadow-card">
                <p className="flex items-center gap-2 text-sm font-bold text-primary">
                  <Clock3 className="h-4 w-4 shrink-0 text-warning" />
                  Waiting for admin review
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Submitted {fmtDate(selectedProof.submitted_at)}. Your +1 lucky
                  spin is added as soon as an admin approves this proof, and the
                  screenshot is then shown to other CAS customers as payment
                  proof.
                </p>
              </div>
            )}

            {selectedProof?.status === "approved" && (
              <div className="rounded-2xl bg-card p-4 shadow-card">
                <p className="flex items-center gap-2 text-sm font-bold text-success">
                  <Check className="h-4 w-4 shrink-0" />
                  Proof approved — +1 lucky spin earned
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Open the Lucky Wheel to use your spin.
                </p>
                <button
                  type="button"
                  onClick={() => nav({ to: "/lucky-wheel" })}
                  className="press mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3.5 text-sm font-extrabold text-accent-foreground transition hover:bg-accent/90"
                >
                  <RotateCw className="h-4 w-4" />
                  Spin the Lucky Wheel
                </button>
              </div>
            )}

            {canUpload && (
              <div className="rounded-2xl bg-card p-4 shadow-card">
                {selectedProof?.status === "rejected" && (
                  <p className="mb-3 flex items-start gap-1.5 rounded-xl bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
                    <X className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    The previous image was not approved. Please upload a clearer
                    screenshot of the payment you received.
                  </p>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={pick}
                />
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="press flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-border bg-muted/40 px-4 py-6 text-center transition hover:border-accent"
                >
                  <Camera className="h-7 w-7 text-accent" />
                  <span className="text-sm font-bold text-primary">
                    Tap to add image
                  </span>
                  <span className="text-xs text-muted-foreground">
                    PNG, JPG or WebP · max 5 MB
                  </span>
                </button>
                {fileError && (
                  <p className="mt-2 text-xs font-semibold text-destructive">
                    {fileError}
                  </p>
                )}
                {preview && (
                  <div className="mt-3 overflow-hidden rounded-2xl ring-1 ring-border/60">
                    <img
                      src={preview}
                      alt="Withdrawal payment screenshot preview"
                      className="max-h-64 w-full object-contain bg-muted"
                    />
                    <p className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="min-w-0 truncate font-semibold">
                        {fileName}
                      </span>
                      <span className="shrink-0 font-bold text-success">
                        Ready
                      </span>
                    </p>
                  </div>
                )}
                <label className="mt-3 block">
                  <span className="text-xs font-bold text-primary">
                    Add a few words{" "}
                    <span className="font-semibold text-muted-foreground">
                      (optional)
                    </span>
                  </span>
                  <input
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    maxLength={200}
                    placeholder="e.g. Received my payout in 2 days. Thank you CAS!"
                    className="mt-1.5 w-full rounded-xl border bg-surface px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-ring/30"
                  />
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    Shown with your screenshot after admin approval.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={!file || submitting}
                  onClick={() => void submit()}
                  className="press mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3.5 text-sm font-extrabold text-accent-foreground transition hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ImageUp className="h-4 w-4" />
                  )}
                  {submitting
                    ? "Submitting..."
                    : "Submit proof · earn 1 spin after approval"}
                </button>
                <p className="mt-2 text-center text-[11px] leading-4 text-muted-foreground">
                  Reviewed by CAS before the spin is added. After approval the
                  screenshot is shown to other CAS customers as payment proof,
                  so crop out anything you do not want shared. Submitting never
                  affects your withdrawal.
                </p>
              </div>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
