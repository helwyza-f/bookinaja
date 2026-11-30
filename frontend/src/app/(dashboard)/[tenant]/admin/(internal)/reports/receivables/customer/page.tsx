// Drill Piutang per pelanggan — semua nota belum lunas satu pelanggan (posisi
// saat ini, lintas periode) dari /reports/receivables-customer?customer_id=.
// ?id= kosong = nota tanpa pelanggan. Filter (kanal, umur, status) & urutan
// dikerjakan di klien; tiap baris membuka detail booking / order kasir.
"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, ChevronRight, Send, SlidersHorizontal } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import api from "@/lib/api";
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
    const t = (r: Row) => new Date(String(r.tanggal || "").replace(" ", "T")).getTime() || 0;
    out.sort((a, b) =>
      sort === "largest"
        ? Number(b.sisa || 0) - Number(a.sisa || 0)
        : sort === "newest"
          ? t(b) - t(a)
          : t(a) - t(b),
    );
    return out;
  }, [rows, channel, age, pay, sort]);

  const filtered = channel !== "all" || age !== "all" || pay !== "all" || sort !== "oldest";
  const hasBooking = rows.some((r) => String(r.tipe) !== "pos");
  const hasPos = rows.some((r) => String(r.tipe) === "pos");

  const groups: { head: string; value: string; set: (v: string) => void; opts: [string, string][] }[] = [
    { head: "Urutkan", value: sort, set: (v) => setSort(v as Sort), opts: [["oldest", "Terlama dulu"], ["newest", "Terbaru dulu"], ["largest", "Sisa terbesar"]] },
    { head: "Umur", value: age, set: (v) => setAge(v as Age), opts: [["all", "Semua"], ["0_7", "0–7 hari"], ["8_30", "8–30 hari"], ["30_plus", "Lewat 30 hari"]] },
    { head: "Status bayar", value: pay, set: (v) => setPay(v as Pay), opts: [["all", "Semua"], ["dp", "Sudah DP"], ["unpaid", "Belum bayar"]] },
    ...(hasBooking && hasPos
      ? [{ head: "Kanal", value: channel, set: (v: string) => setChannel(v as Channel), opts: [["all", "Semua"], ["booking", "Booking"], ["pos", "Kasir"]] as [string, string][] }]
      : []),
  ];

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
        actions={<ReportExportButtons disabled={loading} buildDoc={() => customerDoc(name, view)} />}
      />
      <ReportAsOf />
      <ReportHero
        caption="Sisa piutang"
        value={formatIDR(totals.amount)}
        sub={[`${rows.length} nota`, totals.oldest > 0 ? `tertua ${totals.oldest} hari` : "", phone]
          .filter(Boolean)
          .join(" · ")}
        loading={loading}
      />
      {wa && totals.amount > 0 ? (
        <a
          href={`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-11 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-slate-950 dark:text-emerald-300"
        >
          <Send className="h-4 w-4" />
          Tagih via WhatsApp
        </a>
      ) : null}

      <ReportSection label="Nota belum lunas" count={view.length}>
        <div className="flex items-center justify-end gap-2">
          {filtered ? (
            <button
              type="button"
              onClick={() => {
                setChannel("all");
                setAge("all");
                setPay("all");
                setSort("oldest");
              }}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Reset
            </button>
          ) : null}
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Urutkan & filter"
                className={cn(
                  "relative flex h-9 w-9 items-center justify-center rounded-xl border transition",
                  filtered
                    ? "border-blue-600 bg-blue-50 text-blue-600 dark:bg-blue-500/10"
                    : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950",
                )}
              >
                <SlidersHorizontal className="h-4 w-4" />
                  {filtered ? <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600 ring-2 ring-white dark:ring-slate-950" /> : null}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-[70vh] w-56 overflow-y-auto p-1.5">
              {groups.map((g) => (
                <div key={g.head} className="py-1">
                  <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g.head}</p>
                  {g.opts.map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => g.set(key)}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-sm transition ${g.value === key ? "bg-blue-50 font-semibold text-blue-600 dark:bg-blue-500/10 dark:text-blue-300" : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5"}`}
                    >
                      {label}
                      {g.value === key ? <Check className="h-4 w-4 text-blue-600" /> : null}
                    </button>
                  ))}
                </div>
              ))}
            </PopoverContent>
          </Popover>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white px-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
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

// Baris nota ringkas (= mobile): nama pelanggan tak diulang; kiri layanan +
// tanggal·umur, kanan sisa + status bayar.
function NotaRow({ row: r }: { row: Row }) {
  const isPos = String(r.tipe) === "pos";
  const id = String(r.id ?? "");
  const href = isPos ? `/admin/kasir/pesanan/${id}` : `/admin/bookings/${id}`;
  const days = daysSince(r.tanggal);
  const paid = Number(r.paid || 0);
  const date = new Date(String(r.tanggal || ""));
  const dateLabel = Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  const resource = String(r.resource ?? "").trim();
  const title = isPos ? `Order kasir${r.ref ? ` · ${String(r.ref)}` : ""}` : resource && resource !== "-" ? resource : "Booking";
  return (
    <Link
      href={href}
      prefetch={false}
      className="-mx-4 flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{title}</p>
        <p className="text-xs text-slate-500">
          {[dateLabel, days === 0 ? "hari ini" : `${days} hari`].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("text-sm font-bold", days > 30 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white")}>
          {formatIDR(Number(r.sisa || 0))}
        </p>
        <p className="text-xs text-slate-500">{paid > 0 ? `DP ${formatIDR(paid)}` : "Belum bayar"}</p>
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
        rows: [...rows.map((r) => [
          reportDateCell(r.tanggal), String(r.tipe) === "pos" ? "Kasir" : "Booking", String(r.tipe) === "pos" ? String(r.ref ?? "") : "", String(r.resource ?? "") === "-" ? "" : String(r.resource ?? ""),
          reportPayLabel(r.status_bayar), daysSince(r.tanggal), Number(r.total || 0), Number(r.paid || 0), Number(r.sisa || 0),
        ]),
        // Baris jumlah total di akhir tabel (diminta tenant utk PDF tagihan).
        ...(rows.length > 0
          ? [[
              `Total (${rows.length} nota)`, "", "", "", "", "",
              rows.reduce((a, r) => a + Number(r.total || 0), 0),
              rows.reduce((a, r) => a + Number(r.paid || 0), 0),
              rows.reduce((a, r) => a + Number(r.sisa || 0), 0),
            ]]
          : [])],
      },
    ],
  };
}
