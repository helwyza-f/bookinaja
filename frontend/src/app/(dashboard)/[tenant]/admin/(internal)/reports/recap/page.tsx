"use client";

// Rekap Bulanan — kartu 9:16 (1080×1920) yang layak dibagikan ke Story/WA.
// Paritas MonthlyRecapScreen mobile (isi & tata letak sama). Kartu digambar di
// <canvas> → pratinjau = persis gambar yang diunduh/dibagikan.
// Sumber: GET /reports/monthly-recap?month=YYYY-MM.

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ReportHeader } from "../report-shell";

type Recap = Record<string, unknown>;

const MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const W = 1080;
const H = 1920;
const num = (v: unknown) => Number(v || 0);
const str = (v: unknown) => String(v ?? "").trim();
const fmtNum = (v: number) => new Intl.NumberFormat("id-ID").format(Math.round(v));
const fmtRp = (v: number) => `Rp ${fmtNum(v)}`;

function initialMonth(): Date {
  const now = new Date();
  // Awal bulan (tgl 1–3) → bulan lalu yang sudah lengkap.
  return now.getDate() <= 3 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawRecap(ctx: CanvasRenderingContext2D, d: Recap, monthLabel: string, hideRevenue: boolean, partial: boolean) {
  const u = W / 360; // skala sama dgn kartu mobile (lebar acuan 360)
  const pad = 24 * u;
  const font = (w: number, s: number) => `${w} ${s * u}px Inter, "Helvetica Neue", Arial, sans-serif`;
  const white = "#FFFFFF";
  const dim = "rgba(255,255,255,0.7)";

  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#1C47C9");
  g.addColorStop(1, "#12224A");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "top";

  // Header
  ctx.fillStyle = dim;
  ctx.font = font(800, 11);
  ctx.fillText(`REKAP ${monthLabel.toUpperCase()}${partial ? " · SEJAUH INI" : ""}`, pad, pad);
  ctx.fillStyle = white;
  ctx.font = font(900, 24);
  ctx.fillText(fitText(ctx, str(d.tenant_name), W - pad * 2), pad, pad + 20 * u);

  // Angka utama
  const bookings = num(d.bookings);
  const orders = num(d.orders);
  const main = bookings > 0 ? bookings : orders;
  const prevMain = bookings > 0 ? num(d.prev_bookings) : num(d.prev_orders);
  const growth = prevMain > 0 ? Math.round(((main - prevMain) / prevMain) * 100) : null;
  let y = 180 * u;
  ctx.font = font(900, 84);
  ctx.fillText(fmtNum(main), pad, y);
  y += 88 * u;
  ctx.font = font(700, 18);
  ctx.fillText(`${bookings > 0 ? "booking" : "pesanan"} bulan ini`, pad, y);
  y += 30 * u;
  if (growth != null && growth !== 0) {
    const label = `${growth > 0 ? "▲" : "▼"} ${Math.abs(growth)}% dari bulan lalu`;
    ctx.font = font(800, 12);
    const w = ctx.measureText(label).width + 20 * u;
    ctx.fillStyle = growth > 0 ? "rgba(18,183,106,0.25)" : "rgba(240,68,56,0.25)";
    roundRect(ctx, pad, y, w, 24 * u, 12 * u);
    ctx.fill();
    ctx.fillStyle = white;
    ctx.fillText(label, pad + 10 * u, y + 6 * u);
  }

  // Grid statistik (2 kolom)
  const stats: [string, string][] = [
    ["pelanggan dilayani", fmtNum(num(d.customers))],
    ["pelanggan baru", fmtNum(num(d.new_customers))],
  ];
  if (bookings > 0 && num(d.hours) > 0) stats.push(["jam terpakai", fmtNum(num(d.hours))]);
  if (bookings > 0 && orders > 0) stats.push(["pesanan kasir", fmtNum(orders)]);
  if (!hideRevenue) stats.push(["omzet", fmtRp(num(d.revenue))]);
  const shown = stats.slice(0, 4);
  const gap = 10 * u;
  const cw = (W - pad * 2 - gap) / 2;
  const ch = 64 * u;
  const rows = Math.ceil(shown.length / 2);
  const highlights: [string, string][] = [];
  const hour = num(d.busiest_hour);
  if (str(d.top_resource)) highlights.push(["Paling diminati", str(d.top_resource)]);
  if (str(d.top_item)) highlights.push(["Terlaris", str(d.top_item)]);
  if (str(d.busiest_day))
    highlights.push(["Paling ramai", `${str(d.busiest_day)}${hour >= 0 && d.busiest_hour != null ? `, ${String(hour).padStart(2, "0")}.00` : ""}`]);
  if (str(d.top_customer) && num(d.top_customer_visits) > 1)
    highlights.push(["Pelanggan setia", `${str(d.top_customer)} · ${num(d.top_customer_visits)}×`]);
  const hl = highlights.slice(0, 3);

  const footerY = H - pad - 14 * u;
  const hlTop = footerY - 30 * u - hl.length * 26 * u;
  const gridTop = hlTop - 16 * u - rows * ch - (rows - 1) * gap;
  shown.forEach(([label, value], i) => {
    const x = pad + (i % 2) * (cw + gap);
    const yy = gridTop + Math.floor(i / 2) * (ch + gap);
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    roundRect(ctx, x, yy, cw, ch, 14 * u);
    ctx.fill();
    ctx.fillStyle = white;
    ctx.font = font(900, 22);
    ctx.fillText(fitText(ctx, value, cw - 24 * u), x + 12 * u, yy + 12 * u);
    ctx.fillStyle = dim;
    ctx.font = font(600, 11);
    ctx.fillText(label, x + 12 * u, yy + 42 * u);
  });

  hl.forEach(([label, value], i) => {
    const yy = hlTop + i * 26 * u;
    ctx.fillStyle = "#FBE2B0";
    ctx.font = font(900, 13);
    ctx.fillText("★", pad, yy);
    ctx.fillStyle = dim;
    ctx.font = font(600, 12);
    ctx.fillText(label, pad + 24 * u, yy + 1 * u);
    const lw = ctx.measureText(`${label}  `).width;
    ctx.fillStyle = white;
    ctx.font = font(800, 13);
    ctx.fillText(fitText(ctx, value, W - pad * 2 - 24 * u - lw), pad + 24 * u + lw, yy);
  });

  // Footer
  ctx.fillStyle = dim;
  ctx.font = font(600, 11);
  ctx.fillText(str(d.tenant_slug) ? `${str(d.tenant_slug)}.bookinaja.com` : "Terima kasih!", pad, footerY);
  ctx.font = font(700, 10);
  const brand = "dibuat dengan Bookinaja";
  ctx.fillText(brand, W - pad - ctx.measureText(brand).width, footerY + 1 * u);
}

export default function MonthlyRecapPage() {
  const [month, setMonth] = useState<Date>(initialMonth);
  const [data, setData] = useState<Recap | null>(null);
  const [loading, setLoading] = useState(true);
  const [hideRevenue, setHideRevenue] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
  const monthLabel = `${MONTHS[month.getMonth()]} ${month.getFullYear()}`;
  const now = new Date();
  const isCurrent = month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/reports/monthly-recap", { params: { month: key } });
      setData((res.data || {}) as Recap);
    } catch {
      setData(null);
      toast.error("Gagal memuat rekap");
    } finally {
      setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !data) return;
    void document.fonts?.ready.then(() => drawRecap(ctx, data, monthLabel, hideRevenue, isCurrent));
  }, [data, monthLabel, hideRevenue, isCurrent]);

  const toBlob = () =>
    new Promise<Blob>((resolve, reject) =>
      canvasRef.current?.toBlob((b) => (b ? resolve(b) : reject(new Error("render gagal"))), "image/png"),
    );

  const download = async () => {
    const blob = await toBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rekap-${key}.png`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const share = async () => {
    try {
      const blob = await toBlob();
      const file = new File([blob], `rekap-${key}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        await download();
      }
    } catch {
      /* dibatalkan */
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <ReportHeader title="Rekap Bulanan" />
      <div className="flex items-center justify-between rounded-full border border-slate-200 bg-white px-2 py-1 dark:border-white/10 dark:bg-white/[0.03]">
        <Button variant="ghost" size="icon" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-extrabold text-slate-900 dark:text-white">{monthLabel}</span>
        <Button
          variant="ghost"
          size="icon"
          disabled={isCurrent}
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="mx-auto w-full max-w-[360px]">
        <div className="relative aspect-[9/16] overflow-hidden rounded-[20px] bg-slate-100 shadow-lg dark:bg-white/5">
          <canvas ref={canvasRef} width={W} height={H} className="h-full w-full" />
          {loading ? <div className="absolute inset-0 animate-pulse bg-slate-200/60 dark:bg-white/10" /> : null}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[360px] items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Tampilkan omzet</p>
          <p className="text-xs text-slate-500">Matikan bila tak ingin angka omzet ikut dibagikan</p>
        </div>
        <Switch checked={!hideRevenue} onCheckedChange={(v) => setHideRevenue(!v)} />
      </div>

      <div className="mx-auto flex w-full max-w-[360px] gap-2">
        <Button className="flex-1 gap-2" onClick={share} disabled={loading || !data}>
          <Share2 className="h-4 w-4" />
          Bagikan
        </Button>
        <Button variant="outline" className="gap-2" onClick={download} disabled={loading || !data}>
          <Download className="h-4 w-4" />
          Unduh
        </Button>
      </div>
    </div>
  );
}
