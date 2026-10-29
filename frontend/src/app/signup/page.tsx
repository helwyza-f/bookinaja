"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { BookinajaAuthLogo } from "@/components/auth/bookinaja-auth-logo";
import { CompactGoogleButton } from "@/components/auth/compact-google-button";
import { PasswordInput } from "@/components/auth/password-input";
import { WhatsappField, type PhoneStatus } from "@/components/auth/whatsapp-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { googleAuthAccount, signupAccount } from "@/lib/auth-client";
import { readAttribution, trackCompleteRegistration } from "@/lib/tracking";
import {
  getSignupIntentPlanLabel,
  hasSignupIntent,
  readSignupIntentFromParams,
  saveSignupIntent,
  signupIntentToQuery,
} from "@/lib/signup-intent";

const REFERRAL_STORAGE_KEY = "bookinaja_referral_code";

export default function SignupPage() {
  return (
    <Suspense fallback={<SignupShell />}>
      <SignupContent />
    </Suspense>
  );
}

function SignupShell() {
  return <main className="min-h-screen bg-[#f6f8fb]" />;
}

function SignupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneStatus, setPhoneStatus] = useState<PhoneStatus>("idle");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const signupIntent = useMemo(() => readSignupIntentFromParams(searchParams), [searchParams]);
  const referralCode = useMemo(
    () => (signupIntent.ref || "").trim().toUpperCase(),
    [signupIntent.ref],
  );
  const selectedPlanLabel = getSignupIntentPlanLabel(signupIntent);

  useEffect(() => {
    if (referralCode) {
      window.localStorage.setItem(REFERRAL_STORAGE_KEY, referralCode);
    }
    if (hasSignupIntent(signupIntent)) {
      saveSignupIntent(signupIntent);
    }
  }, [referralCode, signupIntent]);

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
        referral_code: referralCode || undefined,
        attribution: readAttribution(),
      });
      trackCompleteRegistration(); // konversi: akun bisnis berhasil dibuat
      toast.success(res.message || "Akun Bookinaja dibuat.");
      router.replace(
        `/signup/verify?email=${encodeURIComponent(email)}${res.email_sent ? "&sent=1" : "&sent=0"}`,
      );
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Signup belum berhasil.");
    } finally {
      setLoading(false);
    }
  }

  async function onGoogleCredential(credential: string) {
    setGoogleLoading(true);
    try {
      const res = await googleAuthAccount(credential, readAttribution());
      // CompleteRegistration hanya saat akun baru dibuat via Google (bukan login lama).
      if (res?.is_new_account) trackCompleteRegistration();
      toast.success("Masuk dengan Google berhasil.");
      const params = signupIntentToQuery(signupIntent);
      const query = params.toString();
      router.replace(query ? `/app/workspaces/new?${query}` : "/app/workspaces/new");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Google signup belum berhasil.");
    } finally {
      setGoogleLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-950">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-md items-center">
        <section className="w-full">
          <Button
            asChild
            variant="ghost"
            className="mb-4 w-fit gap-2 rounded-xl px-0 text-slate-500 hover:bg-transparent hover:text-slate-900"
          >
            <Link href="/">
              <ChevronLeft className="h-4 w-4" />
              <span>Kembali</span>
            </Link>
          </Button>
          <div className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-6 flex flex-col items-center space-y-4 text-center">
              <BookinajaAuthLogo priority />
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Buat akun bisnis</h1>
                <p className="mt-2 text-sm text-slate-500">
                  Setelah akun aktif, kamu lanjut membuat workspace pertama.
                </p>
              </div>
              {signupIntent.plan ? (
                <p className="mt-3 inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-100">
                  Niat paket: {selectedPlanLabel}
                  {signupIntent.interval ? ` / ${signupIntent.interval === "annual" ? "Tahunan" : "Bulanan"}` : ""}
                </p>
              ) : null}
              {referralCode ? (
                <p className="mt-3 inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-100">
                  Referral aktif: {referralCode}
                </p>
              ) : null}
            </div>

            <CompactGoogleButton
              text="signup_with"
              loading={googleLoading}
              onCredential={onGoogleCredential}
            />

            <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
              <div className="h-px flex-1 bg-slate-200" />
              atau
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <form onSubmit={onSubmit} className="space-y-4">
              <label className="block space-y-2">
                <Label>Nama</Label>
                <Input
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Nama kamu"
                  autoComplete="name"
                  className="text-slate-950 placeholder:text-slate-400 dark:border-slate-200 dark:bg-white dark:text-slate-950 dark:placeholder:text-slate-400"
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
                  className="text-slate-950 placeholder:text-slate-400 dark:border-slate-200 dark:bg-white dark:text-slate-950 dark:placeholder:text-slate-400"
                  required
                />
              </label>
              <WhatsappField
                value={phone}
                onChange={setPhone}
                status={phoneStatus}
                onStatusChange={setPhoneStatus}
              />
              <label className="block space-y-2">
                <Label>Password</Label>
                <PasswordInput
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                  minLength={6}
                  required
                />
              </label>
              <Button
                type="submit"
                disabled={loading || phoneStatus === "validating"}
                className="h-12 w-full rounded-2xl text-sm font-bold shadow-[0_14px_30px_rgba(37,99,235,0.22)]"
              >
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {loading ? "Membuat akun..." : "Buat akun"}
                {!loading ? <ArrowRight className="ml-2 h-4 w-4" /> : null}
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-slate-500">
              Sudah punya akun?{" "}
              <Link href="/login" className="font-semibold text-blue-700">
                Login
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
