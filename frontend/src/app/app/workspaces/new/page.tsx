"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, LogOut } from "lucide-react";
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
import { clearTenantSession } from "@/lib/tenant-session";
import { createWorkspace } from "@/lib/workspace-client";
import { getTenantAdminEntryUrl } from "@/lib/workspace-entry";

const REFERRAL_STORAGE_KEY = "bookinaja_referral_code";

// Selaras dgn docs/kategori-bisnis-taxonomy.md & internal/tenant/category.go.
// model: booking → reservasi berbasis waktu; fnb → kasir/makan di tempat.
const categories = [
  { id: "gaming_hub", label: "Gaming & Rental", model: "booking" },
  { id: "creative_space", label: "Studio & Creative", model: "booking" },
  { id: "sport_center", label: "Sport & Courts", model: "booking" },
  { id: "social_space", label: "Social & Office", model: "booking" },
  { id: "cafe", label: "Cafe & Coffee Shop", model: "fnb" },
  { id: "restaurant", label: "Restoran", model: "fnb" },
  { id: "rumah_makan", label: "Rumah Makan / Warung", model: "fnb" },
  { id: "fast_food", label: "Cepat Saji", model: "fnb" },
  { id: "bakery", label: "Bakery & Dessert", model: "fnb" },
  { id: "kedai_minuman", label: "Kedai Minuman / Boba", model: "fnb" },
  { id: "catering", label: "Katering", model: "fnb" },
  { id: "warung_kopi", label: "Warung Kopi / Angkringan", model: "fnb" },
  { id: "food_truck", label: "Food Truck", model: "fnb" },
  { id: "other", label: "Kategori lain", model: "other" },
];

// Mode aplikasi — mirror mobile create_workspace (app_mode).
const modes = [
  { id: "booking_pos", label: "Reservasi + Kasir", desc: "Booking dan kasir jalan bersamaan." },
  { id: "booking_only", label: "Reservasi saja", desc: "Booking murni — tanpa kasir atau menu." },
  { id: "pos_only", label: "Kasir saja", desc: "Kasir/menu — tanpa reservasi." },
];

function slugFromName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export default function NewWorkspacePage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#f6f8fb]" />}>
      <NewWorkspaceContent />
    </Suspense>
  );
}

function NewWorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [category, setCategory] = useState("gaming_hub");
  const [customCategory, setCustomCategory] = useState("");
  const [mode, setMode] = useState("booking_pos"); // booking_pos | booking_only | pos_only
  const [step, setStep] = useState(0); // 0 = nama+alamat, 1 = mode+kategori
  const [storedReferralCode, setStoredReferralCode] = useState("");
  const [storedIntentLoaded, setStoredIntentLoaded] = useState(false);
  const [loading, setLoading] = useState(false);

  const urlIntent = useMemo(() => readSignupIntentFromParams(searchParams), [searchParams]);
  const [signupIntent, setSignupIntent] = useState(urlIntent);
  const resolvedSlug = slugFromName(slug || name);
  const finalCategory = category === "other" ? customCategory.trim() : category;
  const referralCode = useMemo(
    () => (signupIntent.ref || storedReferralCode || "").trim().toUpperCase(),
    [signupIntent.ref, storedReferralCode],
  );

  useEffect(() => {
    const stored = getStoredSignupIntent();
    const merged = mergeSignupIntent(stored, urlIntent);
    setSignupIntent(merged);
    if (hasSignupIntent(merged)) {
      saveSignupIntent(merged);
    }
    setStoredIntentLoaded(true);
  }, [urlIntent]);

  // Mode dari landing (intent) → set default pilihan mode.
  useEffect(() => {
    if (!storedIntentLoaded) return;
    if (signupIntent.mode) setMode(signupIntent.mode);
  }, [signupIntent.mode, storedIntentLoaded]);

  useEffect(() => {
    if (!storedIntentLoaded) return;
    const desiredCategory = (signupIntent.category || "").trim();
    if (!desiredCategory) return;
    const knownCategory = categories.find((item) => item.id === desiredCategory);
    if (knownCategory) {
      setCategory(knownCategory.id);
      return;
    }
    setCategory("other");
    setCustomCategory(desiredCategory);
  }, [signupIntent.category, storedIntentLoaded]);

  useEffect(() => {
    const fromUrl = (searchParams.get("ref") || "").trim().toUpperCase();
    if (fromUrl) {
      window.localStorage.setItem(REFERRAL_STORAGE_KEY, fromUrl);
      setStoredReferralCode(fromUrl);
      return;
    }
    setStoredReferralCode(window.localStorage.getItem(REFERRAL_STORAGE_KEY) || "");
  }, [searchParams]);

  function handleSignOut() {
    clearTenantSession();
    router.replace("/login?signed_out=1");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!finalCategory) {
      toast.error("Isi kategori bisnis dulu.");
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
      if (referralCode) {
        window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
      }
      clearStoredSignupIntent();
      toast.success("Bisnis berhasil dibuat. Lanjut setup.");
      // Create workspace → dashboard (checklist Setup Bisnis dari onboarding-summary
      // tampil di sana). Wizard lama; Guided Setup Flow tidak dipakai sbg entry.
      window.location.assign(getTenantAdminEntryUrl(workspace.slug, "/admin/dashboard"));
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Bisnis belum berhasil dibuat.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl px-5 py-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <Button asChild variant="ghost" className="h-9 px-0">
          <Link href="/app/workspaces">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Kembali
          </Link>
        </Button>
        <Button type="button" variant="outline" className="h-9 shrink-0" onClick={handleSignOut}>
          <LogOut className="mr-2 h-4 w-4" />
          Sign out
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <section>
          <h1 className="text-3xl font-semibold tracking-normal">Buat bisnis pertamamu</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            Isi nama bisnis dan kategori, lalu lanjut ke setup unit pertama.
          </p>
          {signupIntent.plan ? (
            <p className="mt-4 inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-100">
              Paket yang kamu incar: {getSignupIntentPlanLabel(signupIntent)}
              {signupIntent.interval ? ` / ${signupIntent.interval === "annual" ? "Tahunan" : "Bulanan"}` : ""}
            </p>
          ) : null}
          {referralCode ? (
            <p className="mt-4 inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-100">
              Referral aktif: {referralCode}
            </p>
          ) : null}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          {/* Indikator langkah — mirror mobile create_workspace (2 langkah). */}
          <div className="mb-5 flex items-center gap-2 text-xs font-medium text-slate-500">
            <span className={step === 0 ? "text-[#174ea6]" : ""}>1. Nama & alamat</span>
            <span className="h-px flex-1 bg-slate-200" />
            <span className={step === 1 ? "text-[#174ea6]" : ""}>2. Mode & kategori</span>
          </div>

          <form onSubmit={onSubmit} className="space-y-5">
            {step === 0 ? (
              <>
                <label className="block space-y-2">
                  <Label>Nama bisnis</Label>
                  <Input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Contoh: Nexus Gaming Hub"
                    required
                  />
                </label>

                <label className="block space-y-2">
                  <Label>Alamat halaman</Label>
                  {/* Ini slug/subdomain (alamat web tenant), bukan alamat fisik.
                      Suffix .bookinaja.com inline biar jelas — selaras mobile
                      ("ALAMAT HALAMAN" + suffixText). */}
                  <div className="relative">
                    <Input
                      value={slug}
                      onChange={(event) => setSlug(event.target.value)}
                      placeholder={slugFromName(name) || "nexus-gaming"}
                      className="pr-32"
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">
                      .bookinaja.com
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Opsional — dibuat otomatis dari nama bisnis bila dikosongkan.
                    {" "}Halamanmu: {resolvedSlug || "bisnis"}.bookinaja.com
                  </p>
                </label>

                <Button
                  type="button"
                  disabled={!name.trim()}
                  onClick={() => setStep(1)}
                  className="h-10 w-full"
                >
                  Lanjut
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Mode aplikasi</Label>
                  <div className="grid gap-2">
                    {modes.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMode(m.id)}
                        className={`rounded-lg border px-3 py-3 text-left transition-colors ${
                          mode === m.id
                            ? "border-[#174ea6] bg-[#edf4ff]"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="text-sm font-semibold text-slate-900">{m.label}</div>
                        <div className="text-xs text-slate-500">{m.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Bidang usaha</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {categories.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCategory(item.id)}
                        className={`rounded-lg border px-3 py-3 text-left text-sm font-medium transition-colors ${
                          category === item.id
                            ? "border-[#174ea6] bg-[#edf4ff] text-[#10275c]"
                            : "border-slate-200 bg-white text-slate-700"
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
                    />
                  ) : null}
                </div>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep(0)}
                    className="h-10"
                  >
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Kembali
                  </Button>
                  <Button
                    type="submit"
                    disabled={loading || !name.trim() || !finalCategory.trim()}
                    className="h-10 flex-1"
                  >
                    {loading ? "Membuat bisnis..." : "Buat bisnis & lanjut setup"}
                    {!loading ? <ArrowRight className="ml-2 h-4 w-4" /> : null}
                  </Button>
                </div>
              </>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}
