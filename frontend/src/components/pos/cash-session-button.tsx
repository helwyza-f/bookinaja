"use client";

// Kontrol sesi kas (shift) untuk Kasir web — mirror `cash_session_sheet.dart`
// mobile (_CashSheet/_CashBody). Backend (/admin/cash/*) sudah lama dipakai
// mobile; ini murni gap frontend web (belum ada UI operasional sama sekali,
// cuma toggle setelan di /admin/settings/cash-drawer). Web tak menggerakkan
// printer/laci fisik → tombol "buka laci" & auto-print Z-report sengaja
// dilewati, cukup operasi kas (buka/tutup shift, kas masuk/keluar) + ringkasan.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, History, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type PaymentLine = { method_code: string; label: string; amount: number };
type SaleLine = { name: string; type: string; method: string; qty: number; amount: number };

type SessionView = {
  id: string;
  opening_float: number;
  expected: number;
  counted_amount?: number | null;
  variance?: number | null;
  status: "open" | "closed";
  opened_at?: string | null;
  closed_at?: string | null;
  totals: { sales: number; cash_in: number; cash_out: number; drawer_open: number };
  needs_daily_close: boolean;
  stale: boolean;
  payments: PaymentLine[];
  sales: SaleLine[];
  unrecorded_cash_sales: number;
};

