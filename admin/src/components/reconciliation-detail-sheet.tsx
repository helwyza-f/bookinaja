"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, X, Search, Loader2, ExternalLink, Copy } from "lucide-react";
import {
  reviewPaymentReconciliation,
  type PaymentReconciliation,
} from "@/lib/platform-admin";
import { formatIDR, formatDateTime } from "@/lib/format";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

function Field({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="col-span-2 break-words">{value ?? "-"}</span>
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  booking: "Booking",
  sales_order: "Pesanan (order)",
};

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} disalin`);
  } catch {
    toast.error("Gagal menyalin");
  }
}

export function ReconciliationDetailSheet({
  item,
  onClose,
  onDone,
}: {
  item: PaymentReconciliation | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<null | "verify" | "reject" | "needs-review">(
    null,
  );

  useEffect(() => {
    setNote("");
    setBusy(null);
  }, [item?.id]);

  const pending =
    item?.status === "awaiting_platform_verification" ||
    item?.status === "needs_review";

  async function act(action: "verify" | "reject" | "needs-review") {
    if (!item) return;
    if (action === "reject" && !note.trim()) {
      toast.error("Alasan penolakan wajib diisi");
      return;
    }
    if (action === "verify") {
      const ok = window.confirm(
        `Verifikasi pembayaran ${formatIDR(item.net_amount)} (net) untuk ${
          item.tenant_name
        }? Saldo tenant akan bertambah.`,
      );
      if (!ok) return;
    }
    setBusy(action);
    try {
      await reviewPaymentReconciliation(item.id, action, note.trim());
      toast.success(
        action === "verify"
          ? "Pembayaran diverifikasi"
          : action === "reject"
            ? "Pembayaran ditolak"
            : "Ditandai perlu pemeriksaan",
      );
      onDone();
      onClose();
    } catch (e: unknown) {
      const msg =
        (e as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal memproses. Mungkin sudah diproses admin lain.";
      toast.error(msg);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet open={!!item} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b p-4">
          <SheetTitle className="flex items-center gap-2">
            Detail Rekonsiliasi
            {item && <StatusBadge status={item.status} />}
          </SheetTitle>
          <SheetDescription>QRIS Bookinaja · verifikasi manual platform</SheetDescription>
        </SheetHeader>

        {item && (
          <div className="flex flex-1 flex-col gap-4 p-4">
            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                Referensi & Nominal
              </h3>
              <Field
                label="Referensi"
                value={
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-mono hover:text-primary"
                    onClick={() => copy(item.reference_code, "Referensi")}
                  >
                    {item.reference_code} <Copy className="h-3 w-3" />
                  </button>
                }
              />
              <Field
                label="Nominal (gross)"
                value={
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 tabular-nums hover:text-primary"
                    onClick={() => copy(String(item.gross_amount), "Nominal")}
                  >
                    {formatIDR(item.gross_amount)} <Copy className="h-3 w-3" />
                  </button>
                }
              />
              <Field
                label="MDR provider"
                value={`${formatIDR(item.provider_fee)} (${(
                  item.provider_fee_rate_bps / 100
                ).toFixed(2)}%)`}
              />
              <Field label="Platform fee" value={formatIDR(item.platform_fee)} />
              <Field
                label="Net ke tenant"
                value={
                  <span className="font-semibold tabular-nums">
                    {formatIDR(item.net_amount)}
                  </span>
                }
              />
            </section>

            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                Sumber
              </h3>
              <Field label="Tenant" value={item.tenant_name || item.tenant_slug} />
              <Field
                label="Jenis"
                value={SOURCE_LABEL[item.source_type] || item.source_type}
              />
              <Field
                label="ID sumber"
                value={<span className="font-mono text-xs">{item.source_id}</span>}
              />
              <Field
                label="Payment attempt"
                value={
                  <span className="font-mono text-xs">{item.payment_attempt_id}</span>
                }
              />
              <Field label="Diajukan" value={formatDateTime(item.created_at)} />
              <Field label="Catatan customer" value={item.payer_note || "-"} />
            </section>

            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                Bukti Pembayaran
              </h3>
              {item.proof_url ? (
                <a
                  href={item.proof_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.proof_url}
                    alt="Bukti pembayaran"
                    className="max-h-72 w-full rounded-md border object-contain"
                  />
                  <span className="mt-1 inline-flex items-center gap-1 text-xs text-primary">
                    Buka penuh <ExternalLink className="h-3 w-3" />
                  </span>
                </a>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Tidak ada bukti terlampir.
                </p>
              )}
            </section>

            {(item.reviewed_at || item.review_note) && (
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                  Riwayat Peninjauan
                </h3>
                <Field label="Ditinjau oleh" value={item.reviewed_by || "-"} />
                <Field label="Waktu" value={formatDateTime(item.reviewed_at)} />
                <Field label="Catatan" value={item.review_note || "-"} />
              </section>
            )}
          </div>
        )}

        {item && pending && (
          <div className="sticky bottom-0 border-t bg-background p-4">
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Catatan / alasan (wajib untuk penolakan)
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Catatan internal atau alasan penolakan…"
              className="mb-3 w-full resize-none rounded-md border bg-background px-3 py-2 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                className="flex-1"
                disabled={busy !== null}
                onClick={() => act("verify")}
              >
                {busy === "verify" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                Verifikasi
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                disabled={busy !== null}
                onClick={() => act("reject")}
              >
                {busy === "reject" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <X className="h-4 w-4" />
                )}
                Tolak
              </Button>
              {item.status !== "needs_review" && (
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={busy !== null}
                  onClick={() => act("needs-review")}
                >
                  {busy === "needs-review" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Perlu Periksa
                </Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
