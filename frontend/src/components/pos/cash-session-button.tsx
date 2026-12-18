"use client";

// Kontrol sesi kas (shift) untuk Kasir web - parity penuh `cash_session_sheet.dart`
// mobile (_CashBody/_CashSheet/CashScreen). Backend (/admin/cash/*) dipakai bersama.
// Beda hardware: web tak menggerakkan printer/laci fisik, jadi "Buka laci" di sini
// hanya MENCATAT peristiwa (audit "cash_drawer_opened" + mutasi "Laci dibuka") -
// buka laci fisik tetap dari aplikasi mobile yang terhubung printer.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  LineChart,
  Loader2,
  LockOpen,
  Wallet,
} from "lucide-react";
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
import {
  CashPinDialog,
  hasPin,
  pinLengthOf,
  drawerPinMarkerFrom,
  verifyDrawerPin,
} from "@/components/pos/cash-pin-dialog";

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
  totals: { sales: number; cash_in: number; cash_out: number; refund?: number; drawer_open: number };
  needs_daily_close: boolean;
  stale: boolean;
  payments: PaymentLine[];
  sales: SaleLine[];
  unrecorded_cash_sales: number;
};

type Movement = {
  id: string;
  kind: string;
  amount: number;
  reason: string;
  created_by_name?: string;
  created_at?: string | null;
};

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const fmtClock = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

