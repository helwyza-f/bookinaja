"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, X, Banknote, Loader2, Copy, Upload, Paperclip } from "lucide-react";
import {
  updateBalanceWithdrawal,
  uploadPlatformImage,
  type BalanceWithdrawal,
} from "@/lib/platform-admin";
import { formatIDR, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const STATUS_META: Record<
  string,
  { label: string; variant: React.ComponentProps<typeof Badge>["variant"] }
> = {
  pending: { label: "Menunggu", variant: "secondary" },
  processing: { label: "Diproses", variant: "secondary" },
  paid_out: { label: "Sudah dibayar", variant: "default" },
  rejected: { label: "Ditolak", variant: "destructive" },
  cancelled: { label: "Dibatalkan", variant: "outline" },
};

export function WithdrawalStatus({ status }: { status: string }) {
  const meta = STATUS_META[status] || { label: status, variant: "outline" as const };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function Field({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="col-span-2 break-words">{value ?? "-"}</span>
    </div>
  );
}

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} disalin`);
  } catch {
    toast.error("Gagal menyalin");
  }
}

export function WithdrawalDetailSheet({
  item,
  onClose,
  onDone,
}: {
  item: BalanceWithdrawal | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [proofURL, setProofURL] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState<null | "process" | "reject" | "payout">(null);
  const [confirmPayout, setConfirmPayout] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNote("");
    setReference("");
    setProofURL("");
    setUploading(false);
    setBusy(null);
    setConfirmPayout(false);
  }, [item?.id]);

  async function onPickProof(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadPlatformImage(file);
      if (!url) throw new Error("empty url");
      setProofURL(url);
      toast.success("Bukti transfer terunggah");
    } catch {
      toast.error("Gagal mengunggah bukti transfer");
    } finally {
      setUploading(false);
    }
  }

  async function act(action: "process" | "reject" | "payout") {
    if (!item) return;
    if (action === "reject" && !note.trim()) {
      toast.error("Alasan penolakan wajib diisi");
      return;
    }
    if (action === "payout") {
      if (!proofURL.trim()) {
        toast.error("Bukti transfer wajib diunggah");
        return;
      }
      // Konfirmasi lewat AlertDialog (bukan window.confirm). Buka dialog di sini;
      // eksekusi sebenarnya dijalankan lewat runAction saat pengguna menekan OK.
      setConfirmPayout(true);
      return;
    }
    await runAction(action);
  }

  async function runAction(action: "process" | "reject" | "payout") {
    if (!item) return;
    setBusy(action);
    try {
      await updateBalanceWithdrawal(item.id, action, {
        note: note.trim(),
        reference: reference.trim(),
        proof_url: proofURL.trim(),
      });
      toast.success(
        action === "process"
          ? "Withdrawal diproses"
          : action === "reject"
            ? "Withdrawal ditolak"
            : "Payout tercatat",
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
    <>
    <Sheet open={!!item} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b p-4">
          <SheetTitle className="flex items-center gap-2">
            Penarikan Saldo
            {item && <WithdrawalStatus status={item.status} />}
          </SheetTitle>
          <SheetDescription>Saldo QRIS Bookinaja tenant</SheetDescription>
        </SheetHeader>

        {item && (
          <div className="flex flex-1 flex-col gap-4 p-4">
            <section>
              <Field label="Tenant" value={item.tenant_name || item.tenant_slug} />
              <Field
                label="Nominal"
                value={
                  <span className="font-semibold tabular-nums">
                    {formatIDR(item.amount)}
                  </span>
                }
              />
              <Field label="Diajukan" value={formatDateTime(item.requested_at)} />
              <Field label="Catatan tenant" value={item.tenant_note || "-"} />
            </section>

            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                Rekening Tujuan (snapshot)
              </h3>
              <Field label="Bank" value={item.bank_name} />
              <Field label="Atas nama" value={item.account_name} />
              <Field
                label="No. rekening"
                value={
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-mono hover:text-primary"
                    onClick={() => copy(item.account_number, "No. rekening")}
                  >
                    {item.account_number} <Copy className="h-3 w-3" />
                  </button>
                }
              />
            </section>

            {(item.reviewed_by ||
              item.payout_reference ||
              item.payout_proof_url ||
              item.admin_note) && (
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                  Riwayat
                </h3>
                <Field label="Ditinjau oleh" value={item.reviewed_by || "-"} />
                <Field label="Ref. payout" value={item.payout_reference || "-"} />
                <Field label="Dibayar" value={formatDateTime(item.paid_out_at)} />
                <Field
                  label="Bukti transfer"
                  value={
                    item.payout_proof_url ? (
                      <a
                        href={item.payout_proof_url}
                        target="_blank"
                        rel="noreferrer"
                        download
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <Paperclip className="h-3 w-3" /> Unduh bukti
                      </a>
                    ) : (
                      "-"
                    )
                  }
                />
                <Field label="Catatan admin" value={item.admin_note || "-"} />
              </section>
            )}
          </div>
        )}

        {item && (item.status === "pending" || item.status === "processing") && (
          <div className="sticky bottom-0 space-y-2 border-t bg-background p-4">
            {item.status === "processing" && (
              <>
                <Input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Referensi transfer bank (opsional)"
                />
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={onPickProof}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-start font-normal"
                  disabled={uploading || busy !== null}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : proofURL ? (
                    <Paperclip className="h-4 w-4" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {uploading
                    ? "Mengunggah…"
                    : proofURL
                      ? "Bukti transfer terunggah — ganti"
                      : "Unggah bukti transfer (wajib)"}
                </Button>
                {proofURL && (
                  <a
                    href={proofURL}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-xs text-primary hover:underline"
                  >
                    Lihat bukti transfer
                  </a>
                )}
              </>
            )}
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Catatan admin / alasan penolakan…"
              className="w-full resize-none rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex flex-wrap gap-2">
              {item.status === "pending" && (
                <Button
                  className="flex-1"
                  disabled={busy !== null}
                  onClick={() => act("process")}
                >
                  {busy === "process" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  Proses
                </Button>
              )}
              {item.status === "processing" && (
                <Button
                  className="flex-1"
                  disabled={busy !== null || uploading}
                  onClick={() => act("payout")}
                >
                  {busy === "payout" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Banknote className="h-4 w-4" />
                  )}
                  Tandai Payout
                </Button>
              )}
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
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>

    <AlertDialog open={confirmPayout} onOpenChange={setConfirmPayout}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Tandai payout?</AlertDialogTitle>
          <AlertDialogDescription>
            {item && (
              <>
                Payout <strong>{formatIDR(item.amount)}</strong> ke{" "}
                {item.account_name} ({item.bank_name} {item.account_number}).
                Aksi ini membuat ledger debit dan tidak dapat dibatalkan.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setConfirmPayout(false);
              void runAction("payout");
            }}
          >
            Ya, tandai payout
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
