"use client";

// Mulai cepat: isi katalog pertama (unit+harga atau menu) dari contoh sesuai
// bidang usaha dalam satu klik, supaya owner baru langsung punya sesuatu untuk
// dibooking/dijual. Hanya tampil selama langkah katalog onboarding belum beres.
// Semua data hasil template bisa diedit/dihapus seperti biasa.

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, Copy, Loader2, MessageCircle, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { businessCategoryLabel } from "@/lib/category-taxonomy";

type UnitTemplate = {
  kind: "unit";
  name: string;
  category: string;
  option: string;
  price: number;
  priceUnit: "hour" | "session" | "day";
  duration: number;
};
type MenuTemplate = { kind: "menu"; name: string; category: string; price: number };
type Template = UnitTemplate | MenuTemplate;

const u = (
  name: string,
  category: string,
  option: string,
  price: number,
  priceUnit: UnitTemplate["priceUnit"] = "hour",
  duration = 60,
): UnitTemplate => ({ kind: "unit", name, category, option, price, priceUnit, duration });
const m = (name: string, category: string, price: number): MenuTemplate => ({
  kind: "menu",
  name,
  category,
  price,
});

const UNIT_TEMPLATES: Record<string, UnitTemplate[]> = {
  gaming_hub: [
    u("PS5 · 1", "PLAYSTATION", "MAIN PER JAM", 15000),
    u("PS5 · 2", "PLAYSTATION", "MAIN PER JAM", 15000),
    u("PS4 · 1", "PLAYSTATION", "MAIN PER JAM", 10000),
    u("VIP ROOM PS5", "VIP ROOM", "MAIN PER JAM", 25000),
  ],
  creative_space: [
    u("STUDIO A", "FOTO", "SESI 1 JAM", 150000, "session", 60),
    u("STUDIO B", "FOTO", "SESI 1 JAM", 150000, "session", 60),
    u("STUDIO PODCAST", "PODCAST", "SESI 2 JAM", 250000, "session", 120),
  ],
  sport_center: [
    u("LAPANGAN FUTSAL 1", "FUTSAL", "SEWA PER JAM", 120000),
    u("LAPANGAN BADMINTON 1", "BADMINTON", "SEWA PER JAM", 50000),
    u("LAPANGAN BADMINTON 2", "BADMINTON", "SEWA PER JAM", 50000),
  ],
  social_space: [
    u("RUANG MEETING A", "MEETING", "SEWA PER JAM", 100000),
    u("RUANG MEETING B", "MEETING", "SEWA PER JAM", 100000),
    u("COWORKING DESK", "COWORKING", "SEWA HARIAN", 75000, "day", 1440),
  ],
};
const UNIT_DEFAULT = [
  u("UNIT 1", "UMUM", "SEWA PER JAM", 50000),
  u("UNIT 2", "UMUM", "SEWA PER JAM", 50000),
];

