"use client";

import { trackDemoComplete } from "@/lib/tracking";
import { applyPlanPricing, type PlanPricingOverrides } from "@/lib/pricing";

// Section landing v2 (revamp konversi): hero berbasis hasil, selektor niche,
// bukti sosial, before/after, demo booking interaktif, dan perbandingan.
import {
  ArrowRight,
  BarChart3,
  BellRing,
  CalendarCheck,
  Camera,
  Check,
  CheckCircle2,
  Coffee,
  Gamepad2,
  LockKeyhole,
  Scissors,
  Trophy,
  Wallet,
  X,
  Package,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { bookinajaWaLink } from "@/lib/brand";

// ---------- CTA ----------
export function PrimaryTrialCta({ label = "Coba Gratis 30 Hari" }: { label?: string }) {
  return (
    <Link
      href="/signup?trial=1"
      className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-8 text-sm font-black text-white shadow-2xl shadow-blue-600/30 transition-all hover:-translate-y-0.5 hover:bg-blue-700 sm:w-auto"
    >
      {label}
      <ArrowRight className="h-4 w-4" />
    </Link>
  );
}

export function DemoTextLink() {
  return (
    <a
      href={bookinajaWaLink(undefined, "landing")}
      target="_blank"
      rel="noreferrer"
      className="text-sm font-bold text-slate-600 underline decoration-slate-300 underline-offset-4 transition hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
    >
      atau minta demo via WhatsApp
    </a>
  );
}

// ---------- Hero ----------
const NICHES: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "Rental PS", href: "/booking-gaming", icon: Gamepad2 },
  { label: "Studio foto", href: "/aplikasi-booking-studio", icon: Camera },
  { label: "Lapangan", href: "/aplikasi-booking-lapangan", icon: Trophy },
  { label: "Salon & barber", href: "/aplikasi-booking-salon", icon: Scissors },
  { label: "Rental alat", href: "/aplikasi-booking-rental", icon: Package },
  { label: "Cafe & resto", href: "/aplikasi-kasir-cafe", icon: Coffee },
];

function useStarterLabel(overrides?: PlanPricingOverrides) {
  const starter = applyPlanPricing(overrides).find((p) => p.key === "starter");
  return "Rp" + Math.floor((starter?.monthly ?? 0) / 1000) + "rb";
}

