"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CakeSlice,
  CalendarCheck,
  Camera,
  Check,
  ChefHat,
  Coffee,
  CupSoda,
  Gamepad2,
  Gift,
  Layers,
  Loader2,
  Sandwich,
  ShoppingCart,
  Soup,
  Sparkles,
  Trophy,
  Truck,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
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
import { WhatsappField, type PhoneStatus } from "@/components/auth/whatsapp-field";
import api from "@/lib/api";
import { getAccountMe } from "@/lib/auth-client";
import { trackSignupStep } from "@/lib/tracking";
import { createWorkspace } from "@/lib/workspace-client";
import { getTenantAdminEntryUrl } from "@/lib/workspace-entry";

export const REFERRAL_STORAGE_KEY = "bookinaja_referral_code";

// Selaras dgn docs/kategori-bisnis-taxonomy.md & internal/tenant/category.go.
// mode = mode aplikasi yang paling umum untuk bidang itu (default, bisa diganti).
const categories: { id: string; label: string; mode: string; icon: LucideIcon }[] = [
  { id: "gaming_hub", label: "Gaming & Rental", mode: "booking_pos", icon: Gamepad2 },
  { id: "creative_space", label: "Studio & Creative", mode: "booking_only", icon: Camera },
  { id: "sport_center", label: "Sport & Lapangan", mode: "booking_pos", icon: Trophy },
  { id: "social_space", label: "Coworking & Ruang", mode: "booking_only", icon: Briefcase },
  { id: "cafe", label: "Cafe & Coffee", mode: "pos_only", icon: Coffee },
  { id: "restaurant", label: "Restoran", mode: "pos_only", icon: UtensilsCrossed },
  { id: "rumah_makan", label: "Rumah Makan", mode: "pos_only", icon: Soup },
  { id: "fast_food", label: "Cepat Saji", mode: "pos_only", icon: Sandwich },
  { id: "bakery", label: "Bakery & Dessert", mode: "pos_only", icon: CakeSlice },
  { id: "kedai_minuman", label: "Kedai Minuman", mode: "pos_only", icon: CupSoda },
  { id: "catering", label: "Katering", mode: "pos_only", icon: ChefHat },
  { id: "warung_kopi", label: "Warkop / Angkringan", mode: "pos_only", icon: Coffee },
  { id: "food_truck", label: "Food Truck", mode: "pos_only", icon: Truck },
  { id: "other", label: "Lainnya", mode: "", icon: Sparkles },
];

// Mode aplikasi - mirror mobile create_workspace (app_mode).
const modes: { id: string; label: string; desc: string; example: string; icon: LucideIcon }[] = [
  { id: "booking_pos", label: "Booking + Kasir", desc: "Pelanggan booking jam/tempat, kamu juga jual makanan, minuman atau produk.", example: "Rental PS, futsal, billiard", icon: Layers },
  { id: "booking_only", label: "Booking saja", desc: "Pelanggan pilih jadwal lalu bayar.", example: "Studio foto, coworking, ruang meeting", icon: CalendarCheck },
  { id: "pos_only", label: "Kasir saja", desc: "Catat pesanan & pembayaran tanpa jadwal.", example: "Cafe, resto, warung", icon: ShoppingCart },
];

function slugFromName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// 0812… / 812… / +62812… → 62812… (selaras normalizeAccountPhone di backend).
function normalizeWa(value: string) {
  const d = value.replace(/\D/g, "");
  if (d.startsWith("0")) return `62${d.slice(1)}`;
  return d.startsWith("8") ? `62${d}` : d;
}

