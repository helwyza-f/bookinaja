"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  MoreVertical,
  Plus,
  QrCode,
  Store,
  TriangleAlert,
} from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  selfOrderBoardLabel,
  selfOrderSpot,
  selfOrderSpotCap,
} from "@/lib/category-taxonomy";
import { cn } from "@/lib/utils";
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

// Kelola meja "Pesan di Meja" (self-order dine-in) — mirror mobile
// `tables_admin_screen.dart`. Buat meja, tampilkan/unduh QR, putar token, hapus.
// QR meng-encode URL apex `https://<apex>/table/<qr_token>` yang me-resolve tenant
// di server. Kontrol tayang (fnb_published) TIDAK diduplikasi di sini — hanya
// status + link ke halaman "Terima pesanan customer".

type TenantTable = {
  id: string;
  label: string;
  qr_token: string;
  is_active: boolean;
};

const errText = (e: unknown, fallback: string) =>
  (e as AxiosError<{ error?: string }>)?.response?.data?.error || fallback;

// Buang prefix "Meja " agar tak jadi "Meja Meja 1" (UI selalu menambahkan "Meja").
const normalizeLabel = (raw: string) =>
  raw.trim().replace(/^meja\s+/i, "").trim();

// URL apex untuk QR. Token me-resolve tenant di server, jadi cukup host apex.
const apexTableUrl = (token: string): string => {
  if (typeof window === "undefined") return "";
  const { protocol, hostname, host } = window.location;
  const isLocal =
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "lvh.me" ||
    hostname.endsWith(".lvh.me");
  if (isLocal) return `${protocol}//${host}/table/${token}`;
  const parts = hostname.split(".").filter(Boolean);
  const apex = parts.length >= 2 ? parts.slice(-2).join(".") : hostname;
  return `${protocol}//${apex}/table/${token}`;
};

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

  const [addOpen, setAddOpen] = useState(false);
  const [addLabel, setAddLabel] = useState("");
  const [adding, setAdding] = useState(false);
  const [qrTable, setQrTable] = useState<TenantTable | null>(null);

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
        // best-effort — jangan gagalkan layar bila status tak terbaca.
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

  const addTable = async () => {
    const label = normalizeLabel(addLabel);
    if (!label) return;
    setAdding(true);
    try {
      const res = await api.post("/tables", { label });
      const t = res.data as TenantTable;
      setTables((cur) => [...cur, { ...t, is_active: t.is_active !== false }]);
      toast.success(`${spotCap} ${label} ditambahkan`);
      setAddLabel("");
      setAddOpen(false);
    } catch (e) {
      toast.error(`Gagal menambah ${spot}`, { description: errText(e, "Coba lagi.") });
    } finally {
      setAdding(false);
    }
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
      !window.confirm(
        `Putar QR ${spot} "${t.label}"?\n\nQR lama akan berhenti bekerja. Cetak & tempel QR baru di ${spot}.`,
      )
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
    if (!window.confirm(`Hapus ${spot} "${t.label}"?\n\nTindakan ini tidak bisa dibatalkan.`)) return;
    try {
      await api.delete(`/tables/${t.id}`);
      setTables((cur) => cur.filter((x) => x.id !== t.id));
      toast.success(`${spotCap} dihapus`);
    } catch (e) {
      toast.error(`Gagal menghapus ${spot}`, { description: errText(e, "Coba lagi.") });
    }
  };

  const activeCount = tables.filter((t) => t.is_active).length;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-950 dark:text-white">{spotCap} &amp; QR</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Tiap {spot} punya QR sendiri untuk &ldquo;{board}&rdquo;.
          </p>
        </div>
        {tables.length > 0 && (
          <Button onClick={() => setAddOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            Tambah {spot}
          </Button>
        )}
      </div>

      {!loading && !error && <StatusStrip on={fnbPublished} hasTables={tables.length > 0} spot={spot} />}

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[68px] animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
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
      ) : tables.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 py-14 text-center dark:border-white/15">
          <QrCode className="h-12 w-12 text-slate-400" />
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">Belum ada {spot}</div>
            <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
              Customer scan QR di {spot} untuk pesan tanpa antre di kasir.
            </p>
          </div>
          <Button onClick={() => setAddOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            Tambah {spot} pertama
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="px-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {tables.length} {spot} · {activeCount} aktif
          </p>
          {tables.map((t) => (
            <div
              key={t.id}
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0f0f17]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
                <QrCode className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-slate-950 dark:text-white">
                  {spotCap} {t.label}
                </div>
                <div
                  className={cn(
                    "text-xs font-medium",
                    t.is_active ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400",
                  )}
                >
                  {t.is_active ? "Aktif" : "Nonaktif"}
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="text-blue-600 dark:text-blue-300"
                onClick={() => setQrTable(t)}
                aria-label="Lihat QR"
              >
                <QrCode className="h-5 w-5" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={`Menu ${spot}`}>
                    <MoreVertical className="h-5 w-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => void toggleActive(t)}>
                    {t.is_active ? "Nonaktifkan" : "Aktifkan"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void rotate(t)}>
                    Putar QR (token baru)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => void remove(t)}
                    className="text-red-600 focus:text-red-600 dark:text-red-400"
                  >
                    Hapus {spot}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      )}

      {/* Dialog tambah meja */}
      <Dialog open={addOpen} onOpenChange={(o) => !adding && setAddOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah {spot}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Input
              autoFocus
              value={addLabel}
              onChange={(e) => setAddLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void addTable();
              }}
              placeholder="mis. 1, A2, VIP"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ditampilkan sebagai &ldquo;{spotCap} 1&rdquo; ke pelanggan.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={adding}>
              Batal
            </Button>
            <Button onClick={() => void addTable()} disabled={adding || !normalizeLabel(addLabel)}>
              {adding ? "Menambah..." : "Tambah"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog QR */}
      <QrDialog table={qrTable} onClose={() => setQrTable(null)} spotCap={spotCap} />
    </div>
  );
}

