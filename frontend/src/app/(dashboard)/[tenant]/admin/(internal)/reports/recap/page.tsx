"use client";

// Rekap Bulanan — kartu 9:16 (1080×1920) yang layak dibagikan ke Story/WA.
// Paritas MonthlyRecapScreen mobile (isi & tata letak sama). Kartu digambar di
// <canvas> → pratinjau = persis gambar yang diunduh/dibagikan.
// Sumber: GET /reports/monthly-recap?month=YYYY-MM.

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, RotateCcw, Share2 } from "lucide-react";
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

// PRNG deterministik (posisi kilau/konfeti sama tiap frame & dgn mobile).
function seeded(seed: number) {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 3);
const elasticOut = (x: number) => {
  const t = Math.min(Math.max(x, 0), 1);
  if (t === 0 || t === 1) return t;
  return Math.pow(2, -10 * t) * Math.sin(((t - 0.075) * (2 * Math.PI)) / 0.3) + 1;
};

/**
 * Gambar kartu. intro 0..1 (sekali: hitung naik, muncul bertahap, konfeti);
 * latar statis. Download = intro 1.
 */
function drawRecap(
  ctx: CanvasRenderingContext2D,
  d: Recap,
  monthLabel: string,
  hideRevenue: boolean,
  partial: boolean,
  intro = 1,
) {
  const u = W / 360;
  const pad = 24 * u;
  const font = (w: number, s: number) => `${w} ${s * u}px Inter, "Helvetica Neue", Arial, sans-serif`;
  const white = "#FFFFFF";
  const dim = "rgba(255,255,255,0.72)";
  const seg = (a: number, b: number) => easeOut((intro - a) / (b - a));
  // Muncul bertahap: alpha + geser naik 18u.
  const reveal = (a: number, fn: (dy: number) => void) => {
    const t = seg(a, a + 0.3);
    if (t <= 0) return;
    ctx.save();
    ctx.globalAlpha = t;
    fn((1 - t) * 18 * u);
    ctx.restore();
  };

  // Latar: gradasi + orb cahaya.
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#1C47C9");
  g.addColorStop(1, "#12224A");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const orb = (x: number, y: number, r: number, rgba: string) => {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, rgba);
    rg.addColorStop(1, rgba.replace(/[\d.]+\)$/, "0)"));
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  orb(W * 0.88, H * 0.13, 190 * u, "rgba(122,162,255,0.45)");
  orb(W * 0.1, H * 0.56, 160 * u, "rgba(47,107,255,0.35)");
  orb(W * 0.78, H * 0.95, 150 * u, "rgba(184,134,11,0.22)");

  // Kilau ✦ statis, hanya di zona kosong kanan-atas (tak menimpa teks).
  const sr = seeded(7);
  for (let i = 0; i < 7; i++) {
    const x = W * (0.6 + sr() * 0.35);
    const y = H * (0.12 + sr() * 0.3);
    const r = (2 + sr() * 3) * u;
    ctx.fillStyle = `rgba(255,255,255,${0.2 + sr() * 0.4})`;
    ctx.beginPath();
    ctx.moveTo(x, y - r * 2);
    ctx.quadraticCurveTo(x, y, x + r * 2, y);
    ctx.quadraticCurveTo(x, y, x, y + r * 2);
    ctx.quadraticCurveTo(x, y, x - r * 2, y);
    ctx.quadraticCurveTo(x, y, x, y - r * 2);
    ctx.fill();
  }

  // Konfeti jatuh saat intro, lalu menetap tipis di atas.
  const confetti = ["251,226,176", "122,162,255", "18,183,106", "255,255,255", "245,165,36"];
  const cr = seeded(11);
  for (let i = 0; i < 18; i++) {
    const x0 = cr() * W;
    const delay = cr() * 0.25;
    const restY = cr() * H * 0.26;
    const t = Math.min(Math.max((intro - delay) / 0.75, 0), 1);
    const y = -20 * u + (restY + 20 * u) * easeOut(t);
    const x = x0 + Math.sin((t * 3 + i) * Math.PI) * 8 * u;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(((t * 3 + i) * Math.PI) / 3);
    ctx.fillStyle = `rgba(${confetti[i % confetti.length]},${0.85 * (1 - t)})`;
    ctx.fillRect(-3.5 * u, -1.75 * u, 7 * u, 3.5 * u);
    ctx.restore();
  }

  ctx.textBaseline = "top";

  // Header: pill bulan + nama bisnis.
  reveal(0, (dy) => {
    const label = `✦ REKAP ${monthLabel.toUpperCase()}${partial ? " · SEJAUH INI" : ""}`;
    ctx.font = font(800, 10);
    const w = ctx.measureText(label).width + 18 * u;
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    roundRect(ctx, pad, pad + dy, w, 22 * u, 11 * u);
    ctx.fill();
    ctx.fillStyle = white;
    ctx.fillText(label, pad + 9 * u, pad + 6 * u + dy);
  });
  reveal(0.05, (dy) => {
    ctx.fillStyle = white;
    ctx.font = font(900, 24);
    ctx.fillText(fitText(ctx, str(d.tenant_name), W - pad * 2), pad, pad + 32 * u + dy);
  });

  // Angka utama (hitung naik, gradasi putih→emas).
  const bookings = num(d.bookings);
  const orders = num(d.orders);
  const main = bookings > 0 ? bookings : orders;
  const prevMain = bookings > 0 ? num(d.prev_bookings) : num(d.prev_orders);
  const growth = prevMain > 0 ? Math.round(((main - prevMain) / prevMain) * 100) : null;
  const count = seg(0.15, 0.75);
  const y0 = 180 * u;
  reveal(0.12, (dy) => {
    ctx.font = font(900, 80);
    const tg = ctx.createLinearGradient(pad, y0, pad + 300 * u, y0 + 92 * u);
    tg.addColorStop(0, "#FFFFFF");
    tg.addColorStop(1, "#FBE2B0");
    ctx.fillStyle = tg;
    ctx.fillText(fmtNum(main * count), pad, y0 + dy);
  });
  reveal(0.2, (dy) => {
    ctx.fillStyle = white;
    ctx.font = font(700, 18);
    ctx.fillText(`${bookings > 0 ? "booking" : "pesanan"} bulan ini`, pad, y0 + 84 * u + dy);
  });
  if (growth != null && growth !== 0) {
    const sc = elasticOut(seg(0.55, 0.85));
    if (sc > 0) {
      const label = `${growth > 0 ? "▲" : "▼"} ${Math.abs(growth)}% dari bulan lalu`;
      ctx.font = font(800, 12);
      const w = ctx.measureText(label).width + 20 * u;
      const by = y0 + 116 * u;
      ctx.save();
      ctx.translate(pad, by + 12 * u);
      ctx.scale(sc, sc);
      ctx.translate(0, -12 * u);
      ctx.fillStyle = growth > 0 ? "rgba(18,183,106,0.28)" : "rgba(240,68,56,0.28)";
      roundRect(ctx, 0, 0, w, 25 * u, 12.5 * u);
      ctx.fill();
      ctx.strokeStyle = growth > 0 ? "rgba(18,183,106,0.6)" : "rgba(240,68,56,0.6)";
      ctx.lineWidth = 1 * u;
      ctx.stroke();
      ctx.fillStyle = white;
      ctx.fillText(label, 10 * u, 6.5 * u);
      ctx.restore();
    }
  }

  // Grid statistik.
  // Omzet (bila ditampilkan) didahulukan supaya tak terpotong batas 4 kotak.
  const stats: [string, number, boolean][] = [
    ...(hideRevenue ? [] : [["omzet", num(d.revenue), true] as [string, number, boolean]]),
    ["pelanggan dilayani", num(d.customers), false],
    ["pelanggan baru", num(d.new_customers), false],
  ];
  if (bookings > 0 && num(d.hours) > 0) stats.push(["jam terpakai", num(d.hours), false]);
  if (bookings > 0 && orders > 0) stats.push(["pesanan kasir", orders, false]);
  const shown = stats.slice(0, 4);
  const gap = 10 * u;
  const cw = (W - pad * 2 - gap) / 2;
  const ch = 64 * u;
  const rows = Math.ceil(shown.length / 2);
  const highlights: [string, string, string][] = [];
  const hour = num(d.busiest_hour);
  if (str(d.top_resource)) highlights.push(["★", "Paling diminati", str(d.top_resource)]);
  if (str(d.top_item)) highlights.push(["🔥", "Terlaris", str(d.top_item)]);
  if (str(d.busiest_day))
    highlights.push(["⏰", "Paling ramai", `${str(d.busiest_day)}${hour >= 0 && d.busiest_hour != null ? `, ${String(hour).padStart(2, "0")}.00` : ""}`]);
  if (str(d.top_customer) && num(d.top_customer_visits) > 1)
    highlights.push(["♥", "Pelanggan setia", `${str(d.top_customer)} · ${num(d.top_customer_visits)}×`]);
  const hl = highlights.slice(0, 3);

  // Tata letak dari bawah: footer → kartu sorotan → grid statistik → grafik harian.
  const footerY = H - pad - 20 * u;
  const rowH = 36 * u;
  const hlH = hl.length ? hl.length * rowH + 8 * u : 0;
  const hlTop = footerY - 12 * u - hlH;
  const gridTop = hlTop - (hl.length ? 10 * u : 0) - rows * ch - (rows - 1) * gap;
  const statT = seg(0.4, 0.9);
  shown.forEach(([label, value, money], i) => {
    reveal(0.35 + i * 0.07, (dy) => {
      const x = pad + (i % 2) * (cw + gap);
      const yy = gridTop + Math.floor(i / 2) * (ch + gap) + dy;
      ctx.fillStyle = "rgba(255,255,255,0.1)";
      roundRect(ctx, x, yy, cw, ch, 14 * u);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 1 * u;
      ctx.stroke();
      ctx.fillStyle = white;
      ctx.font = font(900, 22);
      const v = value * statT;
      ctx.fillText(fitText(ctx, money ? fmtRp(v) : fmtNum(v), cw - 24 * u), x + 12 * u, yy + 11 * u);
      ctx.fillStyle = dim;
      ctx.font = font(600, 11);
      ctx.fillText(label, x + 12 * u, yy + 40 * u);
    });
  });

  // Grafik mini aktivitas harian (puncak = emas).
  const daily = (Array.isArray(d.daily) ? d.daily : []).map((e) => num(e));
  const maxV = Math.max(0, ...daily);
  if (maxV > 0) {
    const chartH = 40 * u;
    const chartTop = gridTop - 14 * u - chartH;
    const grow = seg(0.3, 0.85);
    const peak = daily.indexOf(maxV);
    reveal(0.3, (dy) => {
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.font = font(800, 9);
      ctx.fillText("AKTIVITAS HARIAN", pad, chartTop - 16 * u + dy);
      const bgap = 2 * u;
      const bw = (W - pad * 2 - bgap * (daily.length - 1)) / daily.length;
      daily.forEach((v, i) => {
        const h = 3 * u + 37 * u * (v / maxV) * grow;
        ctx.fillStyle = i === peak ? "#FBE2B0" : `rgba(255,255,255,${v > 0 ? 0.45 : 0.12})`;
        roundRect(ctx, pad + i * (bw + bgap), chartTop + chartH - h + dy, bw, h, Math.min(2 * u, bw / 2));
        ctx.fill();
      });
    });
  }

  // Kartu kaca sorotan.
  if (hl.length) {
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    roundRect(ctx, pad, hlTop, W - pad * 2, hlH, 14 * u);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.lineWidth = 1 * u;
    ctx.stroke();
  }
  hl.forEach(([icon, label, value], i) => {
    reveal(0.6 + i * 0.08, (dy) => {
      const rowTop = hlTop + 4 * u + i * rowH;
      if (i > 0) {
        ctx.fillStyle = "rgba(255,255,255,0.1)";
        ctx.fillRect(pad + 12 * u, rowTop, W - pad * 2 - 24 * u, 1 * u);
      }
      const cy = rowTop + rowH / 2 + dy;
      ctx.fillStyle = "rgba(251,226,176,0.16)";
      ctx.beginPath();
      ctx.arc(pad + 24 * u, cy, 12 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillStyle = "#FBE2B0";
      ctx.font = font(900, 11);
      ctx.fillText(icon, pad + 24 * u, cy + 0.5 * u);
      ctx.textAlign = "left";
      ctx.fillStyle = dim;
      ctx.font = font(600, 12);
      ctx.fillText(label, pad + 46 * u, cy);
      const lw = ctx.measureText(label).width;
      ctx.fillStyle = white;
      ctx.font = font(800, 13);
      ctx.textAlign = "right";
      ctx.fillText(fitText(ctx, value, W - pad * 2 - 70 * u - lw), W - pad - 12 * u, cy);
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
    });
  });

  // Footer: subdomain (dipersempit agar 1 baris) + pil ✦ Bookinaja.
  reveal(0.8, (dy) => {
    ctx.font = font(800, 10);
    const brand = "✦ Bookinaja";
    const bw = ctx.measureText(brand).width + 16 * u;
    const by = footerY + dy;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    roundRect(ctx, W - pad - bw, by, bw, 20 * u, 10 * u);
    ctx.fill();
    ctx.fillStyle = white;
    ctx.fillText(brand, W - pad - bw + 8 * u, by + 5 * u);
    ctx.fillStyle = dim;
    ctx.font = font(600, 11);
    const slug = str(d.tenant_slug) ? `${str(d.tenant_slug)}.bookinaja.com` : "Terima kasih!";
    ctx.fillText(fitText(ctx, slug, W - pad * 2 - bw - 10 * u), pad, by + 4 * u);
  });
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

  // Animasi intro 1,6 dtk sekali (diulang lewat replayKey), lalu diam.
  const [replayKey, setReplayKey] = useState(0);
  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !data) return;
    let raf = 0;
    let start = 0;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const tick = (now: number) => {
      if (!start) start = now;
      const intro = reduce ? 1 : Math.min((now - start) / 1600, 1);
      drawRecap(ctx, data, monthLabel, hideRevenue, isCurrent, intro);
      // Berhenti setelah intro selesai — tak ada loop terus-menerus (ringan).
      if (intro < 1) raf = requestAnimationFrame(tick);
    };
    void (document.fonts?.ready ?? Promise.resolve()).then(() => {
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [data, monthLabel, hideRevenue, isCurrent, replayKey]);

  // Gambar keadaan akhir (intro selesai) ke canvas terpisah → PNG.
  const toBlob = () =>
    new Promise<Blob>((resolve, reject) => {
      if (!data) return reject(new Error("data kosong"));
      const off = document.createElement("canvas");
      off.width = W;
      off.height = H;
      const ctx = off.getContext("2d");
      if (!ctx) return reject(new Error("canvas tak tersedia"));
      drawRecap(ctx, data, monthLabel, hideRevenue, isCurrent, 1);
      off.toBlob((b) => (b ? resolve(b) : reject(new Error("render gagal"))), "image/png");
    });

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

      <div className="flex justify-center">
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setReplayKey((k) => k + 1)} disabled={!data}>
          <RotateCcw className="h-3.5 w-3.5" />
          Putar ulang
        </Button>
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
