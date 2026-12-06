"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  clearStoredSignupIntent,
  getSignupIntentPlanLabel,
  getStoredSignupIntent,
  hasSignupIntent,
  mergeSignupIntent,
  readSignupIntentFromParams,
  saveSignupIntent,
} from "@/lib/signup-intent";
import { trackSignupStep } from "@/lib/tracking";
import { createWorkspace } from "@/lib/workspace-client";
import { getTenantAdminEntryUrl } from "@/lib/workspace-entry";

export const REFERRAL_STORAGE_KEY = "bookinaja_referral_code";

// Selaras dgn docs/kategori-bisnis-taxonomy.md & internal/tenant/category.go.
// mode = mode aplikasi yang paling umum untuk bidang itu (default, bisa diganti).
const categories = [
  { id: "gaming_hub", label: "Gaming & Rental", mode: "booking_pos" },
  { id: "creative_space", label: "Studio & Creative", mode: "booking_only" },
  { id: "sport_center", label: "Sport & Courts", mode: "booking_pos" },
  { id: "social_space", label: "Social & Office", mode: "booking_only" },
  { id: "cafe", label: "Cafe & Coffee Shop", mode: "pos_only" },
  { id: "restaurant", label: "Restoran", mode: "pos_only" },
  { id: "rumah_makan", label: "Rumah Makan / Warung", mode: "pos_only" },
  { id: "fast_food", label: "Cepat Saji", mode: "pos_only" },
  { id: "bakery", label: "Bakery & Dessert", mode: "pos_only" },
  { id: "kedai_minuman", label: "Kedai Minuman / Boba", mode: "pos_only" },
  { id: "catering", label: "Katering", mode: "pos_only" },
  { id: "warung_kopi", label: "Warung Kopi / Angkringan", mode: "pos_only" },
  { id: "food_truck", label: "Food Truck", mode: "pos_only" },
  { id: "other", label: "Kategori lain", mode: "" },
];

// Mode aplikasi — mirror mobile create_workspace (app_mode).
const modes = [
  { id: "booking_pos", label: "Booking + Kasir", desc: "Pelanggan booking jam/tempat, dan kamu juga jual makanan, minuman atau produk. Cocok untuk rental PS, futsal, billiard." },
  { id: "booking_only", label: "Booking saja", desc: "Pelanggan pilih jadwal lalu bayar. Cocok untuk studio foto, coworking, ruang meeting." },
  { id: "pos_only", label: "Kasir saja", desc: "Catat pesanan dan pembayaran tanpa jadwal. Cocok untuk cafe, resto, warung." },
];

function slugFromName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

type SignupIntent = ReturnType<typeof readSignupIntentFromParams>;

// Gabungkan niat URL + tersimpan, simpan ulang, & turunkan nilai awal form.
function readInitial(urlIntent: SignupIntent) {
  const intent = mergeSignupIntent(getStoredSignupIntent(), urlIntent);
  if (hasSignupIntent(intent)) saveSignupIntent(intent);

  const fromUrl = (urlIntent.ref || "").trim().toUpperCase();
  if (fromUrl) window.localStorage.setItem(REFERRAL_STORAGE_KEY, fromUrl);
  const referralCode = (intent.ref || window.localStorage.getItem(REFERRAL_STORAGE_KEY) || "")
    .trim()
    .toUpperCase();

  const desired = (intent.category || "").trim();
  const known = categories.some((item) => item.id === desired);
  return {
    intent,
    referralCode,
    category: desired ? (known ? desired : "other") : "",
    customCategory: desired && !known ? desired : "",
  };
}

type Props = {
  /** Label tombol akhir. */
  submitLabel?: string;
  /** Tampilkan chip niat paket / referral dari landing. */
  showIntentBadges?: boolean;
};

