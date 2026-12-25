"use client";

import { confirmAction } from "@/components/ui/confirm-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  Armchair,
  ArrowRight,
  Check,
  Copy,
  Download,
  FileDown,
  MoreVertical,
  Plus,
  ScanLine,
  Store,
  TriangleAlert,
} from "lucide-react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  selfOrderBoardLabel,
  selfOrderSpot,
  selfOrderSpotCap,
} from "@/lib/category-taxonomy";
import { cn } from "@/lib/utils";
import { getRootPortalUrl } from "@/lib/tenant";
import { batchTableLabels, formatTableLabel, nextTableNumber, storeTableLabel } from "@/lib/table-label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Kelola meja "Pesan di Meja" (self-order dine-in) - mirror mobile
// `tables_admin_screen.dart`. Buat meja, tampilkan/unduh QR, putar token, hapus.
// QR meng-encode URL apex `https://<apex>/table/<qr_token>` yang me-resolve tenant
// di server. Kontrol tayang (fnb_published) TIDAK diduplikasi di sini - hanya
// status + link ke halaman "Terima pesanan customer".

type TenantTable = {
  id: string;
  label: string;
  qr_token: string;
  is_active: boolean;
};

const errText = (e: unknown, fallback: string) =>
  (e as AxiosError<{ error?: string }>)?.response?.data?.error || fallback;

// Token resolves inside the same environment that generated the QR.
const apexTableUrl = (token: string) => getRootPortalUrl(`/table/${encodeURIComponent(token)}`);

// Wordmark kecil Bookinaja - sama spt baris "powered by" di nota (mirror kPoweredBy mobile).
const POWERED_BY = "powered by Bookinaja";

export default function TablesAdminPage() {
  const { offersSelfOrder: selfOrderOn } = useAdminSession();
  // Self-order belum aktif → arahkan ke pengaturan untuk mengaktifkannya dulu
  // (opt-in), bukan "tak tersedia" permanen.
  if (selfOrderOn === false) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-500/10 text-slate-500">
          <Store className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">Self-order belum aktif</h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          Aktifkan fitur self-order dulu untuk membuat QR pemesanan di meja/titik.
        </p>
        <Link
          href="/admin/settings/terima-pesanan"
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
        >
          Aktifkan self-order
          <ArrowRight className="h-4 w-4" />
        </Link>
      </main>
    );
  }
  return <TablesAdminInner />;
}

