"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import { CheckCircle2, ChevronLeft, Loader2, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { BookinajaAuthLogo } from "@/components/auth/bookinaja-auth-logo";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestAccountPasswordReset, resetAccountPassword } from "@/lib/auth-client";

// Tujuan link "Atur password baru" di email akun (owner & staff). Di HP Android
// dengan aplikasi terpasang, link yang sama dibuka oleh aplikasi.
type Step = "form" | "done" | "request" | "sent";

const INPUT_CLASS =
  "text-slate-950 placeholder:text-slate-400 dark:border-slate-200 dark:bg-white dark:text-slate-950 dark:placeholder:text-slate-400";
const SUBMIT_CLASS = "h-12 w-full rounded-2xl text-sm font-bold";

function apiError(error: unknown) {
  return (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
}

function ResetPasswordScreen() {
  const token = (useSearchParams().get("token") || "").trim();
  const [step, setStep] = useState<Step>(token ? "form" : "request");
  const [expired, setExpired] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Server membuang spasi di ujung; tolak di sini agar password yang
    // tersimpan sama persis dengan yang diketik.
    if (password !== password.trim()) return setError("Password tidak boleh diawali atau diakhiri spasi.");
    if (password.length < 6) return setError("Password minimal 6 karakter.");
    if (password !== confirm) return setError("Kedua password belum sama.");
    setError("");
    setLoading(true);
    try {
      await resetAccountPassword(token, password);
      setStep("done");
    } catch (err) {
      const message = apiError(err);
      if (message && /kedaluwarsa|tidak valid/i.test(message)) {
        setExpired(true);
        setStep("request");
      } else {
        setError(message || "Password belum berhasil disimpan. Cek koneksi lalu coba lagi.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function onSubmitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    try {
      await requestAccountPasswordReset(email.trim());
      setStep("sent");
    } catch (err) {
      toast.error(apiError(err) || "Link belum berhasil dikirim. Coba lagi.");
    } finally {
      setLoading(false);
    }
  }

  const copy = {
    form: ["Atur password baru", "Password ini dipakai untuk masuk di web dan aplikasi Bookinaja."],
    done: ["Password berhasil diganti", "Silakan masuk dengan password barumu."],
    request: expired
      ? ["Link sudah tidak berlaku", "Link hanya berlaku 30 menit dan sekali pakai. Masukkan emailmu untuk mendapat link baru."]
      : ["Lupa password?", "Masukkan email akunmu, nanti kami kirim link untuk membuat password baru."],
    sent: ["Cek emailmu", `Kalau ${email.trim()} terdaftar, link untuk membuat password baru sudah kami kirim. Cek juga folder Spam.`],
  }[step];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-950">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-md items-center">
        <section className="w-full">
          <Button
            asChild
            variant="ghost"
            className="mb-4 w-fit gap-2 rounded-xl px-0 text-slate-500 hover:bg-transparent hover:text-slate-900"
          >
            <Link href="/login">
              <ChevronLeft className="h-4 w-4" />
              <span>Kembali ke login</span>
            </Link>
          </Button>
          <div className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-6 flex flex-col items-center space-y-4 text-center" aria-live="polite">
              <BookinajaAuthLogo priority />
              {step === "done" ? <CheckCircle2 className="h-10 w-10 text-emerald-600" aria-hidden /> : null}
              {step === "sent" ? <MailCheck className="h-10 w-10 text-blue-600" aria-hidden /> : null}
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">{copy[0]}</h1>
                <p className="mt-2 break-words text-sm leading-6 text-slate-500">{copy[1]}</p>
              </div>
            </div>

            {step === "form" ? (
              <form onSubmit={onSubmitPassword} className="space-y-4">
                <label className="block space-y-2">
                  <Label>Password baru</Label>
                  <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" required />
                </label>
                <label className="block space-y-2">
                  <Label>Ulangi password baru</Label>
                  <PasswordInput value={confirm} onChange={setConfirm} placeholder="Ketik ulang password" autoComplete="new-password" required />
                </label>
                {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
                <Button type="submit" disabled={loading} className={SUBMIT_CLASS}>
                  {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {loading ? "Menyimpan..." : "Simpan password"}
                </Button>
              </form>
            ) : null}

            {step === "request" ? (
              <form onSubmit={onSubmitEmail} className="space-y-4">
                <label className="block space-y-2">
                  <Label>Email</Label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="owner@bisnis.com"
                    autoComplete="email"
                    className={INPUT_CLASS}
                    required
                  />
                </label>
                <Button type="submit" disabled={loading} className={SUBMIT_CLASS}>
                  {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {loading ? "Mengirim..." : expired ? "Kirim link baru" : "Kirim link"}
                </Button>
              </form>
            ) : null}

            {step === "done" || step === "sent" ? (
              <Button asChild className={SUBMIT_CLASS}>
                <Link href="/login">{step === "done" ? "Masuk sekarang" : "Kembali ke login"}</Link>
              </Button>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <ResetPasswordScreen />
    </Suspense>
  );
}