const DRINKS = [m("KOPI SUSU", "MINUMAN", 18000), m("AMERICANO", "MINUMAN", 15000), m("ES TEH", "MINUMAN", 8000)];
const MENU_TEMPLATES: Record<string, MenuTemplate[]> = {
  cafe: [...DRINKS, m("MATCHA LATTE", "MINUMAN", 25000), m("CROISSANT", "MAKANAN", 20000)],
  warung_kopi: [m("KOPI HITAM", "MINUMAN", 6000), m("KOPI SUSU", "MINUMAN", 10000), m("ES TEH", "MINUMAN", 5000), m("INDOMIE REBUS", "MAKANAN", 10000), m("ROTI BAKAR", "MAKANAN", 12000)],
  kedai_minuman: [m("BROWN SUGAR BOBA", "MINUMAN", 20000), m("THAI TEA", "MINUMAN", 15000), m("MATCHA LATTE", "MINUMAN", 22000), m("ES COKLAT", "MINUMAN", 15000)],
  bakery: [m("ROTI COKLAT", "ROTI", 12000), m("CROISSANT", "ROTI", 20000), m("DONAT", "ROTI", 8000), m("CHEESECAKE", "KUE", 30000), m("KOPI SUSU", "MINUMAN", 18000)],
  restaurant: [m("NASI GORENG", "MAKANAN", 25000), m("MIE GORENG", "MAKANAN", 23000), m("AYAM BAKAR", "MAKANAN", 30000), m("ES TEH", "MINUMAN", 6000), m("ES JERUK", "MINUMAN", 8000)],
  rumah_makan: [m("NASI AYAM GORENG", "MAKANAN", 20000), m("NASI RAMES", "MAKANAN", 15000), m("SOTO AYAM", "MAKANAN", 15000), m("ES TEH", "MINUMAN", 5000), m("ES JERUK", "MINUMAN", 7000)],
  fast_food: [m("AYAM GEPREK", "MAKANAN", 18000), m("BURGER", "MAKANAN", 20000), m("KENTANG GORENG", "MAKANAN", 12000), m("ES TEH", "MINUMAN", 5000)],
};
MENU_TEMPLATES.catering = MENU_TEMPLATES.rumah_makan;
MENU_TEMPLATES.food_truck = MENU_TEMPLATES.fast_food;
const MENU_DEFAULT = [m("PRODUK 1", "UMUM", 10000), m("PRODUK 2", "UMUM", 15000), m("PRODUK 3", "UMUM", 20000)];

const rp = (n: number) => "Rp" + n.toLocaleString("id-ID");
const UNIT_LABEL: Record<UnitTemplate["priceUnit"], string> = { hour: "/jam", session: "/sesi", day: "/hari" };