function StatusStrip({ on, hasTables, spot }: { on: boolean; hasTables: boolean; spot: string }) {
  const title = on
    ? "Menerima pesanan customer"
    : hasTables
      ? `QR ${spot} belum berfungsi`
      : "Belum menerima pesanan customer";
  const sub = on
    ? `Customer bisa scan QR ${spot} atau pesan dari app.`
    : hasTables
      ? 'QR sudah dibuat, tapi customer yang scan akan lihat "belum menerima pesanan". Nyalakan "Terima pesanan customer" agar QR aktif.'
      : `QR ${spot} baru aktif setelah kamu nyalakan "Terima pesanan customer".`;
  return (
    <Link
      href="/admin/settings/terima-pesanan"
      className={cn(
        "flex items-center gap-3 rounded-2xl border px-4 py-3 transition",
        on
          ? "border-emerald-300 bg-emerald-50/70 hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/[0.07]"
          : "border-amber-300 bg-amber-50/70 hover:bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/[0.07]",
      )}
    >
      {on ? (
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <TriangleAlert className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
      )}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-slate-900 dark:text-white">{title}</div>
        <div className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{sub}</div>
      </div>
      <span className="flex shrink-0 items-center text-sm font-bold text-blue-600 dark:text-blue-300">
        {on ? "Atur" : "Aktifkan"}
        <ChevronRight className="h-4 w-4" />
      </span>
    </Link>
  );
}

function QrDialog({ table, onClose, spotCap }: { table: TenantTable | null; onClose: () => void; spotCap: string }) {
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

  const downloadQr = () => {
    const canvas = canvasWrapRef.current?.querySelector("canvas");
    if (!canvas || !table) return;
    const safe = (table.label.trim() || table.id).replace(/[^A-Za-z0-9_-]+/g, "-");
    const link = document.createElement("a");
    link.download = `qr-${spotCap.toLowerCase()}-${safe}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  return (
    <Dialog open={!!table} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{table ? `QR ${spotCap} ${table.label}` : `QR ${spotCap}`}</DialogTitle>
        </DialogHeader>
        {table && (
          <div className="flex flex-col items-center gap-4">
            <div ref={canvasWrapRef} className="rounded-2xl bg-white p-3">
              <QRCodeCanvas value={url} size={220} level="M" marginSize={2} />
            </div>
            <p className="text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Cetak &amp; tempel QR ini di {spotCap.toLowerCase()}. Customer scan → buka katalog (di app bila terpasang,
              atau langsung di web) → pesan tanpa antre di kasir.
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