// 6281234567890 → 0812••••890, cukup untuk dikenali pemiliknya.
function maskWa(value: string) {
  const d = normalizeWa(value).replace(/^62/, "0");
  return d.length < 9 ? d : `${d.slice(0, 4)}••••${d.slice(-3)}`;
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
  // Kode undangan (opsional) - bisa dari link /r/KODE atau diketik manual.
  const [referralCode, setReferralCode] = useState(init.referralCode);
  const [referralOpen, setReferralOpen] = useState(Boolean(init.referralCode));
  const referral = useReferralLookup(referralCode);
  // Nomor yang dihubungi pelanggan. Sengaja tanpa pilihan awal: nomor pribadi
  // owner tak boleh jadi kontak publik tanpa ia sadari.
  const [ownerPhone, setOwnerPhone] = useState("");
  const [waChoice, setWaChoice] = useState<"" | "owner" | "other">("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [businessPhoneStatus, setBusinessPhoneStatus] = useState<PhoneStatus>("idle");
  const businessWa = normalizeWa(businessPhone);
  const waOk = waChoice === "owner" || (waChoice === "other" && businessWa.length >= 10 && businessWa.length <= 15);
  const resolvedSlug = slugFromName(slug || name);

  useEffect(() => {
    let alive = true;
    getAccountMe()
      .then((me) => alive && setOwnerPhone((me.account.phone || "").trim()))
      .catch(() => undefined); // hanya untuk pratinjau nomor
    return () => {
      alive = false;
    };
  }, []);
  const finalCategory = category === "other" ? customCategory.trim() : category;

  function pickCategory(id: string) {
    setCategory(id);
    // Bidang usaha menyarankan mode - selama owner belum memilih mode sendiri.
    const suggested = categories.find((c) => c.id === id)?.mode;
    if (suggested && !modeTouched) setMode(suggested);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 0) {
      if (name.trim() && waOk) setStep(1);
      return;
    }
    if (!finalCategory) {
      toast.error("Pilih bidang usaha dulu.");
      return;
    }
    if (referralCode && referral.status === "invalid") {
      setStep(0);
      toast.error("Kode undangan tidak ditemukan. Perbaiki atau kosongkan.");
      return;
    }
    setLoading(true);
    try {
      const workspace = await createWorkspace({
        name,
        slug: resolvedSlug,
        business_category: finalCategory,
        app_mode: mode,
        whatsapp_number: waChoice === "other" ? businessWa : undefined,
        referral_code: referralCode && referral.status !== "invalid" ? referralCode : undefined,
      });
      if (referralCode) window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
      clearStoredSignupIntent();
      trackSignupStep("business");
      toast.success("Bisnis berhasil dibuat. Yuk lanjut setup.");
      const target = getTenantAdminEntryUrl(workspace.slug, "/admin/dashboard");
      if (workspace.referral_note) {
        // Beri waktu membaca alasan kode undangan tak terpasang sebelum pindah.
        toast.warning(workspace.referral_note);
        window.setTimeout(() => window.location.assign(target), 2500);
      } else {
        window.location.assign(target);
      }
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Bisnis belum berhasil dibuat.");
      setLoading(false);
    }
  }

  const suggestedMode = categories.find((c) => c.id === category)?.mode || "";

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {/* Header sub-langkah: posisi + judul yang berganti per langkah. */}
      <div>
        <div className="flex items-center gap-2">
          {[0, 1].map((i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? "w-8 bg-[#174ea6]" : i < step ? "w-4 bg-[#174ea6]/50" : "w-4 bg-slate-200"
              }`}
            />
          ))}
          <span className="ml-1 text-xs font-medium text-slate-400">Langkah {step + 1} dari 2</span>
        </div>
        <h1 className="mt-3 text-xl font-semibold tracking-tight text-slate-950">
          {step === 0 ? "Apa nama usahamu?" : "Usahamu jenis apa?"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {step === 0
            ? "Nama ini tampil di halaman booking & nota pelangganmu."
            : "Kami siapkan fitur yang cocok. Semua bisa diubah nanti di Setelan."}
        </p>
      </div>

      {showIntentBadges && signupIntent.plan ? (
        <div className="flex flex-wrap gap-2">
          {signupIntent.plan ? (
            <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-100">
              Paket incaran: {getSignupIntentPlanLabel(signupIntent)}
              {signupIntent.interval ? ` / ${signupIntent.interval === "annual" ? "Tahunan" : "Bulanan"}` : ""}
            </span>
          ) : null}
        </div>
      ) : null}

      {step === 0 ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="business-name">Nama usaha</Label>
            <Input
              id="business-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Contoh: Kopi Senja"
              className="h-12 text-base"
              autoFocus
              required
            />
            <p className="text-xs text-slate-500">Tulis seperti di papan nama atau Instagram usahamu.</p>
          </div>

          <div className="space-y-2">
            <Label id="business-wa-label">Nomor WhatsApp yang dihubungi pelanggan</Label>
            <div className="grid gap-2" role="radiogroup" aria-labelledby="business-wa-label">
              {(
                [
                  ["owner", "Sama dengan nomor saya", ownerPhone ? `${maskWa(ownerPhone)}, akan terlihat pelanggan` : "Nomor pribadimu akan terlihat pelanggan"],
                  ["other", "Pakai nomor lain", "Nomor admin, kasir, atau toko"],
                ] as const
              ).map(([id, title, desc]) => {
                const active = waChoice === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setWaChoice(id)}
                    className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                      active ? "border-[#174ea6] bg-[#edf4ff] ring-1 ring-[#174ea6]" : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{title}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">{desc}</span>
                    </span>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        active ? "border-[#174ea6] bg-[#174ea6] text-white" : "border-slate-300"
                      }`}
                    >
                      {active ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
            {waChoice === "other" ? (
              <div className="pt-1">
                <WhatsappField
                  value={businessPhone}
                  onChange={setBusinessPhone}
                  status={businessPhoneStatus}
                  onStatusChange={setBusinessPhoneStatus}
                  label="No. WhatsApp bisnis"
                  soft
                />
              </div>
            ) : null}
          </div>

          <div className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Link booking pelangganmu</span>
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
              <div className="relative mt-2">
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
              <p className="mt-1 break-all text-[15px] font-semibold">
                <span className={resolvedSlug ? "text-[#174ea6]" : "text-slate-300"}>{resolvedSlug || "nama-usaha"}</span>
                <span className="text-slate-400">.bookinaja.com</span>
              </p>
            )}
          </div>

          <ReferralField
            open={referralOpen}
            onOpen={() => setReferralOpen(true)}
            code={referralCode}
            onChange={(v) => setReferralCode(v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16))}
            lookup={referral}
          />

          <Button type="submit" disabled={!name.trim() || !waOk} className="h-12 w-full text-base">
            Lanjut
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </>
      ) : (
        <>
          <div className="space-y-2">
            <Label>Bidang usaha</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {categories.map((item) => {
                const active = category === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => pickCategory(item.id)}
                    aria-pressed={active}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2.5 text-left text-[13px] font-medium leading-tight transition-all ${
                      active
                        ? "border-[#174ea6] bg-[#edf4ff] text-[#10275c] ring-1 ring-[#174ea6]"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[#174ea6]" : "text-slate-400"}`} />
                    <span className="min-w-0">{item.label}</span>
                  </button>
                );
              })}
            </div>
            {category === "other" ? (
              <Input
                value={customCategory}
                onChange={(event) => setCustomCategory(event.target.value)}
                placeholder="Tulis bidang usahamu, misal: Ruang musik"
                autoFocus
              />
            ) : null}
          </div>

          {finalCategory ? (
            <div className="space-y-2">
              <Label>Fitur yang kamu butuhkan</Label>
              <div className="grid gap-2" role="radiogroup">
                {modes.map((m) => {
                  const active = mode === m.id;
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setMode(m.id);
                        setModeTouched(true);
                      }}
                      className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                        active
                          ? "border-[#174ea6] bg-[#edf4ff] ring-1 ring-[#174ea6]"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          active ? "bg-[#174ea6] text-white" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900">{m.label}</span>
                          {m.id === suggestedMode ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-100">
                              Cocok untuk bidangmu
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-xs leading-relaxed text-slate-500">{m.desc}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">Contoh: {m.example}</div>
                      </div>
                      <span
                        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          active ? "border-[#174ea6] bg-[#174ea6] text-white" : "border-slate-300"
                        }`}
                      >
                        {active ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-center text-xs text-slate-400">
              Pilih bidang usaha dulu, nanti kami sarankan fitur yang pas.
            </p>
          )}

          <div className="sticky bottom-0 -mx-5 -mb-1 flex gap-2 border-t border-slate-100 bg-white/95 px-5 py-3 backdrop-blur sm:static sm:mx-0 sm:mb-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:pt-1 sm:backdrop-blur-none">
            <Button type="button" variant="outline" onClick={() => setStep(0)} className="h-12" disabled={loading}>
              <ArrowLeft className="h-4 w-4" />
              <span className="sr-only sm:not-sr-only sm:ml-2">Kembali</span>
            </Button>
            <Button type="submit" disabled={loading || !finalCategory} className="h-12 flex-1 text-base">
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

type ReferralLookup = {
  status: "idle" | "checking" | "valid" | "invalid";
  name?: string;
  months?: number;
  valueMax?: number;
};

// Validasi kode undangan ke /public/referral/:code (debounce 400ms).
function useReferralLookup(code: string): ReferralLookup {
  // Hasil disimpan per kode; status diturunkan saat render (tanpa setState sinkron di effect).
  const [result, setResult] = useState<{ code: string; lookup: ReferralLookup } | null>(null);
  useEffect(() => {
    if (code.length < 4) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.get(`/public/referral/${encodeURIComponent(code)}`);
        if (!cancelled) {
          setResult({ code, lookup: { status: "valid", name: res.data?.name, months: res.data?.referred_months, valueMax: res.data?.month_value_max } });
        }
      } catch {
        if (!cancelled) setResult({ code, lookup: { status: "invalid" } });
      }
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code]);
  if (!code) return { status: "idle" };
  if (code.length < 4) return { status: "invalid" };
  if (result?.code === code) return result.lookup;
  return { status: "checking" };
}

function ReferralField({
  open,
  onOpen,
  code,
  onChange,
  lookup,
}: {
  open: boolean;
  onOpen: () => void;
  code: string;
  onChange: (value: string) => void;
  lookup: ReferralLookup;
}) {
  if (!open) {
    return (
      <button type="button" onClick={onOpen} className="text-sm font-semibold text-[#174ea6] hover:underline">
        Punya kode undangan?
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <Label htmlFor="referral-code">Kode undangan (opsional)</Label>
      <Input
        id="referral-code"
        value={code}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Contoh: WHITEBOX"
        className="font-mono uppercase tracking-wide"
        autoCapitalize="characters"
      />
      {lookup.status === "checking" ? (
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Mengecek kode...
        </p>
      ) : lookup.status === "valid" ? (
        <p className="flex items-start gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-100">
          <Gift className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Diundang oleh <b>{lookup.name}</b>. Kamu dapat bonus {lookup.months || 1} bulan gratis{lookup.valueMax ? ` (senilai hingga Rp${(lookup.valueMax * (lookup.months || 1)).toLocaleString("id-ID")})` : ""} saat mulai
            berlangganan.
          </span>
        </p>
      ) : lookup.status === "invalid" && code ? (
        <p className="text-xs text-rose-600">Kode tidak ditemukan. Cek lagi atau kosongkan.</p>
      ) : null}
    </div>
  );
}

/** Banner "Diundang oleh X" untuk halaman daftar (langkah akun/WA). */
export function ReferralInviteBanner({ code }: { code: string }) {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
  const lookup = useReferralLookup(clean);
  if (lookup.status !== "valid") return null;
  return (
    <div className="mb-5 flex items-start gap-2.5 rounded-2xl bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900 ring-1 ring-emerald-100">
      <Gift className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      <span>
        Kamu diundang oleh <b>{lookup.name}</b>. Dapat bonus {lookup.months || 1} bulan gratis{lookup.valueMax ? ` (senilai hingga Rp${(lookup.valueMax * (lookup.months || 1)).toLocaleString("id-ID")})` : ""} saat mulai
        berlangganan.
      </span>
    </div>
  );
}