function TablesAdminInner() {
  const { tenantCategory } = useAdminSession();
  const spot = selfOrderSpot(tenantCategory); // "meja" | "titik"
  const spotCap = selfOrderSpotCap(tenantCategory); // "Meja" | "Titik"
  const board = selfOrderBoardLabel(tenantCategory); // "Pesan di Meja" | "Pesan Mandiri"
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tables, setTables] = useState<TenantTable[]>([]);
  const [fnbPublished, setFnbPublished] = useState(false);

  const { tenantName } = useAdminSession();
  const [addOpen, setAddOpen] = useState(false);
  const [qrTable, setQrTable] = useState<TenantTable | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const listRes = await api.get("/tables");
      const rows = Array.isArray(listRes.data) ? listRes.data : [];
      setTables(
        rows.map((r: Record<string, unknown>) => ({
          id: String(r.id ?? ""),
          label: String(r.label ?? ""),
          qr_token: String(r.qr_token ?? ""),
          is_active: r.is_active === undefined || r.is_active === null ? true : r.is_active === true,
        })),
      );
      try {
        const prof = await api.get("/admin/profile");
        setFnbPublished(prof.data?.fnb_published === true);
      } catch {
        // best-effort - jangan gagalkan layar bila status tak terbaca.
      }
    } catch (e) {
      setError(errText(e, `Gagal memuat ${spot}`));
    } finally {
      setLoading(false);
    }
  }, [spot]);

  useEffect(() => {
    void load();
  }, [load]);

  // Tambah satu / sekaligus (mirror _addDialog mobile): berurutan, berhenti
  // di kegagalan pertama, sisanya tetap tersimpan.
  const addTables = async (labels: string[]) => {
    const added: TenantTable[] = [];
    let failed: string | null = null;
    for (const raw of labels) {
      const label = storeTableLabel(raw, spotCap);
      if (!label) continue;
      try {
        const res = await api.post("/tables", { label });
        const t = res.data as TenantTable;
        added.push({ ...t, is_active: t.is_active !== false });
      } catch (e) {
        failed = errText(e, "Coba lagi.");
        break;
      }
    }
    setTables((cur) => [...cur, ...added]);
    if (added.length) {
      toast.success(added.length === 1 ? `${formatTableLabel(added[0].label, spotCap)} ditambahkan` : `${added.length} ${spot} ditambahkan`);
    }
    if (failed) toast.error("Sebagian gagal ditambah", { description: failed });
  };

  const toggleActive = async (t: TenantTable) => {
    try {
      const res = await api.put(`/tables/${t.id}`, { label: t.label, is_active: !t.is_active });
      const updated = res.data as TenantTable;
      setTables((cur) => cur.map((x) => (x.id === t.id ? updated : x)));
    } catch (e) {
      toast.error(`Gagal memperbarui ${spot}`, { description: errText(e, "Coba lagi.") });
    }
  };

  const rotate = async (t: TenantTable) => {
    if (
      !(await confirmAction({ title: `Ganti QR ${spot} "${t.label}"?`, description: `QR lama akan berhenti bekerja. Cetak dan tempel QR baru di ${spot}.`, confirmLabel: "Ganti QR", destructive: true }))
    )
      return;
    try {
      const res = await api.post(`/tables/${t.id}/rotate`);
      const updated = res.data as TenantTable;
      setTables((cur) => cur.map((x) => (x.id === t.id ? updated : x)));
      toast.success("QR baru dibuat");
      setQrTable(updated);
    } catch (e) {
      toast.error("Gagal memutar QR", { description: errText(e, "Coba lagi.") });
    }
  };

  const remove = async (t: TenantTable) => {
    if (!(await confirmAction({ title: `Hapus ${spot} "${t.label}"?`, description: "Tindakan ini tidak bisa dibatalkan.", confirmLabel: "Hapus", destructive: true }))) return;
    try {
      await api.delete(`/tables/${t.id}`);
      setTables((cur) => cur.filter((x) => x.id !== t.id));
      toast.success(`${spotCap} dihapus`);
    } catch (e) {
      toast.error(`Gagal menghapus ${spot}`, { description: errText(e, "Coba lagi.") });
    }
  };

  // Unduh semua QR - satu poster per halaman di jendela cetak (Simpan sbg PDF),
  // padanan PDF "Unduh semua QR" mobile.
  const printAll = () => {
    const html = printRef.current?.innerHTML;
    if (!html) return;
    const w = window.open("", "_blank");
    if (!w) {
      toast.error("Pop-up diblokir browser");
      return;
    }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>QR ${spotCap}</title><style>
      @page{size:A5;margin:0}*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;color:#0D1526}
      .p{height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;page-break-after:always;padding:32px;text-align:center}
      .t{font-size:13px;letter-spacing:.2em;text-transform:uppercase;color:#475069;font-weight:700}
      .l{font-size:44px;font-weight:800}.q{padding:18px;border:2px solid #E2E6EE;border-radius:24px}
      .h{font-size:14px;color:#475069;max-width:280px;line-height:1.5}.b{font-size:11px;color:#8A93A8}
    </style></head><body>${html}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };

  const byLabel = new Intl.Collator("id", { numeric: true, sensitivity: "base" });
  const sortedTables = [...tables].sort((a, b) =>
    byLabel.compare(formatTableLabel(a.label, spotCap), formatTableLabel(b.label, spotCap)),
  );
  const activeCount = tables.filter((t) => t.is_active).length;
  const step1 = tables.length > 0;
  const done = (step1 ? 2 : 0) + (fnbPublished ? 1 : 0);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-lg font-semibold text-slate-950 dark:text-white">{spotCap} &amp; QR</h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Tiap {spot} punya QR sendiri untuk &ldquo;{board}&rdquo;.
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="aspect-[0.78] animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 py-12 text-center dark:border-white/10">
          <TriangleAlert className="h-10 w-10 text-red-500" />
          <p className="max-w-xs text-sm text-slate-600 dark:text-slate-300">{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : (
        <>
          {step1 && fnbPublished ? (
            <div className="flex items-center gap-3 rounded-2xl bg-gradient-to-br from-[var(--bookinaja-600)] to-[#12224A] p-4 text-white">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
                <ScanLine className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-bold">{board} aktif</div>
                <div className="text-xs text-white/70">
                  Customer scan QR di {spot} → pesan langsung, tanpa antre di kasir.
                </div>
              </div>
              <Link href="/admin/settings/terima-pesanan" className="text-sm font-semibold text-white/90 hover:text-white">
                Atur
              </Link>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
              <div className="flex items-center justify-between">
                <div className="text-[15px] font-bold text-slate-950 dark:text-white">Siapkan {board}</div>
                <div className="text-sm font-bold text-[var(--bookinaja-600)]">{done}/3</div>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                <div className="h-full rounded-full bg-[var(--bookinaja-600)] transition-all" style={{ width: `${(done / 3) * 100}%` }} />
              </div>
              <div className="mt-3 space-y-3">
                <SetupStep n={1} done={step1} title={`Tambah ${spot}`} sub={`Buat semua ${spot} sekaligus, mis. 1–10.`}
                  action={step1 ? undefined : { label: "Tambah", onClick: () => setAddOpen(true) }} />
                <SetupStep n={2} done={step1} title="Cetak & tempel QR" sub={`Satu QR per ${spot}, unduh semua jadi satu PDF.`}
                  action={step1 ? { label: "Unduh PDF", onClick: printAll } : undefined} />
                <SetupStep n={3} done={fnbPublished} title="Nyalakan terima pesanan" sub="QR baru berfungsi setelah ini aktif."
                  action={fnbPublished ? undefined : { label: "Aktifkan", href: "/admin/settings/terima-pesanan" }} />
              </div>
            </div>
          )}

          {tables.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center dark:border-white/10 dark:bg-[#0f0f17]">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-white/10">
                <Armchair className="h-8 w-8" />
              </span>
              <div className="mt-3 text-[15px] font-bold text-slate-950 dark:text-white">Belum ada {spot}</div>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
                Tiap {spot} punya QR sendiri. Customer scan QR di {spot} untuk pesan tanpa antre di kasir.
              </p>
              <Button onClick={() => setAddOpen(true)} className="mt-4 gap-2">
                <Plus className="h-4 w-4" />
                Tambah {spot}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {tables.length} {spot} · {activeCount} aktif
                </p>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={printAll} className="gap-1.5 text-[var(--bookinaja-600)]">
                    <FileDown className="h-4 w-4" />
                    Unduh semua QR
                  </Button>
                  <Button size="sm" onClick={() => setAddOpen(true)} className="gap-1.5">
                    <Plus className="h-4 w-4" />
                    Tambah {spot}
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {sortedTables.map((t) => (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setQrTable(t)}
                    onKeyDown={(e) => e.key === "Enter" && setQrTable(t)}
                    className="flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-3 pr-1 transition hover:border-[var(--bookinaja-300)] dark:border-white/10 dark:bg-[#0f0f17]"
                  >
                    <div className={cn("mr-2 flex justify-center rounded-xl bg-white p-1", !t.is_active && "opacity-30")}>
                      <QRCodeSVG value={apexTableUrl(t.qr_token)} size={256} className="h-auto w-full" level="M" marginSize={4} />
                    </div>
                    <div className="mt-2 flex items-center">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-slate-950 dark:text-white">
                          {formatTableLabel(t.label, spotCap)}
                        </div>
                        <div className={cn("text-xs font-semibold", t.is_active ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400")}>
                          {t.is_active ? "Aktif" : "Nonaktif"}
                        </div>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-400" aria-label={`Menu ${spot}`}>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem onClick={() => setQrTable(t)}>Unduh QR</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => void toggleActive(t)}>
                            {t.is_active ? "Nonaktifkan" : "Aktifkan"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => void rotate(t)}>Putar QR (token baru)</DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => void remove(t)}
                            className="text-red-600 focus:text-red-600 dark:text-red-400"
                          >
                            Hapus {spot}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Sumber halaman cetak "Unduh semua QR" (tersembunyi). */}
      <div ref={printRef} className="hidden">
        {sortedTables.map((t) => (
          <div key={t.id} className="p">
            <div className="t">{tenantName}</div>
            <div className="l">
              {formatTableLabel(t.label, spotCap)}
            </div>
            <div className="q">
              <QRCodeSVG value={apexTableUrl(t.qr_token)} size={260} level="M" marginSize={4} />
            </div>
            <div className="h">Scan untuk lihat menu &amp; pesan langsung dari {spot}, tanpa antre di kasir.</div>
            <div className="b">{POWERED_BY}</div>
          </div>
        ))}
      </div>

      <AddTablesDialog
        key={addOpen ? "open" : "closed"}
        open={addOpen}
        onOpenChange={setAddOpen}
        spot={spot}
        spotCap={spotCap}
        existing={tables.map((t) => t.label.toLowerCase())}
        onSubmit={addTables}
      />

      <QrDialog table={qrTable} onClose={() => setQrTable(null)} spotCap={spotCap} tenantName={tenantName} />
    </div>
  );
}

function SetupStep({
  n,
  done,
  title,
  sub,
  action,
}: {
  n: number;
  done: boolean;
  title: string;
  sub: string;
  action?: { label: string; onClick?: () => void; href?: string };
}) {
  const btn = "shrink-0 rounded-lg bg-[var(--bookinaja-50)] px-3 py-1.5 text-xs font-bold text-[var(--bookinaja-700)] hover:bg-[var(--bookinaja-100)] dark:bg-white/10 dark:text-white";
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-xs font-bold",
          done ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
        )}
      >
        {done ? <Check className="h-4 w-4" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn("text-sm font-bold", done ? "text-slate-400 line-through" : "text-slate-950 dark:text-white")}>
          {title}
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400">{sub}</div>
      </div>
      {action ? (
        action.href ? (
          <Link href={action.href} className={btn}>
            {action.label}
          </Link>
        ) : (
          <button type="button" onClick={action.onClick} className={btn}>
            {action.label}
          </button>
        )
      ) : null}
    </div>
  );
}

// Tambah meja: "Sekaligus" (rentang nomor) atau "Satu" - mirror _TableFormSheet mobile.
function AddTablesDialog({
  open,
  onOpenChange,
  spot,
  spotCap,
  existing,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  spot: string;
  spotCap: string;
  existing: string[];
  onSubmit: (labels: string[]) => Promise<void>;
}) {
  const [bulk, setBulk] = useState(existing.length === 0);
  const [single, setSingle] = useState("");
  const [prefixInput, setPrefixInput] = useState(spotCap);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prefix = prefixInput.trim() || spotCap;
  const nextNumber = nextTableNumber(existing, prefix, spotCap);
  const start = from ?? String(nextNumber);
  const end = to ?? String(nextNumber + 9);
  const bulkLabels = batchTableLabels(existing, prefix, spotCap, start, end);
  const singleLabel = formatTableLabel(single, spotCap);
  const duplicateSingle = existing.some((label) =>
    formatTableLabel(label, spotCap).toLowerCase() === singleLabel.toLowerCase(),
  );
  const canSubmit = bulk ? bulkLabels.length > 0 : Boolean(singleLabel && !duplicateSingle);

  const submit = async () => {
    if (!canSubmit || busy) return;
    setBusy(true);
    await onSubmit(bulk ? bulkLabels : [singleLabel]);
    setBusy(false);
    onOpenChange(false);
  };

  const seg = (on: boolean) =>
    cn(
      "flex-1 rounded-[10px] py-2 text-sm font-bold transition",
      on ? "bg-white text-slate-950 shadow-sm dark:bg-white/15 dark:text-white" : "text-slate-400",
    );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tambah {spot}</DialogTitle>
        </DialogHeader>
        <div className="flex rounded-xl bg-slate-100 p-[3px] dark:bg-white/5">
          <button type="button" className={seg(bulk)} onClick={() => setBulk(true)}>
            Sekaligus
          </button>
          <button type="button" className={seg(!bulk)} onClick={() => setBulk(false)}>
            Satu {spot}
          </button>
        </div>
        {bulk ? (
          <div className="space-y-2">
            <label htmlFor="table-prefix" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Awalan nama
            </label>
            <Input
              id="table-prefix"
              maxLength={40}
              value={prefixInput}
              onChange={(e) => {
                setPrefixInput(e.target.value);
                setFrom(null);
                setTo(null);
              }}
              placeholder={spotCap}
            />
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Nomor {spot}</div>
            <div className="flex items-center gap-3">
              <Input inputMode="numeric" value={start} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ""))} placeholder="Dari" />
              <span className="text-sm text-slate-500">sampai</span>
              <Input
                inputMode="numeric"
                value={end}
                onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && void submit()}
                placeholder="Sampai"
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {bulkLabels.length === 0
                ? "Periksa rentang (maks. 100) atau pilih nomor yang belum dipakai."
                : `${bulkLabels.length} QR akan dibuat, mulai dari ${bulkLabels[0]} sampai ${bulkLabels.at(-1)}. Nama yang sudah ada dilewati.`}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Nomor / kode {spot}</div>
            <Input
              autoFocus
              value={single}
              onChange={(e) => setSingle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void submit()}
              maxLength={50}
              placeholder={`mis. ${spotCap} 1, Teras 2, VIP`}
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {duplicateSingle ? "Nama ini sudah dipakai." : `Pelanggan melihat “${singleLabel || `${spotCap} 1`}”.`}
            </p>
          </div>
        )}
        <Button onClick={() => void submit()} disabled={!canSubmit || busy} className="w-full">
          {busy ? "Menambah..." : bulk && bulkLabels.length ? `Tambah ${bulkLabels.length} ${spot}` : "Tambah"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function QrDialog({
  table,
  onClose,
  spotCap,
  tenantName,
}: {
  table: TenantTable | null;
  onClose: () => void;
  spotCap: string;
  tenantName: string;
}) {
  const canvasWrapRef = useRef<HTMLDivElement>(null);
  const url = table ? apexTableUrl(table.qr_token) : "";

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Tautan QR disalin");
    } catch {
      toast.error("Gagal menyalin tautan");
    }
  };

  // Unduh poster (mirror buildTableQrPoster mobile): nama bisnis, QR polos,
  // label meja, instruksi, wordmark kecil "powered by Bookinaja".
  const downloadQr = () => {
    const qr = canvasWrapRef.current?.querySelector("canvas");
    if (!qr || !table) return;
    const W = 1080;
    const H = 1500;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d");
    if (!g) return;
    const font = (px: number, weight: number) => `${weight} ${px}px Inter, system-ui, sans-serif`;
    const center = (text: string, y: number, px: number, weight: number, color: string) => {
      g.font = font(px, weight);
      g.fillStyle = color;
      g.textAlign = "center";
      g.textBaseline = "top";
      g.fillText(text, W / 2, y, W - 144);
    };
    g.fillStyle = "#FFFFFF";
    g.fillRect(0, 0, W, H);
    // Nama bisnis (brand tenant di atas)
    let y = 110;
    if (tenantName.trim()) {
      center(tenantName.trim(), y, 44, 800, "#2F6BFF");
      y += 100;
    }
    // Kartu QR polos
    const cardW = 800;
    const cardX = (W - cardW) / 2;
    const cardY = y;
    g.strokeStyle = "#E2E6EE";
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(cardX, cardY, cardW, cardW, 28);
    g.stroke();
    g.drawImage(qr, cardX + 40, cardY + 40, 720, 720);
    y = cardY + cardW + 56;
    center(formatTableLabel(table.label, spotCap), y, 76, 900, "#0D1526");
    y += 104;
    center(`Scan untuk lihat menu & pesan langsung dari ${spotCap.toLowerCase()}, tanpa antre di kasir.`, y, 28, 500, "#8A93A8");
    center(POWERED_BY, H - 80, 26, 600, "#8A93A8");

    const safe = (table.label.trim() || table.id).replace(/[^A-Za-z0-9_-]+/g, "-");
    const link = document.createElement("a");
    link.download = `qr-${spotCap.toLowerCase()}-${safe}.png`;
    link.href = c.toDataURL("image/png");
    link.click();
  };

  return (
    <Dialog open={!!table} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{table ? `QR ${formatTableLabel(table.label, spotCap)}` : `QR ${spotCap}`}</DialogTitle>
        </DialogHeader>
        {table && (
          <div className="flex flex-col items-center gap-4">
            <div ref={canvasWrapRef} className="rounded-2xl bg-white p-3">
              <QRCodeCanvas value={url} size={720} level="M" marginSize={4} style={{ width: 220, height: 220 }} />
              <div className="mt-2 text-center text-[11px] font-semibold text-slate-400">{POWERED_BY}</div>
            </div>
            <p className="text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Tempel QR ini di {spotCap.toLowerCase()}. Pelanggan memindai dengan kamera HP untuk membuka menu di browser.
            </p>
            <div className="flex w-full items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 dark:bg-white/[0.06]">
              <span className="min-w-0 flex-1 truncate text-xs text-slate-600 dark:text-slate-300">
                {url}
              </span>
              <button
                type="button"
                onClick={() => void copyLink()}
                className="shrink-0 text-blue-600 dark:text-blue-300"
                aria-label="Salin tautan"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Tutup
          </Button>
          <Button onClick={downloadQr} className="gap-2">
            <Download className="h-4 w-4" />
            Unduh QR
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