export function HeroV2({ overrides }: { overrides?: PlanPricingOverrides }) {
  const starterLabel = useStarterLabel(overrides);
  return (
    <section data-cta="hero" className="mx-auto w-full max-w-7xl px-4 pb-10 pt-40 sm:px-6 md:pt-44">
      <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-7 text-center lg:text-left">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Rental, studio, salon, cafe & lainnya
          </div>

          <h1 className="text-[2.4rem] font-[900] leading-[1.04] tracking-[-0.05em] text-slate-950 dark:text-white sm:text-[3.2rem] lg:text-[3.9rem]">
            Booking, kasir & laporan.{" "}
            <span className="text-blue-600 dark:text-blue-400">
              Bisnismu beres di satu aplikasi.
            </span>
          </h1>

          <p className="mx-auto max-w-xl text-base font-medium leading-7 text-slate-600 dark:text-slate-300 sm:text-lg lg:mx-0">
            Pelanggan bisa booking & bayar DP sendiri lewat link, kasir
            terima QRIS & tunai, stok dan omzet tercatat otomatis. Pakai
            semuanya, atau cuma booking atau kasir saja.
          </p>

          <div className="flex flex-col items-center gap-4 sm:flex-row lg:justify-start">
            <PrimaryTrialCta />
            <DemoTextLink />
          </div>

          <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-500 dark:text-slate-400 lg:justify-start">
            {["Tanpa kartu kredit", `Mulai ${starterLabel}/bulan setelah trial`, "Dibantu setup via WhatsApp"].map(
              (t) => (
                <span key={t} className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  {t}
                </span>
              ),
            )}
          </div>
        </div>

        <InteractiveBookingDemo />
      </div>

      <div className="mt-14">
        <p className="text-center text-xs font-bold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
          Bisnis kamu apa?
        </p>
        <div className="mx-auto mt-4 flex max-w-5xl flex-wrap justify-center gap-2.5">
          {NICHES.map(({ label, href, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="group inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-400 hover:text-blue-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-100 dark:hover:border-blue-400"
            >
              <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              {label}
              <ArrowRight className="h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- Demo booking interaktif ----------
const DEMO_UNITS = [
  { id: "ps", name: "PS5 · Ruang VIP", price: 30000, dp: 15000 },
  { id: "studio", name: "Studio A · Foto", price: 150000, dp: 50000 },
  { id: "lap", name: "Lapangan Futsal 1", price: 120000, dp: 60000 },
];
const DEMO_SLOTS = ["13:00", "14:00", "15:00", "16:00", "19:00", "20:00"];
const DEMO_TAKEN = ["14:00", "19:00"];
const rp = (n: number) => "Rp" + n.toLocaleString("id-ID");


const KASIR_MENU = [
  { id: "kopi", name: "Kopi Susu", price: 18000 },
  { id: "americano", name: "Americano", price: 15000 },
  { id: "croissant", name: "Croissant", price: 22000 },
  { id: "teh", name: "Es Teh", price: 8000 },
];

function KasirDemo() {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<"QRIS" | "Tunai">("QRIS");
  const [paid, setPaid] = useState(false);
  const items = KASIR_MENU.filter((m) => cart[m.id]);
  const total = items.reduce((s, m) => s + m.price * cart[m.id], 0);
  const add = (id: string, d: number) =>
    setCart((c) => {
      const n = Math.max(0, (c[id] ?? 0) + d);
      const next = { ...c, [id]: n };
      if (!n) delete next[id];
      return next;
    });

  if (paid) {
    return (
      <div className="space-y-4 p-5">
        <div className="rounded-2xl bg-emerald-50 p-4 text-center dark:bg-emerald-500/10">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <p className="mt-2 font-black text-slate-950 dark:text-white">Pembayaran berhasil!</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {rp(total)} via {method}
          </p>
        </div>
        <p className="text-xs font-bold text-slate-500">Yang terjadi otomatis di sisi kamu:</p>
        {[
          { icon: Package, t: `Stok ${items.map((m) => m.name).join(", ")} berkurang otomatis` },
          { icon: Wallet, t: `Omzet ${rp(total)} masuk laporan hari ini` },
          { icon: CalendarCheck, t: `Pembayaran ${method} tercatat terpisah, gampang direkap` },
        ].map(({ icon: Icon, t }) => (
          <div key={t} className="flex items-start gap-3 rounded-xl border border-slate-100 p-3 text-sm font-semibold text-slate-700 dark:border-white/10 dark:text-slate-200">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            {t}
          </div>
        ))}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setCart({});
              setPaid(false);
            }}
            className="h-11 flex-1 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 dark:border-white/10 dark:text-slate-200"
          >
            Ulangi
          </button>
          <Link
            href="/signup?trial=1"
            className="flex h-11 flex-[2] items-center justify-center rounded-xl bg-blue-600 text-sm font-black text-white hover:bg-blue-700"
          >
            Pakai untuk bisnisku
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 p-5">
      <div>
        <p className="mb-2 text-xs font-bold text-slate-500">1. Tap menu yang dipesan</p>
        <div className="grid grid-cols-2 gap-2">
          {KASIR_MENU.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => add(m.id, 1)}
              className={`relative rounded-xl border px-3 py-3 text-left transition ${
                cart[m.id]
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-500/15"
                  : "border-slate-200 hover:border-slate-300 dark:border-white/10"
              }`}
            >
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{m.name}</p>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{rp(m.price)}</p>
              {cart[m.id] ? (
                <span className="absolute right-2 top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[11px] font-black text-white">
                  {cart[m.id]}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl bg-slate-50 p-3 dark:bg-white/5">
        {items.length ? (
          <div className="space-y-1.5">
            {items.map((m) => (
              <div key={m.id} className="flex items-center justify-between text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {m.name} <button type="button" onClick={() => add(m.id, -1)} className="ml-1 rounded bg-slate-200 px-1.5 text-xs font-black text-slate-600 dark:bg-white/10 dark:text-slate-300">−</button>{" "}
                  ×{cart[m.id]}
                </span>
                <span className="font-bold text-slate-800 dark:text-slate-100">{rp(m.price * cart[m.id])}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-black text-slate-950 dark:border-white/10 dark:text-white">
              <span>Total</span>
              <span>{rp(total)}</span>
            </div>
          </div>
        ) : (
          <p className="text-center text-xs text-slate-400">Keranjang masih kosong</p>
        )}
      </div>

      <div>
        <p className="mb-2 text-xs font-bold text-slate-500">2. Metode bayar</p>
        <div className="grid grid-cols-2 gap-2">
          {(["QRIS", "Tunai"] as const).map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => setMethod(x)}
              className={`rounded-xl py-2.5 text-sm font-bold transition ${
                method === x
                  ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                  : "border border-slate-200 text-slate-700 dark:border-white/10 dark:text-slate-200"
              }`}
            >
              {x}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        disabled={!total}
        onClick={() => {
          setPaid(true);
          trackDemoComplete("kasir");
        }}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-black text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-white/10"
      >
        <Wallet className="h-4 w-4" />
        {total ? `Bayar ${rp(total)} (${method})` : "Pilih menu dulu"}
      </button>
    </div>
  );
}

export function InteractiveBookingDemo() {
  const [mode, setMode] = useState<"booking" | "kasir">("booking");
  const [unit, setUnit] = useState(DEMO_UNITS[0]);
  const [slot, setSlot] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);

  const reset = () => {
    setSlot(null);
    setPaid(false);
  };

  return (
    <div data-cta="demo" className="relative mx-auto w-full max-w-md">
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-blue-500/20 blur-3xl" />
      <div className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_40px_100px_-50px_rgba(15,23,42,0.6)] dark:border-white/10 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-white/10">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">
              Coba sekarang
            </p>
            <p className="text-sm font-black text-slate-950 dark:text-white">
              {mode === "booking" ? "Begini pelangganmu booking" : "Begini kasirmu jualan"}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 border-b border-slate-100 bg-slate-50 p-2 dark:border-white/10 dark:bg-white/5">
          {([
            { m: "booking", label: "Demo Booking", icon: CalendarCheck },
            { m: "kasir", label: "Demo Kasir", icon: Wallet },
          ] as const).map(({ m, label, icon: Icon }) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-black transition ${
                mode === m
                  ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                  : "border border-slate-200 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-700 dark:border-white/10 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {mode === "kasir" ? (
          <KasirDemo />
        ) : !paid ? (
          <div className="space-y-5 p-5">
            <div>
              <p className="mb-2 text-xs font-bold text-slate-500">1. Pilih unit</p>
              <div className="grid gap-2">
                {DEMO_UNITS.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setUnit(u);
                      setSlot(null);
                    }}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-bold transition ${
                      unit.id === u.id
                        ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200"
                        : "border-slate-200 text-slate-700 hover:border-slate-300 dark:border-white/10 dark:text-slate-200"
                    }`}
                  >
                    {u.name}
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {rp(u.price)}/jam
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-bold text-slate-500">2. Pilih jam (hari ini)</p>
              <div className="grid grid-cols-3 gap-2">
                {DEMO_SLOTS.map((s) => {
                  const taken = DEMO_TAKEN.includes(s);
                  const active = slot === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={taken}
                      onClick={() => setSlot(s)}
                      className={`rounded-xl py-2.5 text-sm font-bold transition ${
                        taken
                          ? "cursor-not-allowed bg-slate-100 text-slate-400 line-through dark:bg-white/5 dark:text-slate-600"
                          : active
                            ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                            : "border border-slate-200 text-slate-700 hover:border-blue-400 dark:border-white/10 dark:text-slate-200"
                      }`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">Jam dicoret sudah dibooking orang lain.</p>
            </div>

            <button
              type="button"
              disabled={!slot}
              onClick={() => {
                setPaid(true);
                trackDemoComplete("booking");
              }}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-black text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-white/10"
            >
              <Wallet className="h-4 w-4" />
              {slot ? `Bayar DP ${rp(unit.dp)} via QRIS` : "Pilih jam dulu"}
            </button>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            <div className="rounded-2xl bg-emerald-50 p-4 text-center dark:bg-emerald-500/10">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
              <p className="mt-2 font-black text-slate-950 dark:text-white">Booking terkonfirmasi!</p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {unit.name} · hari ini {slot}
              </p>
            </div>
            <p className="text-xs font-bold text-slate-500">Yang terjadi otomatis di sisi kamu:</p>
            {[
              { icon: LockKeyhole, t: `Jam ${slot} terkunci, tidak bisa dobel booking` },
              { icon: Wallet, t: `DP ${rp(unit.dp)} tercatat, sisa ${rp(unit.price - unit.dp)} dilunasi di kasir` },
              { icon: BellRing, t: "Notifikasi booking baru masuk ke HP kamu" },
              { icon: CalendarCheck, t: "Pelanggan diingatkan via WhatsApp sebelum jadwal" },
            ].map(({ icon: Icon, t }) => (
              <div key={t} className="flex items-start gap-3 rounded-xl border border-slate-100 p-3 text-sm font-semibold text-slate-700 dark:border-white/10 dark:text-slate-200">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                {t}
              </div>
            ))}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={reset}
                className="h-11 flex-1 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 dark:border-white/10 dark:text-slate-200"
              >
                Ulangi
              </button>
              <Link
                href="/signup?trial=1"
                className="flex h-11 flex-[2] items-center justify-center rounded-xl bg-blue-600 text-sm font-black text-white hover:bg-blue-700"
              >
                Pakai untuk bisnisku
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Bukti sosial ----------
// Testimoni ASLI saja (kutipan + nama/bisnis dgn izin tertulis tenant).
// null = blok tidak tampil. Jangan isi dgn kutipan karangan.
const TESTIMONIAL: { quote: string; by: string } | null = null;
export function SocialProofStrip() {
  const jobs: { icon: LucideIcon; title: string; solves: string; points: string[] }[] = [
    {
      icon: CalendarCheck,
      title: "Terima booking",
      solves: "Capek balas chat jadwal & takut bentrok",
      points: [
        "Link booking untuk bio IG / WhatsApp",
        "Pelanggan pilih jam kosong sendiri",
        "DP via QRIS, slot langsung terkunci",
        "Pengingat jadwal ke pelanggan",
      ],
    },
    {
      icon: Wallet,
      title: "Jualan di kasir",
      solves: "Hitung manual, uang & stok tidak cocok",
      points: [
        "Kasir dari HP, tablet, atau laptop",
        "Terima QRIS & tunai",
        "Stok berkurang otomatis tiap transaksi",
        "Pelunasan booking langsung di kasir",
      ],
    },
    {
      icon: BarChart3,
      title: "Pantau bisnis",
      solves: "Tidak tahu untung-rugi tiap hari",
      points: [
        "Omzet harian tanpa rekap manual",
        "Lihat unit/menu paling laku",
        "Data pelanggan tersimpan rapi",
        "Cek semuanya dari HP, di mana saja",
      ],
    },
  ];
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
      <div className="text-center">
        <p className="text-xs font-black uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
          Fungsi Bookinaja
        </p>
        <h2 className="mt-2 text-3xl font-black tracking-[-0.04em] text-slate-950 dark:text-white sm:text-4xl">
          Satu aplikasi, tiga pekerjaan beres.
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm font-medium text-slate-600 dark:text-slate-300 sm:text-base">
          Pakai semuanya, atau aktifkan yang kamu butuh saja.
        </p>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {jobs.map(({ icon: Icon, title, solves, points }) => (
          <div key={title} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-white/5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-600 text-white">
              <Icon className="h-5 w-5" />
            </div>
            <p className="mt-4 text-xl font-black text-slate-950 dark:text-white">{title}</p>
            <p className="mt-1 text-sm font-semibold text-rose-600 dark:text-rose-400">Beres: {solves.toLowerCase()}</p>
            <ul className="mt-4 space-y-2.5">
              {points.map((p) => (
                <li key={p} className="flex items-start gap-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {TESTIMONIAL && (
        <figure className="mx-auto mt-6 max-w-3xl rounded-[2rem] bg-slate-950 p-7 text-white sm:p-9">
          <blockquote className="text-lg font-semibold leading-8 sm:text-xl">
            &ldquo;{TESTIMONIAL.quote}&rdquo;
          </blockquote>
          <figcaption className="mt-5 text-sm font-bold text-blue-200">
            {TESTIMONIAL.by}
          </figcaption>
        </figure>
      )}
    </section>
  );
}

// ---------- Before / after ----------

// ---------- Perbandingan ----------
export function Comparison({ overrides }: { overrides?: PlanPricingOverrides }) {
  const starterLabel = useStarterLabel(overrides);
  const rows: [string, boolean | string, boolean | string, boolean | string][] = [
    ["Pelanggan booking sendiri 24 jam", false, false, true],
    ["DP otomatis sebelum datang", false, false, true],
    ["Anti dobel booking", false, false, true],
    ["Kasir, stok & laporan", false, true, true],
    ["Pengingat WhatsApp ke pelanggan", false, false, true],
    ["Biaya per bulan", "Gratis, tapi waktu habis", "Mulai ±Rp249rb", `Mulai ${starterLabel}`],
  ];
  const cell = (v: boolean | string, strong = false) =>
    typeof v === "string" ? (
      <span className={`text-[11px] leading-tight sm:text-sm ${strong ? "font-black text-blue-700 dark:text-blue-300" : "font-semibold text-slate-600 dark:text-slate-300"}`}>
        {v}
      </span>
    ) : v ? (
      <Check className={`mx-auto h-5 w-5 ${strong ? "text-blue-600" : "text-emerald-600"}`} />
    ) : (
      <X className="mx-auto h-5 w-5 text-slate-300 dark:text-slate-600" />
    );
  return (
    <section data-cta="comparison" className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6">
      <h2 className="text-center text-3xl font-black tracking-[-0.04em] text-slate-950 dark:text-white sm:text-5xl">
        Kenapa bukan aplikasi kasir biasa?
      </h2>
      <p className="mx-auto mt-4 max-w-2xl text-center text-base font-medium text-slate-600 dark:text-slate-300">
        Aplikasi kasir mencatat yang sudah terjadi. Bookinaja juga mengisi
        jadwalmu sebelum pelanggan datang.
      </p>
      <div className="mt-10 overflow-hidden rounded-[1.5rem] sm:rounded-[2rem] border border-slate-200 bg-white dark:border-white/10 dark:bg-white/5">
        <table className="w-full table-fixed text-center">
          <thead>
            <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-[0.04em] text-slate-500 sm:text-xs sm:tracking-[0.12em] dark:border-white/10">
              <th className="w-[34%] p-2 text-left sm:w-auto sm:p-4">&nbsp;</th>
              <th className="p-2 sm:p-4">Chat + buku</th>
              <th className="p-2 sm:p-4"><span className="sm:hidden">Kasir biasa</span><span className="hidden sm:inline">Aplikasi kasir biasa</span></th>
              <th className="bg-blue-50 p-2 text-blue-700 sm:p-4 dark:bg-blue-500/10 dark:text-blue-300">Bookinaja</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, a, b, c]) => (
              <tr key={label} className="border-b border-slate-100 last:border-0 dark:border-white/5">
                <td className="p-2 py-3 text-left text-xs font-bold sm:p-4 sm:text-sm text-slate-800 dark:text-slate-100">{label}</td>
                <td className="p-2 sm:p-4">{cell(a)}</td>
                <td className="p-2 sm:p-4">{cell(b)}</td>
                <td className="bg-blue-50/60 p-2 dark:bg-blue-500/5 sm:p-4">{cell(c, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-center text-xs text-slate-400">
        Harga aplikasi kasir umum per Desember 2026, per outlet, belum PPN.
      </p>
      <div className="mt-8 flex flex-col items-center gap-3">
        <PrimaryTrialCta label="Mulai Gratis 30 Hari" />
      </div>
    </section>
  );
}