// Form "buat bisnis" (nama + alamat web → bidang usaha + mode). Dipakai di
// wizard daftar (/signup langkah 3) & /app/workspaces/new (bisnis berikutnya).
// Sukses → masuk dashboard tenant (checklist setup tampil di sana).
export function BusinessForm({ submitLabel = "Buat bisnis & masuk dashboard", showIntentBadges = true }: Props) {
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  // Niat dari landing (URL + yg tersimpan) dibaca SEKALI saat mount. Komponen
  // ini hanya dirender di klien (wizard/halaman menunggu cek akun dulu).
  const [init] = useState(() => readInitial(readSignupIntentFromParams(searchParams)));
  const signupIntent = init.intent;
  const [slug, setSlug] = useState("");
  const [editSlug, setEditSlug] = useState(false);
  const [category, setCategory] = useState(init.category);
  const [customCategory, setCustomCategory] = useState(init.customCategory);
  const [mode, setMode] = useState<string>(init.intent.mode || "booking_pos");
  const [modeTouched, setModeTouched] = useState(Boolean(init.intent.mode));
  const [step, setStep] = useState(0); // 0 = nama+alamat, 1 = bidang+mode
  const [loading, setLoading] = useState(false);
  const referralCode = init.referralCode;
  const resolvedSlug = slugFromName(slug || name);
  const finalCategory = category === "other" ? customCategory.trim() : category;

  function pickCategory(id: string) {
    setCategory(id);
    // Bidang usaha menyarankan mode — selama owner belum memilih mode sendiri.
    const suggested = categories.find((c) => c.id === id)?.mode;
    if (suggested && !modeTouched) setMode(suggested);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 0) {
      if (name.trim()) setStep(1);
      return;
    }
    if (!finalCategory) {
      toast.error("Pilih bidang usaha dulu.");
      return;
    }
    setLoading(true);
    try {
      const workspace = await createWorkspace({
        name,
        slug: resolvedSlug,
        business_category: finalCategory,
        app_mode: mode,
        referral_code: referralCode || undefined,
      });
      if (referralCode) window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
      clearStoredSignupIntent();
      trackSignupStep("business");
      toast.success("Bisnis berhasil dibuat. Yuk lanjut setup.");
      window.location.assign(getTenantAdminEntryUrl(workspace.slug, "/admin/dashboard"));
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Bisnis belum berhasil dibuat.");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {showIntentBadges && (signupIntent.plan || referralCode) ? (
        <div className="flex flex-wrap gap-2">
          {signupIntent.plan ? (
            <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-100">
              Paket incaran: {getSignupIntentPlanLabel(signupIntent)}
              {signupIntent.interval ? ` / ${signupIntent.interval === "annual" ? "Tahunan" : "Bulanan"}` : ""}
            </span>
          ) : null}
          {referralCode ? (
            <span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-100">
              Referral aktif: {referralCode}
            </span>
          ) : null}
        </div>
      ) : null}

      {step === 0 ? (
        <>
          <label className="block space-y-2">
            <Label>Nama usaha / tempat kamu</Label>
            <p className="text-xs text-slate-500">
              Tulis nama yang dikenal pelanggan, seperti di papan nama atau Instagram.
            </p>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Contoh: Kopi Senja, Studio Foto Ceria, Arena Futsal 99"
              autoFocus
              required
            />
          </label>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Link booking untuk pelangganmu</span>
              {!editSlug ? (
                <button
                  type="button"
                  onClick={() => setEditSlug(true)}
                  className="text-xs font-semibold text-[#174ea6] hover:underline"
                >
                  Ubah
                </button>
              ) : null}
            </div>
            {editSlug ? (
              <div className="relative">
                <Input
                  value={slug}
                  onChange={(event) => setSlug(event.target.value)}
                  placeholder={slugFromName(name) || "nama-usaha"}
                  className="bg-white pr-32"
                  autoFocus
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">
                  .bookinaja.com
                </span>
              </div>
            ) : (
              <p className="break-all text-sm font-semibold text-slate-900">
                {resolvedSlug || "nama-usaha"}.bookinaja.com
              </p>
            )}
            <p className="text-xs text-slate-500">
              Otomatis dari nama usaha. Link ini kamu bagikan ke pelanggan untuk booking atau pesan.
            </p>
          </div>

          <Button type="submit" disabled={!name.trim()} className="h-11 w-full">
            Lanjut
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </>
      ) : (
        <>
          <div className="space-y-2">
            <Label>Usahamu bergerak di bidang apa?</Label>
            <p className="text-xs text-slate-500">Kami siapkan menu & fitur yang cocok untuk bidangmu.</p>
            <div className="grid grid-cols-2 gap-2">
              {categories.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => pickCategory(item.id)}
                  className={`rounded-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                    category === item.id
                      ? "border-[#174ea6] bg-[#edf4ff] text-[#10275c]"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {category === "other" ? (
              <Input
                value={customCategory}
                onChange={(event) => setCustomCategory(event.target.value)}
                placeholder="Contoh: Music Rehearsal"
                autoFocus
              />
            ) : null}
          </div>

          <div className="space-y-2">
            <Label>Kamu butuh fitur apa?</Label>
            <p className="text-xs text-slate-500">Sudah kami pilihkan sesuai bidangmu. Ganti kalau kurang pas.</p>
            <div className="grid gap-2">
              {modes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    setModeTouched(true);
                  }}
                  className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    mode === m.id ? "border-[#174ea6] bg-[#edf4ff]" : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900">{m.label}</div>
                  <div className="text-xs text-slate-500">{m.desc}</div>
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">Bisa diubah kapan saja di Setelan.</p>
          </div>

          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setStep(0)} className="h-11" disabled={loading}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Kembali
            </Button>
            <Button type="submit" disabled={loading || !finalCategory} className="h-11 flex-1">
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {loading ? "Membuat bisnis..." : submitLabel}
              {!loading ? <ArrowRight className="ml-2 h-4 w-4" /> : null}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
