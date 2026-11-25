// Drill Piutang per pelanggan — semua nota belum lunas satu pelanggan (posisi
// saat ini, lintas periode) dari /reports/receivables-customer?customer_id=.
// ?id= kosong = nota tanpa pelanggan. Filter (kanal, umur, status) & urutan
// dikerjakan di klien; tiap baris membuka detail booking / order kasir.
"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarClock, ChevronRight, MessageCircle, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { reportAsOfLabel, reportDateCell, reportPayLabel, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../../report-export-buttons";
import { ReportAsOf, ReportHeader, ReportHero, ReportPage, ReportSection } from "../../report-shell";

type Row = Record<string, unknown>;
type Channel = "all" | "booking" | "pos";
type Age = "all" | "0_7" | "8_30" | "30_plus";
type Pay = "all" | "dp" | "unpaid";
type Sort = "oldest" | "newest" | "largest";

const formatIDR = (value?: number) => `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

function daysSince(iso: unknown): number {
  const t = new Date(String(iso || "")).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((Date.now() - t) / 86_400_000));
}

function ageBucket(days: number): Exclude<Age, "all"> {
  return days <= 7 ? "0_7" : days <= 30 ? "8_30" : "30_plus";
}

function waNumber(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d.startsWith("8")) d = `62${d}`;
  return d.length >= 10 ? d : "";
}

const sel =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-slate-950 dark:text-slate-200";

export default function ReceivablesCustomerPage() {
  return (
    <Suspense fallback={null}>
      <ReceivablesCustomer />
    </Suspense>
  );
}

function ReceivablesCustomer() {
  const sp = useSearchParams();
  const customerId = sp.get("id") || "";
  const nameParam = sp.get("name") || "";

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [channel, setChannel] = useState<Channel>("all");
  const [age, setAge] = useState<Age>("all");
  const [pay, setPay] = useState<Pay>("all");
  const [sort, setSort] = useState<Sort>("oldest");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .get("/reports/receivables-customer", { params: { customer_id: customerId } })
      .then((res) => {
        if (alive) setRows(Array.isArray(res.data?.items) ? (res.data.items as Row[]) : []);
      })
      .catch(() => toast.error("Gagal memuat piutang pelanggan"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [customerId]);

  const name =
    (customerId ? String(rows[0]?.customer ?? "") || nameParam : "Tanpa pelanggan") || "Pelanggan";
  const phone = String(rows.find((r) => r.customer_phone)?.customer_phone ?? "");

  const totals = useMemo(() => {
    const amount = rows.reduce((s, r) => s + Number(r.sisa || 0), 0);
    const dp = rows.filter((r) => Number(r.paid || 0) > 0).reduce((s, r) => s + Number(r.sisa || 0), 0);
    const oldest = rows.reduce((m, r) => Math.max(m, daysSince(r.tanggal)), 0);
    return { amount, dp, oldest };
  }, [rows]);

  const view = useMemo(() => {
    const out = rows.filter((r) => {
      const isPos = String(r.tipe) === "pos";
      if (channel === "booking" && isPos) return false;
      if (channel === "pos" && !isPos) return false;
      if (age !== "all" && ageBucket(daysSince(r.tanggal)) !== age) return false;
      const paid = Number(r.paid || 0) > 0;
      if (pay === "dp" && !paid) return false;
      if (pay === "unpaid" && paid) return false;
      return true;
    });
    const t = (r: Row) => new Date(String(r.tanggal || "")).getTime() || 0;
    out.sort((a, b) =>
      sort === "largest"
        ? Number(b.sisa || 0) - Number(a.sisa || 0)
        : sort === "newest"
          ? t(b) - t(a)
          : t(a) - t(b),
    );
    return out;
  }, [rows, channel, age, pay, sort]);

  const viewTotal = view.reduce((s, r) => s + Number(r.sisa || 0), 0);
  const filtered = channel !== "all" || age !== "all" || pay !== "all";
  const hasBooking = rows.some((r) => String(r.tipe) !== "pos");
  const hasPos = rows.some((r) => String(r.tipe) === "pos");

  const wa = waNumber(phone);
  const msg = `Halo ${name}, kami ingin mengingatkan sisa tagihan Anda sebesar ${formatIDR(totals.amount)}${
    rows.length > 1 ? ` (${rows.length} nota)` : ""
  }. Terima kasih.`;

  return (
    <ReportPage>
      <ReportHeader
        title={name}
        backHref="/admin/reports/receivables"
        backLabel="Piutang"
        actions={
          <>
            {wa ? (
              <Button asChild size="sm" variant="outline" className="h-9 gap-1.5 rounded-xl border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-300">
                <a href={`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4" />
                  Tagih
                </a>
              </Button>
            ) : null}
            <ReportExportButtons disabled={loading} buildDoc={() => customerDoc(name, view)} />
          </>
        }
      />
      <ReportAsOf />
      <ReportHero
        caption="Sisa piutang"
        value={formatIDR(totals.amount)}
        sub={`${rows.length} nota belum lunas · tertua ${totals.oldest} hari${
          totals.dp > 0 ? ` · DP belum dilunasi ${formatIDR(totals.dp)}` : ""
        }${phone ? ` · ${phone}` : ""}`}
        loading={loading}
      />

      <ReportSection label="Nota belum lunas" count={view.length}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {hasBooking && hasPos ? (
            <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)} className={sel}>
              <option value="all">Semua kanal</option>
              <option value="booking">Booking</option>
              <option value="pos">Kasir</option>
            </select>
          ) : null}
          <select value={age} onChange={(e) => setAge(e.target.value as Age)} className={sel}>
            <option value="all">Semua umur</option>
            <option value="0_7">0–7 hari</option>
            <option value="8_30">8–30 hari</option>
            <option value="30_plus">&gt;30 hari</option>
          </select>
          <select value={pay} onChange={(e) => setPay(e.target.value as Pay)} className={sel}>
            <option value="all">Semua status</option>
            <option value="dp">Sudah DP</option>
            <option value="unpaid">Belum bayar</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={sel}>
            <option value="oldest">Urut: terlama</option>
            <option value="newest">Urut: terbaru</option>
            <option value="largest">Urut: sisa terbesar</option>
          </select>
        </div>

        {filtered && !loading ? (
          <div className="flex items-center justify-between px-1 pt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>
              Menampilkan {view.length} dari {rows.length} · {formatIDR(viewTotal)}
            </span>
            <button
              type="button"
              onClick={() => {
                setChannel("all");
                setAge("all");
                setPay("all");
              }}
              className="text-blue-600 hover:underline dark:text-blue-400"
            >
              Reset filter
            </button>
          </div>
        ) : null}

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white px-3 dark:border-white/10 dark:bg-[#0f0f17]">
          {loading ? (
            <div className="divide-y divide-slate-100 dark:divide-white/10">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 py-3.5">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ) : view.length === 0 ? (
            <p className="px-2 py-10 text-center text-sm text-slate-500">
              {rows.length === 0 ? "Tidak ada piutang — semua nota sudah lunas." : "Tidak ada nota yang cocok dengan filter."}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/10">
              {view.map((r, i) => (
                <NotaRow key={`${String(r.id)}-${i}`} row={r} />
              ))}
            </div>
          )}
        </div>
      </ReportSection>
    </ReportPage>
  );
}