export function QuickStartTemplates({
  mode,
  category,
  slug,
  onDone,
}: {
  /** "unit" = katalog booking (resource+harga), "menu" = produk kasir. */
  mode: "unit" | "menu";
  category?: string;
  slug?: string;
  onDone: () => void;
}) {
  const key = (category || "").trim().toLowerCase();
  const initial: Template[] = useMemo(
    () => (mode === "unit" ? UNIT_TEMPLATES[key] || UNIT_DEFAULT : MENU_TEMPLATES[key] || MENU_DEFAULT),
    [mode, key],
  );
  const [items, setItems] = useState(() => initial.map((t) => ({ t, on: true, price: t.price })));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [hidden, setHidden] = useState(false);

  const publicUrl = slug ? `https://${slug}.bookinaja.com` : "";
  const label = businessCategoryLabel(category) || "bisnismu";

  if (hidden) return null;

  async function apply() {
    const chosen = items.filter((i) => i.on && i.price > 0);
    if (!chosen.length) return toast.error("Pilih minimal satu contoh.");
    setBusy(true);
    let ok = 0;
    for (const { t, price } of chosen) {
      try {
        if (t.kind === "unit") {
          const res = await api.post("/resources-all", { name: t.name, category: t.category });
          const id = res?.data?.id;
          if (!id) throw new Error("no id");
          try {
            await api.post(`/resources-all/${id}/items`, {
              name: t.option,
              price,
              price_unit: t.priceUnit,
              unit_duration: t.duration,
              is_default: true,
              item_type: "main_option",
            });
          } catch (e) {
            // Harga gagal → jangan tinggalkan unit tanpa harga.
            await api.delete(`/resources-all/${id}`).catch(() => {});
            throw e;
          }
        } else {
          await api.post("/fnb", { name: t.name, description: "", price, category: t.category, is_available: true });
        }
        ok++;
      } catch {
        // lanjutkan item lain; ringkasan di akhir
      }
    }
    setBusy(false);
    if (!ok) return toast.error("Contoh belum berhasil ditambahkan. Coba lagi.");
    toast.success(`${ok} ${mode === "unit" ? "unit" : "menu"} ditambahkan. Ubah nama & harga kapan saja.`);
    // Ringkasan onboarding baru disegarkan saat kartu sukses ditutup, supaya
    // kartu ini (link & tombol bagikan) tidak hilang sebelum sempat dipakai.
    setDone(true);
  }

  if (done) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-500/20 dark:bg-emerald-500/10 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-base font-semibold text-slate-950 dark:text-white">
              <Check className="h-5 w-5 text-emerald-600" /> Siap dipakai!
            </p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {mode === "unit"
                ? "Unit & harga sudah ada. Bagikan link booking ke pelanggan, atau rapikan detailnya dulu."
                : "Menu sudah ada. Kasir bisa langsung dipakai mencatat pesanan."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setHidden(true);
              onDone();
            }}
            aria-label="Tutup"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {mode === "unit" && publicUrl ? (
            <>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Sekarang bisa booking online di sini: ${publicUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-white hover:bg-[#1ebe5a]"
              >
                <MessageCircle className="h-4 w-4" /> Bagikan link ke WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(publicUrl);
                  toast.success("Link booking disalin");
                }}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-900 dark:text-slate-200"
              >
                <Copy className="h-4 w-4" /> Salin link
              </button>
            </>
          ) : null}
          <Link
            href={mode === "unit" ? "/admin/resources" : "/admin/kasir"}
            className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-900 dark:text-slate-200"
          >
            {mode === "unit" ? "Atur unit & harga" : "Buka kasir"}
          </Link>
        </div>
        {mode === "unit" ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Link booking aktif setelah bisnis diterbitkan dari Setup Bisnis.
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-500/20 dark:bg-blue-500/10 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-base font-semibold text-slate-950 dark:text-white">
            <Sparkles className="h-5 w-5 text-blue-600" /> Mulai cepat pakai contoh {label}
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Centang yang mirip dengan bisnismu, sesuaikan harga, lalu simpan. Nama & detail bisa diubah nanti.
          </p>
        </div>
        <button type="button" onClick={() => setHidden(true)} aria-label="Sembunyikan" className="rounded-lg p-1 text-slate-400 hover:bg-white/60">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {items.map((row, idx) => (
          <label
            key={row.t.name + idx}
            className={`flex items-center gap-3 rounded-xl border bg-white px-3 py-2.5 dark:bg-slate-900 ${
              row.on ? "border-blue-400" : "border-slate-200 opacity-60 dark:border-white/10"
            }`}
          >
            <input
              type="checkbox"
              checked={row.on}
              onChange={(e) =>
                setItems((s) => s.map((r, i) => (i === idx ? { ...r, on: e.target.checked } : r)))
              }
              className="h-4 w-4 accent-blue-600"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{row.t.name}</span>
              <span className="block text-xs text-slate-500">
                {row.t.kind === "unit" ? `${row.t.option.toLowerCase()} · ${row.t.category.toLowerCase()}` : row.t.category.toLowerCase()}
              </span>
            </span>
            <span className="flex items-center gap-1 text-sm text-slate-500">
              Rp
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={row.price}
                aria-label={`Harga ${row.t.name}`}
                onChange={(e) =>
                  setItems((s) => s.map((r, i) => (i === idx ? { ...r, price: Number(e.target.value) || 0 } : r)))
                }
                className="w-20 rounded-lg border border-slate-200 bg-transparent px-2 py-1 text-right text-sm font-semibold text-slate-900 dark:border-white/10 dark:text-white"
              />
              {row.t.kind === "unit" ? <span className="text-xs">{UNIT_LABEL[row.t.priceUnit]}</span> : null}
            </span>
          </label>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={apply}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Simpan {items.filter((i) => i.on).length} {mode === "unit" ? "unit" : "menu"}
        </button>
        <Link href={mode === "unit" ? "/admin/resources" : "/admin/fnb"} className="text-sm font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300">
          Isi sendiri dari awal
        </Link>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Contoh harga hanya perkiraan umum ({rp(initial[0]?.price || 0)} dst.) - sesuaikan dengan harga di tempatmu.
      </p>
    </section>
  );
}