const fmtClock = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export function useCashSession() {
  const [sessionEnabled, setSessionEnabled] = useState(false);
  const [session, setSession] = useState<SessionView | null>(null);
  const [loading, setLoading] = useState(true);
  // State dialog diangkat ke hook supaya tombol header & banner stale (dua
  // tempat terpisah di layout Kasir) berbagi satu sumber kebenaran "terbuka".
  const [dialogOpen, setDialogOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsRes, currentRes] = await Promise.allSettled([
        api.get("/admin/cash/settings"),
        api.get("/admin/cash/session/current"),
      ]);
      setSessionEnabled(
        settingsRes.status === "fulfilled" ? Boolean(settingsRes.value.data?.cash_session_enabled) : false,
      );
      setSession(currentRes.status === "fulfilled" ? currentRes.value.data?.session || null : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { sessionEnabled, session, loading, reload: load, dialogOpen, setDialogOpen };
}

type CashSessionState = ReturnType<typeof useCashSession>;

export function CashSessionButton({ cash }: { cash: CashSessionState }) {
  if (!cash.sessionEnabled || cash.loading) return null;
  const { session } = cash;
  return (
    <>
      <button
        type="button"
        onClick={() => cash.setDialogOpen(true)}
        className={cn(
          "flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition",
          session?.stale
            ? "border-rose-300 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
            : session
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5",
        )}
      >
        <Wallet className="h-3.5 w-3.5" />
        {session ? "Kas · shift terbuka" : "Buka shift"}
      </button>
      <CashSessionDialog
        open={cash.dialogOpen}
        onOpenChange={cash.setDialogOpen}
        session={session}
        onReload={cash.reload}
      />
    </>
  );
}

/** Banner "sesi kemarin belum ditutup" — mirror bottom-bar AppBar mobile. */
export function CashStaleBanner({ cash }: { cash: CashSessionState }) {
  if (!cash.session?.stale) return null;
  return (
    <button
      type="button"
      onClick={() => cash.setDialogOpen(true)}
      className="flex w-full items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-left text-xs font-semibold text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1 truncate">
        Sesi kas kemarin belum ditutup
        {cash.session.opened_at ? ` (buka ${fmtClock(cash.session.opened_at)})` : ""}
      </span>
      <span className="shrink-0 underline">Tutup buku</span>
    </button>
  );
}

export function CashSessionDialog({
  open,
  onOpenChange,
  session,
  onReload,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  session: SessionView | null;
  onReload: () => Promise<void> | void;
}) {
  const [step, setStep] = useState<"body" | "open" | "movement" | "close" | "result">("body");
  const [movementKind, setMovementKind] = useState<"cash_in" | "cash_out">("cash_in");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [closedResult, setClosedResult] = useState<SessionView | null>(null);

  useEffect(() => {
    if (open) {
      setStep("body");
      setAmount("");
      setReason("");
      setClosedResult(null);
    }
  }, [open]);

  const gated = session?.needs_daily_close === true;

  const submitOpen = async () => {
    setSaving(true);
    try {
      await api.post("/admin/cash/session/open", { opening_float: Number(amount) || 0, note: reason });
      toast.success("Shift dibuka");
      await onReload();
      setStep("body");
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal membuka shift");
    } finally {
      setSaving(false);
    }
  };

  const submitMovement = async () => {
    const n = Number(amount);
    if (!n || n <= 0) return;
    if (movementKind === "cash_out" && !reason.trim()) {
      toast.error("Kas keluar wajib diberi alasan");
      return;
    }
    setSaving(true);
    try {
      await api.post("/admin/cash/movement", { kind: movementKind, amount: n, reason: reason.trim() });
      toast.success(movementKind === "cash_in" ? "Kas masuk tercatat" : "Kas keluar tercatat");
      await onReload();
      setStep("body");
      setAmount("");
      setReason("");
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal mencatat mutasi");
    } finally {
      setSaving(false);
    }
  };

  const submitClose = async () => {
    setSaving(true);
    try {
      const res = await api.post("/admin/cash/session/close", {
        counted_amount: Number(amount) || 0,
        note: reason,
      });
      const closed: SessionView | null = res.data?.session || null;
      toast.success("Shift ditutup");
      await onReload();
      setClosedResult(closed);
      setStep("result");
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menutup shift");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {step === "body" ? (
          <>
            <DialogHeader>
              <DialogTitle>Kas</DialogTitle>
            </DialogHeader>
            {!session ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500 dark:bg-white/5 dark:text-slate-400">
                  Belum ada shift kas terbuka. Buka shift untuk mulai mencatat kas.
                </div>
                <Button className="w-full" onClick={() => setStep("open")}>
                  Buka shift
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {session.needs_daily_close ? (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    Sesi ini dibuka hari sebelumnya. Tutup buku dulu untuk mengunci laporan harian,
                    lalu buka sesi baru untuk hari ini.
                  </div>
                ) : null}
                <div className="space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-sm dark:bg-white/5">
                  {session.opened_at ? (
                    <Row label="Shift dibuka" value={fmtClock(session.opened_at)} muted />
                  ) : null}
                  <Row label="Modal awal" value={formatIDR(session.opening_float)} />
                  <Row label="Penjualan tunai" value={formatIDR(session.totals.sales)} />
                  <Row label="Kas masuk" value={formatIDR(session.totals.cash_in)} />
                  <Row label="Kas keluar" value={`-${formatIDR(session.totals.cash_out)}`} />
                  <div className="my-1 border-t border-slate-200 dark:border-white/10" />
                  <Row label="Kas seharusnya" value={formatIDR(session.expected)} bold />
                </div>
                {gated ? (
                  <Button className="w-full" onClick={() => setStep("close")}>
                    Tutup buku kemarin
                  </Button>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        className="gap-1.5"
                        onClick={() => {
                          setMovementKind("cash_in");
                          setStep("movement");
                        }}
                      >
                        <ArrowDownToLine className="h-4 w-4" /> Kas masuk
                      </Button>
                      <Button
                        variant="outline"
                        className="gap-1.5"
                        onClick={() => {
                          setMovementKind("cash_out");
                          setStep("movement");
                        }}
                      >
                        <ArrowUpFromLine className="h-4 w-4" /> Kas keluar
                      </Button>
                    </div>
                    <Button variant="secondary" className="w-full" onClick={() => setStep("close")}>
                      Tutup shift
                    </Button>
                  </>
                )}
              </div>
            )}
            <Link
              href="/admin/reports/cash-sessions"
              onClick={() => onOpenChange(false)}
              className="mt-1 flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
            >
              <History className="h-3.5 w-3.5" /> Riwayat sesi kas
            </Link>
          </>
        ) : null}

        {step === "open" ? (
          <>
            <DialogHeader>
              <DialogTitle>Buka shift</DialogTitle>
              <DialogDescription>Modal awal (float) kas di laci.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="opening-float">Modal awal</Label>
                <Input
                  id="opening-float"
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setStep("body")}>
                Batal
              </Button>
              <Button onClick={() => void submitOpen()} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Buka shift
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {step === "movement" ? (
          <>
            <DialogHeader>
              <DialogTitle>{movementKind === "cash_in" ? "Kas masuk" : "Kas keluar"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="movement-amount">Jumlah</Label>
                <Input
                  id="movement-amount"
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="movement-reason">
                  Alasan{movementKind === "cash_out" ? " (wajib)" : " (opsional)"}
                </Label>
                <Textarea
                  id="movement-reason"
                  placeholder="Contoh: setor tunai / beli galon"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setStep("body")}>
                Batal
              </Button>
              <Button onClick={() => void submitMovement()} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Simpan
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {step === "close" ? (
          <>
            <DialogHeader>
              <DialogTitle>Tutup shift</DialogTitle>
              <DialogDescription>Hitung kas fisik di laci lalu masukkan jumlahnya.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="counted-amount">Kas fisik terhitung</Label>
                <Input
                  id="counted-amount"
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="close-note">Catatan (opsional)</Label>
                <Textarea id="close-note" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setStep("body")}>
                Batal
              </Button>
              <Button onClick={() => void submitClose()} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Tutup shift
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {step === "result" && closedResult ? (
          <>
            <DialogHeader>
              <DialogTitle>Shift ditutup</DialogTitle>
              <DialogDescription>Ringkasan tutup buku (Z-Report).</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-sm dark:bg-white/5">
                <Row label="Modal awal" value={formatIDR(closedResult.opening_float)} />
                <Row label="Penjualan tunai" value={formatIDR(closedResult.totals.sales)} />
                <Row label="Kas masuk" value={formatIDR(closedResult.totals.cash_in)} />
                <Row label="Kas keluar" value={`-${formatIDR(closedResult.totals.cash_out)}`} />
                <div className="my-1 border-t border-slate-200 dark:border-white/10" />
                <Row label="Kas seharusnya" value={formatIDR(closedResult.expected)} />
                <Row label="Kas fisik" value={formatIDR(closedResult.counted_amount || 0)} />
                <Row
                  label="Selisih"
                  value={`${(closedResult.variance || 0) >= 0 ? "+" : ""}${formatIDR(closedResult.variance || 0)}`}
                  bold
                  tone={(closedResult.variance || 0) === 0 ? undefined : (closedResult.variance || 0) > 0 ? "up" : "down"}
                />
              </div>
              {closedResult.payments.length > 0 ? (
                <div className="space-y-1.5 rounded-xl border border-slate-200 p-3.5 text-sm dark:border-white/10">
                  <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Penerimaan per metode
                  </div>
                  {closedResult.payments.map((p) => (
                    <Row key={p.method_code} label={p.label} value={formatIDR(p.amount)} />
                  ))}
                </div>
              ) : null}
            </div>
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button className="w-full" onClick={() => onOpenChange(false)}>
                Selesai
              </Button>
              <Link
                href={`/admin/reports/cash-sessions/${closedResult.id}`}
                onClick={() => onOpenChange(false)}
                className="flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
              >
                Lihat Z-Report lengkap
              </Link>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Row({
  label,
  value,
  bold,
  muted,
  tone,
}: {
  label: string;
  value: string;
  bold?: boolean;
  muted?: boolean;
  tone?: "up" | "down";
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={cn("text-slate-500 dark:text-slate-400", muted && "text-xs")}>{label}</span>
      <span
        className={cn(
          "tabular-nums text-slate-900 dark:text-white",
          bold && "font-bold",
          tone === "up" && "text-emerald-600 dark:text-emerald-300",
          tone === "down" && "text-rose-600 dark:text-rose-300",
        )}
      >
        {value}
      </span>
    </div>
  );
}
