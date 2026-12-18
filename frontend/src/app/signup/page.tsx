"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { getCookie } from "cookies-next";
import { ArrowRight, Check, ChevronLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { BookinajaAuthLogo } from "@/components/auth/bookinaja-auth-logo";
import { CompactGoogleButton } from "@/components/auth/compact-google-button";
import { PasswordInput } from "@/components/auth/password-input";
import { OWNER_PHONE_HINT, OWNER_PHONE_LABEL, WhatsappField, type PhoneStatus } from "@/components/auth/whatsapp-field";
import { BusinessForm, REFERRAL_STORAGE_KEY, ReferralInviteBanner } from "@/components/onboarding/business-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getAccountMe, googleAuthAccount, signupAccount } from "@/lib/auth-client";
import { clearTenantSession } from "@/lib/tenant-session";
import { readAttribution, trackCompleteRegistration, trackSignupStep } from "@/lib/tracking";
import { hasSignupIntent, readSignupIntentFromParams, saveSignupIntent } from "@/lib/signup-intent";

// Wizard daftar 3 langkah - satu halaman, tanpa login ulang:
//   1. Akun      (Google / nama+email+WA+password) → langsung masuk
//   2. WhatsApp  (+ password) hanya bila akun belum punya nomor / password,
//                mis. daftar via Google
//   3. Bisnis    (nama + alamat web → bidang + mode) → dashboard
// Akun yang sudah login tapi belum selesai (belum WA / belum punya bisnis)
// dilanjutkan otomatis ke langkah yang tersisa (login & /app mengarah ke sini).
type Step = "checking" | "account" | "whatsapp" | "business";

const STEPS: { key: Exclude<Step, "checking">; label: string }[] = [
  { key: "account", label: "Akun" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "business", label: "Bisnis" },
];

function apiError(error: unknown, fallback: string) {
  return (error as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
}

export default function SignupPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-slate-50" />}>
      <SignupWizard />
    </Suspense>
  );
}

function SignupWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [step, setStep] = useState<Step>("checking");
  // Yang masih kurang di akun (diisi di langkah "whatsapp").
  const [needPhone, setNeedPhone] = useState(true);
  const [needPassword, setNeedPassword] = useState(false);
  const [accountEmail, setAccountEmail] = useState("");
  const signupIntent = useMemo(() => readSignupIntentFromParams(searchParams), [searchParams]);

  // Simpan niat paket / mode / referral dari landing agar terbawa ke langkah bisnis.
  useEffect(() => {
    const ref = (signupIntent.ref || "").trim().toUpperCase();
    if (ref) window.localStorage.setItem(REFERRAL_STORAGE_KEY, ref);
    if (hasSignupIntent(signupIntent)) saveSignupIntent(signupIntent);
  }, [signupIntent]);

  // Tentukan langkah dari status akun (resume bila sudah login).
  async function resolveStep() {
    if (!getCookie("account_token")) {
      setStep("account");
      return;
    }
    try {
      const me = await getAccountMe();
      setAccountEmail(me.account.email || "");
      if (me.workspaces.length > 0) {
        router.replace("/app/workspaces");
        return;
      }
      const phoneMissing = !(me.account.phone || "").trim();
      const passwordMissing = Boolean(me.account.password_setup_required);
      setNeedPhone(phoneMissing);
      setNeedPassword(passwordMissing);
      setStep(phoneMissing || passwordMissing ? "whatsapp" : "business");
    } catch {
      setStep("account");
    }
  }

  useEffect(() => {
    void resolveStep();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function signOut() {
    clearTenantSession();
    setAccountEmail("");
    setStep("account");
  }

  // Langkah WhatsApp hanya untuk akun yang belum lengkap (mis. daftar via
  // Google tanpa nomor WA). Jalur email mengisi WA di langkah Akun → 2 langkah.
  const [usedWhatsappStep, setUsedWhatsappStep] = useState(false);
  if (step === "whatsapp" && !usedWhatsappStep) setUsedWhatsappStep(true);
  const steps = usedWhatsappStep ? STEPS : STEPS.filter((s) => s.key !== "whatsapp");
  const activeIndex = steps.findIndex((s) => s.key === step);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto grid min-h-screen max-w-5xl gap-8 px-4 py-6 lg:grid-cols-[0.85fr_1fr] lg:items-center lg:py-10">
        <aside className="hidden lg:block">
          <BookinajaAuthLogo priority />
          <h2 className="mt-8 text-3xl font-semibold leading-tight tracking-tight">
            Bisnismu siap terima booking & transaksi dalam hitungan menit.
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            Gratis selama masa trial, tanpa kartu kredit. Cocok untuk rental, studio, lapangan, cafe, dan resto.
          </p>
          <ol className="mt-8 space-y-4">
            {[
              ["Buat akun", "Pakai Google atau email, langsung masuk."],
              ["Isi data bisnis", "Nama, alamat web, dan bidang usaha."],
              ["Setup di dashboard", "Tambah layanan/menu, lalu terbitkan halamanmu."],
            ].map(([title, desc], i) => (
              <li key={title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#174ea6] text-xs font-bold text-white">
                  {i + 1}
                </span>
                <div>
                  <div className="text-sm font-semibold">{title}</div>
                  <div className="text-sm text-slate-500">{desc}</div>
                </div>
              </li>
            ))}
          </ol>
        </aside>

        <section className="mx-auto w-full min-w-0 max-w-md">
          {step === "account" ? (
            <Button asChild variant="ghost" className="mb-4 w-fit gap-2 rounded-xl px-0 text-slate-500 hover:bg-transparent hover:text-slate-900">
              <Link href="/">
                <ChevronLeft className="h-4 w-4" />
                <span>Kembali</span>
              </Link>
            </Button>
          ) : null}

          <div className="w-full rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex justify-center lg:hidden">
              <BookinajaAuthLogo priority />
            </div>

            {step !== "checking" ? (
              <ol className="mb-6 flex items-center gap-2" aria-label="Langkah pendaftaran">
                {steps.map((s, i) => {
                  const done = i < activeIndex;
                  const active = i === activeIndex;
                  return (
                    <li key={s.key} className="flex flex-1 items-center gap-2">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          done ? "bg-emerald-500 text-white" : active ? "bg-[#174ea6] text-white" : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                      </span>
                      <span className={`text-xs font-semibold ${active ? "text-slate-900" : "text-slate-400"}`}>{s.label}</span>
                      {i < steps.length - 1 ? <span className="h-px flex-1 bg-slate-200" /> : null}
                    </li>
                  );
                })}
              </ol>
            ) : null}

            {(step === "account" || step === "whatsapp") && signupIntent.ref ? (
              <ReferralInviteBanner code={signupIntent.ref} />
            ) : null}

            {step === "checking" ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
              </div>
            ) : null}

            {step === "account" ? (
              <AccountStep
                onDone={(email, hasPhone, hasPassword) => {
                  setAccountEmail(email);
                  setNeedPhone(!hasPhone);
                  setNeedPassword(!hasPassword);
                  setStep(hasPhone && hasPassword ? "business" : "whatsapp");
                }}
                onExistingAccount={() => void resolveStep()}
              />
            ) : null}

            {step === "whatsapp" ? <WhatsappStep needPhone={needPhone} needPassword={needPassword} onDone={() => setStep("business")} /> : null}

            {step === "business" ? (
              <>
                <BusinessForm />
              </>
            ) : null}

            {step === "whatsapp" || step === "business" ? (
              <p className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-400">
                {accountEmail ? <>Masuk sebagai <span className="font-medium text-slate-600">{accountEmail}</span> · </> : null}
                <button type="button" onClick={signOut} className="font-semibold text-slate-500 hover:text-slate-800">
                  Bukan kamu? Keluar
                </button>
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}

function AccountStep({
  onDone,
  onExistingAccount,
}: {
  onDone: (email: string, hasPhone: boolean, hasPassword: boolean) => void;
  onExistingAccount: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneStatus, setPhoneStatus] = useState<PhoneStatus>("idle");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phoneStatus !== "valid") {
      toast.error("Masukkan nomor WhatsApp aktif dulu.");
      return;
    }
    setLoading(true);
    try {
      const res = await signupAccount({
        name: name.trim() || undefined,
        email,
        phone: phone.trim(),
        password,
        referral_code: window.localStorage.getItem(REFERRAL_STORAGE_KEY) || undefined,
        attribution: readAttribution(),
      });
      trackCompleteRegistration();
      trackSignupStep("account");
      if (!res.token) {
        // Server lama tanpa token sesi → minta login manual.
        toast.success("Akun dibuat. Silakan masuk untuk lanjut.");
        window.location.assign(`/login?next=${encodeURIComponent("/signup")}`);
        return;
      }
      toast.success("Akun dibuat. Tinggal isi data bisnis.");
      onDone(res.account.email || email, true, true);
    } catch (error) {
      toast.error(apiError(error, "Pendaftaran belum berhasil."));
    } finally {
      setLoading(false);
    }
  }

  async function onGoogleCredential(credential: string) {
    setGoogleLoading(true);
    try {
      const res = await googleAuthAccount(credential, readAttribution());
      if (res?.is_new_account) {
        trackCompleteRegistration();
        trackSignupStep("account");
        onDone(
          res.account.email,
          Boolean((res.account.phone || "").trim()),
          res.account.password_setup_required === undefined ? true : !res.account.password_setup_required,
        );
        return;
      }
      // Akun lama yang klik Google di halaman daftar → lanjutkan sesuai statusnya.
      toast.success("Kamu sudah punya akun, kami lanjutkan.");
      onExistingAccount();
    } catch (error) {
      toast.error(apiError(error, "Daftar dengan Google belum berhasil."));
    } finally {
      setGoogleLoading(false);
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Buat akun bisnis</h1>
      <p className="mt-1 mb-5 text-sm text-slate-500">Gratis selama masa trial · tanpa kartu kredit.</p>

      <CompactGoogleButton text="signup_with" loading={googleLoading} onCredential={onGoogleCredential} />

      <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
        <div className="h-px flex-1 bg-slate-200" />
        atau pakai email
        <div className="h-px flex-1 bg-slate-200" />
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <label className="block space-y-2">
          <Label>Nama kamu</Label>
          <Input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nama pemilik / pengelola"
            autoComplete="name"
            required
          />
        </label>
        <label className="block space-y-2">
          <Label>Email</Label>
          <Input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="owner@bisnis.com"
            autoComplete="email"
            required
          />
        </label>
        <WhatsappField
          value={phone}
          onChange={setPhone}
          status={phoneStatus}
          onStatusChange={setPhoneStatus}
          label={OWNER_PHONE_LABEL}
          hint={`${OWNER_PHONE_HINT} Nomor admin/toko diisi di langkah berikutnya.`}
        />
        <label className="block space-y-2">
          <Label>Password</Label>
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" minLength={6} required />
        </label>
        <Button
          type="submit"
          disabled={loading || phoneStatus === "validating"}
          className="h-12 w-full rounded-2xl text-sm font-bold"
        >
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {loading ? "Membuat akun..." : "Buat akun & lanjut"}
          {!loading ? <ArrowRight className="ml-2 h-4 w-4" /> : null}
        </Button>
        <p className="text-center text-xs text-slate-400">
          Dengan mendaftar, kamu menyetujui{" "}
          <Link href="/terms" className="underline">Syarat</Link> &{" "}
          <Link href="/privacy" className="underline">Kebijakan Privasi</Link>, serta menerima info akun dan
          bantuan dari tim Bookinaja lewat WhatsApp. Bisa berhenti kapan saja dengan membalas BERHENTI.
        </p>
      </form>

      <p className="mt-5 text-center text-sm text-slate-500">
        Sudah punya akun?{" "}
        <Link href="/login" className="font-semibold text-blue-700">
          Masuk
        </Link>
      </p>
    </>
  );
}

function WhatsappStep({
  needPhone,
  needPassword,
  onDone,
}: {
  needPhone: boolean;
  needPassword: boolean;
  onDone: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<PhoneStatus>("idle");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const phoneOk = !needPhone || status === "valid";
  const passwordOk = !needPassword || password.trim().length >= 6;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!phoneOk || !passwordOk || saving) return;
    setSaving(true);
    try {
      // Password dulu: kalau gagal, nomor belum tersimpan & bisa diulang utuh.
      if (needPassword) await api.post("/app/account/password/setup", { new_password: password.trim() });
      if (needPhone) await api.post("/app/account/phone", { phone });
      trackSignupStep("whatsapp");
      onDone();
    } catch (error) {
      toast.error(apiError(error, "Gagal menyimpan nomor."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          {needPhone && needPassword ? "Lengkapi akunmu" : needPhone ? "Nomor WhatsApp kamu" : "Buat password"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {needPhone
            ? "Isi nomor kamu sendiri sebagai owner. Nomor admin/toko diisi di langkah berikutnya."
            : "Supaya kamu juga bisa masuk pakai email & password, misalnya dari aplikasi HP."}
        </p>
      </div>
      {needPhone ? (
        <WhatsappField
          value={phone}
          onChange={setPhone}
          status={status}
          onStatusChange={setStatus}
          label={OWNER_PHONE_LABEL}
          hint={OWNER_PHONE_HINT}
        />
      ) : null}
      {needPassword ? (
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700">Password</label>
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" minLength={6} required />
          <p className="text-xs text-slate-500">
            Minimal 6 karakter. Kamu tetap bisa masuk pakai Google seperti biasa.
          </p>
        </div>
      ) : null}
      <Button type="submit" disabled={!phoneOk || !passwordOk || saving} className="h-11 w-full">
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Lanjut
        {!saving ? <ArrowRight className="ml-2 h-4 w-4" /> : null}
      </Button>
    </form>
  );
}