function NotaRow({ row: r }: { row: Row }) {
  const isPos = String(r.tipe) === "pos";
  const id = String(r.id ?? "");
  const href = isPos ? `/admin/kasir/pesanan/${id}` : `/admin/bookings/${id}`;
  const days = daysSince(r.tanggal);
  const paid = Number(r.paid || 0);
  const Icon = isPos ? ShoppingBag : CalendarClock;
  const date = new Date(String(r.tanggal || ""));
  const dateLabel = Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  const resource = String(r.resource ?? "").trim();
  const title = isPos
    ? `Kasir · ${String(r.ref ?? "")}`
    : `Booking${resource && resource !== "-" ? ` · ${resource}` : ""}`;
  return (
    <Link
      href={href}
      prefetch={false}
      className="-mx-3 flex items-center gap-3 px-3 py-3.5 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
          isPos
            ? "bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300"
            : "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300",
        )}
      >
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{title}</p>
        <p className="truncate text-xs text-slate-400 dark:text-slate-500">
          {dateLabel} · {days} hari · total {formatIDR(Number(r.total || 0))}
          {paid > 0 ? ` · dibayar ${formatIDR(paid)}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn("text-sm font-bold", days > 30 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white")}>
          {formatIDR(Number(r.sisa || 0))}
        </span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
            paid > 0
              ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
              : "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300",
          )}
        >
          {paid > 0 ? "DP" : "Belum bayar"}
        </span>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
    </Link>
  );
}

function customerDoc(name: string, rows: Row[]): ReportDoc {
  const money = { numeric: true, money: true };
  return {
    sectionLabel: `Piutang · ${name}`,
    periodLabel: reportAsOfLabel(),
    tables: [
      {
        title: "Nota Belum Lunas",
        columns: [
          { label: "Tanggal" }, { label: "Kanal" }, { label: "Ref" }, { label: "Layanan" }, { label: "Status" },
          { label: "Umur (hari)", numeric: true }, { label: "Total", ...money }, { label: "Dibayar", ...money }, { label: "Sisa", ...money },
        ],
        rows: rows.map((r) => [
          reportDateCell(r.tanggal), String(r.tipe) === "pos" ? "Kasir" : "Booking", String(r.tipe) === "pos" ? String(r.ref ?? "") : "", String(r.resource ?? "") === "-" ? "" : String(r.resource ?? ""),
          reportPayLabel(r.status_bayar), daysSince(r.tanggal), Number(r.total || 0), Number(r.paid || 0), Number(r.sisa || 0),
        ]),
      },
    ],
  };
}