// "2 Nov, 16:43" - selaras _fmtDateTime mobile.
const fmtDateTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth() + 1]}, ${hh}:${mm}`;
};

export function useCashSession() {
  const [sessionEnabled, setSessionEnabled] = useState(false);
  const [drawerEnabled, setDrawerEnabled] = useState(false);
  const [pinCode, setPinCode] = useState("");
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
      if (settingsRes.status === "fulfilled") {
        const d = settingsRes.value.data || {};
        setSessionEnabled(Boolean(d.cash_session_enabled));
        setDrawerEnabled(Boolean(d.cash_drawer_enabled));
        setPinCode(drawerPinMarkerFrom(d));
      } else {
        setSessionEnabled(false);
        setDrawerEnabled(false);
        setPinCode("");
      }
      setSession(currentRes.status === "fulfilled" ? currentRes.value.data?.session || null : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    sessionEnabled,
    drawerEnabled,
    pinCode,
    session,
    loading,
    reload: load,
    dialogOpen,
    setDialogOpen,
  };
}

type CashSessionState = ReturnType<typeof useCashSession>;

export function CashSessionButton({ cash }: { cash: CashSessionState }) {
  // Tampil bila sesi kas ATAU laci kas aktif (keduanya pakai panel Kas ini).
  if (cash.loading || (!cash.sessionEnabled && !cash.drawerEnabled)) return null;
  const { session } = cash;
  const label = !cash.sessionEnabled ? "Kas" : session ? "Kas · shift terbuka" : "Buka shift";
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
        {label}
      </button>
      <CashSessionDialog
        open={cash.dialogOpen}
        onOpenChange={cash.setDialogOpen}
        cash={cash}
      />
    </>
  );
}

/** Banner "sesi kemarin belum ditutup" - mirror bottom-bar AppBar mobile. */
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
  cash,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cash: CashSessionState;
}) {
  const { session, pinCode, drawerEnabled, sessionEnabled, reload } = cash;
  const [step, setStep] = useState<"body" | "open" | "movement" | "openbills" | "close" | "result">("body");
  // Peringatan pra-tutup shift: bon terbuka & pembayaran menunggu verifikasi.
  const [openBills, setOpenBills] = useState<OpenBillsSummary | null>(null);
  const [checkingBills, setCheckingBills] = useState(false);
  const [movementKind, setMovementKind] = useState<"cash_in" | "cash_out">("cash_in");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [closedResult, setClosedResult] = useState<SessionView | null>(null);
  const [moves, setMoves] = useState<Movement[]>([]);
  const [movesLoading, setMovesLoading] = useState(false);
  const [pinOpen, setPinOpen] = useState(false); // gate PIN sebelum buka laci

  useEffect(() => {
    if (open) {
      setStep("body");
      setAmount("");
      setReason("");
      setClosedResult(null);
    }
  }, [open]);

  // Riwayat mutasi shift berjalan.
  const loadMoves = useCallback(async (sessionId: string) => {
    setMovesLoading(true);
    try {
      const res = await api.get(`/admin/cash/session/${sessionId}/report`);
      const list: Movement[] = Array.isArray(res.data?.movements) ? res.data.movements : [];
      setMoves(list);
    } catch {
      setMoves([]);
    } finally {
      setMovesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && step === "body" && session) void loadMoves(session.id);
    if (!session) setMoves([]);
    // Muat ulang saat total berubah (mutasi baru) - tanda tangan sesi+total.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step, session?.id, session?.totals.sales, session?.totals.cash_in, session?.totals.cash_out]);

  const gated = session?.needs_daily_close === true;

  const submitOpen = async () => {
    setSaving(true);
    try {
      await api.post("/admin/cash/session/open", { opening_float: Number(amount) || 0, note: reason });
      toast.success("Shift dibuka");
      await reload();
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
      await reload();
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
      await reload();
      setClosedResult(closed);
      setStep("result");
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menutup shift");
    } finally {
      setSaving(false);
    }
  };

  // Buka laci: web tak kick printer, hanya catat audit + mutasi "Laci dibuka".
  const doBukaLaci = async () => {
    try {
      await api.post("/admin/cash/movement", { kind: "drawer_open", amount: 0, reason: "manual" });
      toast.success("Buka laci dicatat", { description: "Laci fisik hanya terbuka dari aplikasi mobile." });
      await reload();
      if (session) await loadMoves(session.id);
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal mencatat buka laci");
    }
  };

  const onBukaLaci = () => {
    if (hasPin(pinCode)) setPinOpen(true);
    else void doBukaLaci();
  };

  return (
    <>
      {/* Saat keypad PIN (portal di atas) terbuka, klik di keypad = "di luar" dialog
          → jangan sampai menutup panel Kas. */}
      <Dialog open={open} onOpenChange={(v) => (!v && pinOpen ? undefined : onOpenChange(v))}>
        <DialogContent className="max-w-md">
          {step === "body" ? (
            <>
              <DialogHeader>
                <DialogTitle>Kas</DialogTitle>
              </DialogHeader>
              <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-0.5">
                {/* Buka laci (hardware) - parity mobile; web mencatat saja */}
                {drawerEnabled ? (
                  <Button
                    variant="outline"
                    className="w-full gap-2 border-slate-200 text-blue-600 hover:text-blue-700 dark:border-white/10 dark:text-blue-300"
                    onClick={onBukaLaci}
                  >
                    <LockOpen className="h-4 w-4" /> Buka laci
                  </Button>
                ) : null}

                {!sessionEnabled ? null : !session ? (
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
                    <div className="rounded-2xl bg-slate-50 p-4 text-sm dark:bg-white/5">
                      {session.opened_at ? (
                        <>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-400">Shift dibuka</span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {fmtDateTime(session.opened_at)}
                            </span>
                          </div>
                          <div className="my-3 border-t border-slate-200 dark:border-white/10" />
                        </>
                      ) : null}
                      <div className="space-y-2">
                        <Row label="Modal awal" value={formatIDR(session.opening_float)} />
                        <Row label="Penjualan tunai" value={formatIDR(session.totals.sales)} />
                        <Row label="Kas masuk" value={formatIDR(session.totals.cash_in)} />
                        <Row label="Kas keluar" value={`-${formatIDR(session.totals.cash_out)}`} />
                        {(session.totals.refund || 0) > 0 ? (
                          <Row label="Refund tunai" value={`-${formatIDR(session.totals.refund || 0)}`} />
                        ) : null}
                        {/* Tunai sebelum shift dibuka ikut masuk "kas seharusnya" (paritas Z-report mobile). */}
                        {session.unrecorded_cash_sales > 0 ? (
                          <Row label="Tunai di luar sesi" value={formatIDR(session.unrecorded_cash_sales)} />
                        ) : null}
                      </div>
                      <div className="my-3 border-t border-slate-200 dark:border-white/10" />
                      <Row label="Kas seharusnya" value={formatIDR(session.expected)} bold />
                    </div>
                    {gated ? (
                      <Button className="w-full" onClick={() => setStep("close")}>
                        Tutup buku kemarin
                      </Button>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-2.5">
                          <Button
                            variant="outline"
                            className="gap-1.5 border-slate-200 text-emerald-600 hover:text-emerald-700 dark:border-white/10 dark:text-emerald-300"
                            onClick={() => {
                              setMovementKind("cash_in");
                              setAmount("");
                              setReason("");
                              setStep("movement");
                            }}
                          >
                            <ArrowDownToLine className="h-4 w-4" /> Kas masuk
                          </Button>
                          <Button
                            variant="outline"
                            className="gap-1.5 border-slate-200 text-rose-600 hover:text-rose-700 dark:border-white/10 dark:text-rose-300"
                            onClick={() => {
                              setMovementKind("cash_out");
                              setAmount("");
                              setReason("");
                              setStep("movement");
                            }}
                          >
                            <ArrowUpFromLine className="h-4 w-4" /> Kas keluar
                          </Button>
                        </div>
                        <Button
                          className="w-full bg-slate-900 text-white hover:bg-slate-800 dark:bg-white/10 dark:hover:bg-white/15"
                          disabled={checkingBills}
                          onClick={async () => {
                            setAmount("");
                            setReason("");
                            // Cek bon yang belum ditutup dulu; gagal cek = lanjut tanpa peringatan.
                            setCheckingBills(true);
                            try {
                              const res = await api.get("/admin/cash/session/open-bills");
                              const ob = parseOpenBills(res.data);
                              setOpenBills(ob);
                              setStep(ob.count > 0 || ob.pending_verification > 0 ? "openbills" : "close");
                            } catch {
                              setStep("close");
                            } finally {
                              setCheckingBills(false);
                            }
                          }}
                        >
                          {checkingBills ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                          Tutup shift
                        </Button>
                      </>
                    )}

                    {/* Lihat laporan → Z-Report sesi berjalan */}
                    <Link
                      href={`/admin/reports/cash-sessions/${session.id}`}
                      onClick={() => onOpenChange(false)}
                      className="flex items-center justify-center gap-1.5 py-1 text-sm font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-300"
                    >
                      <LineChart className="h-4 w-4" /> Lihat laporan
                    </Link>

                    {/* RIWAYAT MUTASI */}
                    <div>
                      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                        Riwayat mutasi
                      </div>
                      {movesLoading && moves.length === 0 ? (
                        <div className="flex justify-center py-3">
                          <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                        </div>
                      ) : moves.length === 0 ? (
                        <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500 dark:bg-white/5 dark:text-slate-400">
                          Belum ada mutasi kas di shift ini.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
                          {moves.map((m) => (
                            <MovementRow key={m.id} m={m} />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Tanpa sesi (hanya laci aktif): akses riwayat sesi kas */}
                {!session ? (
                  <Link
                    href="/admin/reports/cash-sessions"
                    onClick={() => onOpenChange(false)}
                    className="flex items-center justify-center gap-1.5 py-1 text-sm font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-300"
                  >
                    <LineChart className="h-4 w-4" /> Lihat laporan
                  </Link>
                ) : null}
              </div>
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
                  <RupiahInput id="opening-float" value={amount} onChange={setAmount} autoFocus />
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
                  <RupiahInput id="movement-amount" value={amount} onChange={setAmount} autoFocus />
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

          {step === "openbills" && openBills ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-amber-500" />
                  Masih ada transaksi terbuka
                </DialogTitle>
                <DialogDescription>
                  Sebaiknya selesaikan dulu sebelum tutup shift supaya rekap kas & tagihan rapi.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                {openBills.count > 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm dark:border-amber-500/20 dark:bg-amber-500/10">
                    <p className="font-semibold text-amber-900 dark:text-amber-200">
                      {openBills.count} bon terbuka · {formatIDR(openBills.total)}
                    </p>
                    {openBills.outstanding > 0 ? (
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        Belum dibayar {formatIDR(openBills.outstanding)}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {openBills.pending_verification > 0 ? (
                  <p className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-700 dark:border-white/10 dark:text-slate-200">
                    {openBills.pending_verification} pembayaran menunggu verifikasi
                  </p>
                ) : null}
                {openBills.items.length > 0 ? (
                  <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-white/10 dark:border-white/10">
                    {openBills.items.map((b) => (
                      <Link
                        key={b.id}
                        href={`/admin/pos?active=${b.id}`}
                        prefetch={false}
                        onClick={() => onOpenChange(false)}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-white/5"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900 dark:text-white">
                            {b.label || b.order_number}
                          </p>
                          <p className="text-xs text-slate-500">
                            {b.order_number} · {sinceLabel(b.created_at)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-semibold text-slate-900 dark:text-white">{formatIDR(b.total)}</p>
                          {b.balance_due > 0 ? (
                            <p className="text-xs text-rose-600">sisa {formatIDR(b.balance_due)}</p>
                          ) : (
                            <p className="text-xs text-emerald-600">lunas, belum ditutup</p>
                          )}
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
              <DialogFooter className="gap-2 sm:gap-2">
                <Button variant="ghost" onClick={() => setStep("close")}>
                  Tetap tutup shift
                </Button>
                <Button asChild>
                  <Link href="/admin/pos" prefetch={false} onClick={() => onOpenChange(false)}>
                    Selesaikan dulu
                  </Link>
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
                  <RupiahInput id="counted-amount" value={amount} onChange={setAmount} autoFocus />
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
                  {(closedResult.totals.refund || 0) > 0 ? (
                    <Row label="Refund tunai" value={`-${formatIDR(closedResult.totals.refund || 0)}`} />
                  ) : null}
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

      {pinOpen ? (
        <CashPinDialog
          mode="verify"
          pinLength={pinLengthOf(pinCode)}
          subtitle="Masukkan PIN untuk membuka laci kas."
          verify={verifyDrawerPin}
          onDone={() => {
            setPinOpen(false);
            void doBukaLaci();
          }}
          onCancel={() => setPinOpen(false)}
        />
      ) : null}
    </>
  );
}

function MovementRow({ m }: { m: Movement }) {
  const { label, dot, sign, tone } = movementMeta(m.kind);
  const time = fmtDateTime(m.created_at);
  const sub = [time, m.reason].filter(Boolean).join(" · ");
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-slate-900 dark:text-white">{label}</div>
        {sub ? <div className="truncate text-xs text-slate-400">{sub}</div> : null}
      </div>
      {m.kind !== "drawer_open" ? (
        <span className={cn("shrink-0 text-sm font-bold tabular-nums", tone)}>
          {sign} {formatIDR(m.amount)}
        </span>
      ) : null}
    </div>
  );
}

function movementMeta(kind: string): { label: string; dot: string; sign: string; tone: string } {
  switch (kind) {
    case "sale":
      return { label: "Penjualan", dot: "bg-emerald-500", sign: "+", tone: "text-emerald-600 dark:text-emerald-300" };
    case "cash_in":
      return { label: "Kas masuk", dot: "bg-emerald-500", sign: "+", tone: "text-emerald-600 dark:text-emerald-300" };
    case "cash_out":
      return { label: "Kas keluar", dot: "bg-rose-500", sign: "−", tone: "text-rose-600 dark:text-rose-300" };
    case "refund":
      return { label: "Refund tunai", dot: "bg-rose-500", sign: "−", tone: "text-rose-600 dark:text-rose-300" };
    case "drawer_open":
      return { label: "Laci dibuka", dot: "bg-slate-400", sign: "", tone: "text-slate-500" };
    default:
      return { label: kind, dot: "bg-slate-400", sign: "", tone: "text-slate-500" };
  }
}

// Input nominal dengan prefix "Rp" + pemisah ribuan (selaras _AmountDialog mobile).
function RupiahInput({
  id,
  value,
  onChange,
  autoFocus,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  const display = value ? Number(value).toLocaleString("id-ID") : "";
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
        Rp
      </span>
      <Input
        id={id}
        inputMode="numeric"
        placeholder="0"
        className="pl-9 text-base font-semibold tabular-nums"
        value={display}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        autoFocus={autoFocus}
      />
    </div>
  );
}

function Row({
  label,
  value,
  bold,
  tone,
}: {
  label: string;
  value: string;
  bold?: boolean;
  tone?: "up" | "down";
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={cn(bold ? "font-bold text-slate-900 dark:text-white" : "text-slate-400")}>{label}</span>
      <span
        className={cn(
          "tabular-nums text-slate-900 dark:text-white",
          bold && "font-extrabold",
          tone === "up" && "text-emerald-600 dark:text-emerald-300",
          tone === "down" && "text-rose-600 dark:text-rose-300",
        )}
      >
        {value}
      </span>
    </div>
  );
}

type OpenBillsSummary = {
  count: number;
  total: number;
  outstanding: number;
  pending_verification: number;
  items: { id: string; order_number: string; label: string; total: number; balance_due: number; created_at: string }[];
};

function parseOpenBills(d: unknown): OpenBillsSummary {
  const o = (d || {}) as Record<string, unknown>;
  const items = (Array.isArray(o.items) ? o.items : []) as Record<string, unknown>[];
  return {
    count: Number(o.count || 0),
    total: Number(o.total || 0),
    outstanding: Number(o.outstanding || 0),
    pending_verification: Number(o.pending_verification || 0),
    items: items.map((b) => ({
      id: String(b.id || ""),
      order_number: String(b.order_number || ""),
      label: String(b.label || ""),
      total: Number(b.total || 0),
      balance_due: Number(b.balance_due || 0),
      created_at: String(b.created_at || ""),
    })),
  };
}

// "15 mnt" / "3 jam" / "2 hari" sejak bon dibuat.
function sinceLabel(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (m < 60) return `${m} mnt`;
  if (m < 1440) return `${Math.floor(m / 60)} jam`;
  return `${Math.floor(m / 1440)} hari`;
}
