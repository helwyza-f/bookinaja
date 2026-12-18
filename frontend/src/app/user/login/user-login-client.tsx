"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  ChevronLeft,
  Loader2,
  Lock,
  Mail,
  MessageSquareText,
  Phone,
  ShieldCheck,
} from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CustomerGoogleAuth } from "@/components/customer/customer-google-auth";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { toast } from "sonner";
import {
  getTenantMismatchMessage,
  setCustomerAuthCookie,
} from "@/lib/tenant-session";
import {
  getCustomerPostAuthUrl,
  getCentralCustomerAuthUrl,
  getCentralAdminAuthUrl,
  getTenantSlugFromBrowser,
} from "@/lib/tenant";

type AuthView = "hub" | "wa" | "email";
type WaStep = "phone" | "register" | "otp";
type ForgotMode = "wa" | "email";

type ApiError = {
  response?: {
    data?: {
      error?: string;
    };
  };
};

function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === "object" && error !== null && "response" in error) {
    const apiError = error as ApiError;
    return apiError.response?.data?.error || fallback;
  }

  return fallback;
}

// Ikon brand WhatsApp (currentColor → putih di atas tombol hijau).
function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M.057 24l1.687-6.163a11.867 11.867 0 01-1.587-5.945C.16 5.335 5.495 0 12.05 0a11.817 11.817 0 018.413 3.488 11.824 11.824 0 013.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 01-5.688-1.448L.057 24zM6.597 20.13c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884a9.86 9.86 0 001.51 5.26l-.999 3.648 3.978-1.315zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.078 4.487.71.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
    </svg>
  );
}

export default function UserLoginClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Hub pemilih metode → screen fokus per metode (separation of concern).
  const [view, setView] = useState<AuthView>("hub");
  const [waStep, setWaStep] = useState<WaStep>("phone");
  // Nama untuk cabang daftar (identifier-first): muncul saat nomor belum terdaftar.
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  // OTP: jalur pengirimnya (login / aktivasi daftar) + jeda kirim ulang (60 dtk, sama dgn backend).
  const [otpMode, setOtpMode] = useState<"login" | "register">("login");
  const [resendIn, setResendIn] = useState(0);
  const [resending, setResending] = useState(false);
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotMode, setForgotMode] = useState<ForgotMode>("wa");
  const [forgotStep, setForgotStep] = useState<"request" | "verify">("request");
  const [forgotPhone, setForgotPhone] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotCode, setForgotCode] = useState("");
  const [forgotPassword, setForgotPassword] = useState("");
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);

  const nextPath = searchParams.get("next") || "/user/me";
  const tenantQuery = searchParams.get("tenant");
  const postAuthTarget = getCustomerPostAuthUrl({
    tenantSlug: tenantQuery,
    next: nextPath,
  });
  const registerHref = getCentralCustomerAuthUrl("register", {
    tenantSlug: tenantQuery,
    next: nextPath,
    reason: searchParams.get("reason"),
  });
  // Pintu masuk pemilik bisnis/staf - dipindah dari navbar landing ke sini agar
  // navbar publik fokus ke customer. Membawa konteks tenant bila ada.
  const adminHref = getCentralAdminAuthUrl({ tenantSlug: tenantQuery });

  useEffect(() => {
    if (searchParams.get("reason") !== "tenant-mismatch") return;
    const message = getTenantMismatchMessage("customer");
    toast.info(message.title, {
      description: message.description,
      duration: 5000,
    });
  }, [searchParams]);

  useEffect(() => {
    const tenantSlug = getTenantSlugFromBrowser();
    if (!tenantSlug) return;

    const next = searchParams.get("next") || "/user/me";
    const target = getCentralCustomerAuthUrl("login", {
      tenantSlug,
      next,
      reason: searchParams.get("reason"),
    });
    const current = typeof window !== "undefined" ? window.location.href : "";
    if (current !== target) {
      window.location.replace(target);
    }
  }, [searchParams]);

  // Input tanpa awalan: pengguna ketik 812..., disimpan sebagai 0812...
  // (format yg diharapkan backend). Tempel "+62"/"62"/"0" tetap dinormalkan.
  const syncPhone = (value: string) => {
    let d = value.replace(/\D/g, "");
    if (d.startsWith("62")) d = d.slice(2);
    d = d.replace(/^0+/, "").slice(0, 13);
    setPhone(d ? `0${d}` : "");
  };
  const phoneLocal = phone.replace(/^0/, "");
  const formatLocal = (d: string) =>
    d.replace(/^(\d{3})(\d{0,4})(\d{0,6})$/, (_, a, b, c) => [a, b, c].filter(Boolean).join(" "));
  const phoneDisplay = phoneLocal ? `+62 ${formatLocal(phoneLocal)}` : "";

  const handleRequestOtp = async () => {
    const cleanedPhone = phone.replace(/\D/g, "");

    if (!cleanedPhone || cleanedPhone.length < 9) {
      toast.error("Nomor WhatsApp belum valid");
      return;
    }

    setLoading(true);
    try {
      await api.post("/public/customer/login", { phone: cleanedPhone });
      setPhone(cleanedPhone);
      setOtpMode("login");
      setResendIn(60);
      setWaStep("otp");
      toast.success("Kode OTP dikirim ke WhatsApp");
    } catch (error) {
      const msg = getErrorMessage(error, "Gagal mengirim OTP");
      // Identifier-first: nomor belum terdaftar/aktif → lanjut ke cabang daftar
      // di layar yang sama (minta nama), bukan buntu di pesan error.
      if (/belum terhubung|belum terdaftar|daftar dulu|belum aktif/i.test(msg)) {
        setPhone(cleanedPhone);
        setWaStep("register");
      } else {
        toast.error(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  // Cabang daftar (nomor baru / provisioned): buat/aktifkan akun dgn nama+nomor,
  // backend kirim OTP aktivasi. Reuse layar OTP yang sama untuk verifikasi.
  const handleStartRegister = async () => {
    if (!name.trim()) {
      toast.error("Isi nama dulu ya");
      return;
    }
    const cleanedPhone = phone.replace(/\D/g, "");
    setLoading(true);
    try {
      await api.post("/public/customer/register", {
        name: name.trim(),
        phone: cleanedPhone,
      });
      setOtpMode("register");
      setResendIn(60);
      setWaStep("otp");
      toast.success("Kode OTP aktivasi dikirim ke WhatsApp");
    } catch (error) {
      toast.error(getErrorMessage(error, "Gagal memulai pendaftaran"));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendIn > 0 || resending) return;
    const cleanedPhone = phone.replace(/\D/g, "");
    setResending(true);
    try {
      await api.post(
        otpMode === "register" ? "/public/customer/register/resend" : "/public/customer/login",
        { phone: cleanedPhone },
      );
      setOtp("");
      setResendIn(60);
      toast.success("Kode baru sudah dikirim ke WhatsApp");
    } catch (error) {
      toast.error(getErrorMessage(error, "Kode belum berhasil dikirim ulang"));
    } finally {
      setResending(false);
    }
  };

  const handleVerifyOtp = async (code?: string) => {
    if (loading) return;
    const cleanedOtp = (code ?? otp).replace(/\D/g, "");

    if (cleanedOtp.length !== 6) {
      toast.error("OTP harus 6 digit");
      return;
    }

    setLoading(true);
    try {
      const res = await api.post("/public/customer/verify", {
        phone: phone.replace(/\D/g, ""),
        code: cleanedOtp,
      });

      setCustomerAuthCookie(res.data.token);

      toast.success(`Selamat datang, ${res.data.customer?.name || "Customer"}`);
      // Navigasi penuh: target bisa URL absolut (portal/tenant) yang tak
      // ditangani router.push, dan server perlu membaca cookie baru. Tombol
      // tetap "memuat" sampai pindah halaman - OTP sekali pakai, jangan
      // sampai terkirim dua kali.
      window.location.assign(postAuthTarget);
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Kode OTP salah atau sudah kedaluwarsa"),
      );
      setOtp("");
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!email.trim() || !password.trim()) {
      toast.error("Email dan password wajib diisi");
      return;
    }

    setLoading(true);
    try {
      const res = await api.post("/public/customer/login-email", {
        email: email.trim(),
        password,
      });

      setCustomerAuthCookie(res.data.token);

      toast.success(
        `Selamat datang kembali, ${res.data.customer?.name || "Customer"}`,
      );
      router.push(postAuthTarget);
    } catch (error) {
      toast.error(getErrorMessage(error, "Gagal masuk"));
    } finally {
      setLoading(false);
    }
  };

  const handleRequestForgotPassword = async () => {
    const cleanedPhone = forgotPhone.replace(/\D/g, "");
    if (!cleanedPhone || cleanedPhone.length < 9) {
      toast.error("Nomor WhatsApp belum valid");
      return;
    }

    setForgotLoading(true);
    try {
      await api.post("/public/customer/password/reset/request", {
        phone: cleanedPhone,
      });
      setForgotPhone(cleanedPhone);
      setForgotStep("verify");
      toast.success("OTP reset password dikirim ke WhatsApp");
    } catch (error) {
      toast.error(getErrorMessage(error, "Gagal mengirim OTP reset password"));
    } finally {
      setForgotLoading(false);
    }
  };

  const handleVerifyForgotPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (forgotPassword !== forgotConfirmPassword) {
      toast.error("Konfirmasi password baru belum sama");
      return;
    }

    setForgotLoading(true);
    try {
      await api.post("/public/customer/password/reset/verify", {
        phone: forgotPhone.replace(/\D/g, ""),
        code: forgotCode.replace(/\D/g, ""),
        new_password: forgotPassword,
      });
      toast.success("Password berhasil direset. Silakan login.");
      setForgotOpen(false);
      setForgotStep("request");
      setForgotCode("");
      setForgotPassword("");
      setForgotConfirmPassword("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Gagal mereset password"));
    } finally {
      setForgotLoading(false);
    }
  };

  const handleRequestForgotPasswordEmail = async () => {
    if (!forgotEmail.trim()) {
      toast.error("Email wajib diisi");
      return;
    }
    setForgotLoading(true);
    try {
      await api.post("/public/customer/password/reset/request-email", {
        email: forgotEmail.trim(),
      });
      toast.success("Link reset password dikirim ke email kamu");
      setForgotOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Gagal mengirim link reset password"));
    } finally {
      setForgotLoading(false);
    }
  };

  const tabBase =
    "flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition";
  const tabActive =
    "bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-slate-100";
  const tabInactive =
    "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200";

  return (
    <main className="min-h-dvh bg-slate-50 px-4 py-6 text-slate-950 dark:bg-[#050505] dark:text-white sm:px-6">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-md items-center">
        <div className="w-full space-y-4">
          {view === "hub" ? (
            <Button
              asChild
              variant="ghost"
              className="w-fit gap-2 rounded-xl px-0 text-slate-500 hover:bg-transparent hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <Link href="/jelajah">
                <ChevronLeft className="h-4 w-4" />
                <span>Kembali</span>
              </Link>
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => {
                setView("hub");
                setWaStep("phone");
              }}
              className="w-fit gap-2 rounded-xl px-0 text-slate-500 hover:bg-transparent hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Pilih cara lain</span>
            </Button>
          )}

          <Card className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
            <CardContent className="space-y-6 p-6">
              <header className="space-y-2">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
                  {view === "email"
                    ? "Masuk dengan email"
                    : view === "wa" && waStep === "otp"
                      ? "Cek WhatsApp kamu"
                      : view === "wa" && waStep === "register"
                        ? "Buat akun"
                        : "Masuk atau daftar"}
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {view === "hub"
                    ? "Pilih cara yang paling gampang buat kamu."
                    : view === "wa"
                      ? waStep === "phone"
                        ? "Masukkan nomor WhatsApp. Sudah punya akun langsung masuk, belum punya langsung dibuatkan."
                        : waStep === "register"
                          ? "Nomor ini belum terdaftar. Isi nama untuk membuat akun."
                          : "Masukkan kode 6 digit yang kami kirim ke WhatsApp kamu."
                      : "Pakai email & password akunmu."}
                </p>
              </header>

              {view === "hub" ? (
                <div className="space-y-3">
                  <Button
                    type="button"
                    onClick={() => setView("wa")}
                    className="h-11 w-full justify-center gap-2.5 rounded-xl bg-[#25D366] text-[15px] font-semibold text-white hover:bg-[#20bd5a] dark:bg-[#25D366] dark:text-white dark:hover:bg-[#20bd5a]"
                  >
                    <WhatsAppIcon className="h-5 w-5" />
                    Lanjut dengan WhatsApp
                  </Button>

                  <CustomerGoogleAuth
                    mode="login"
                    nextPath={nextPath}
                    tenantSlug={tenantQuery}
                  />

                  <div className="flex items-center gap-3 py-1">
                    <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                    <span className="text-xs text-slate-400">atau</span>
                    <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setView("email")}
                    className="h-11 w-full justify-center gap-2.5 rounded-xl text-[15px] font-semibold"
                  >
                    <Mail className="h-5 w-5" />
                    Lanjut dengan email
                  </Button>
                </div>
              ) : view === "wa" ? (
                <div className="space-y-4">
                  {waStep === "phone" ? (
                    <form
                      className="space-y-5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRequestOtp();
                      }}
                    >
                      <label className="block space-y-2">
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          Nomor WhatsApp
                        </span>
                        <div className="mt-2 flex h-14 items-center overflow-hidden rounded-xl border border-slate-200 bg-white transition focus-within:border-blue-500 focus-within:ring-4 focus-within:ring-blue-500/10 dark:border-white/10 dark:bg-white/5">
                          <span className="flex h-full items-center gap-1.5 border-r border-slate-200 bg-slate-50 px-3.5 text-base font-semibold text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">
                            <span aria-hidden>🇮🇩</span>+62
                          </span>
                          <input
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel-national"
                            autoFocus
                            aria-label="Nomor WhatsApp"
                            value={formatLocal(phoneLocal)}
                            onChange={(e) => syncPhone(e.target.value)}
                            placeholder="812 3456 7890"
                            className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-lg font-medium tracking-wide text-slate-950 outline-none placeholder:font-normal placeholder:text-slate-300 dark:text-white dark:placeholder:text-slate-600"
                          />
                        </div>
                      </label>
                      <p className="-mt-3 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <WhatsAppIcon className="h-3.5 w-3.5 text-[#25D366]" />
                        Kode masuk dikirim ke nomor ini lewat WhatsApp.
                      </p>

                      <Button
                        type="submit"
                        disabled={loading || phone.replace(/\D/g, "").length < 9}
                        className="h-12 w-full rounded-xl text-[15px] font-semibold"
                      >
                        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Kirim kode
                        {loading ? null : <ArrowRight className="ml-2 h-4 w-4" />}
                      </Button>
                    </form>
                  ) : waStep === "register" ? (
                    <form
                      className="space-y-5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleStartRegister();
                      }}
                    >
                      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-white/10 dark:bg-white/5">
                        <div className="min-w-0 text-slate-500 dark:text-slate-400">
                          <span className="block text-xs text-slate-500 dark:text-slate-400">
                            Nomor WhatsApp
                          </span>
                          <span className="block truncate font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {phoneDisplay}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setWaStep("phone");
                            setName("");
                          }}
                          className="text-xs font-medium text-slate-600 underline-offset-4 hover:underline dark:text-slate-300"
                        >
                          Ganti
                        </button>
                      </div>

                      <label className="block space-y-2">
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          Nama kamu
                        </span>
                        <div className="relative mt-2">
                          <Input
                            autoFocus
                            autoComplete="name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="mis. Budi"
                            className="h-12 rounded-xl border-slate-200 bg-white text-base shadow-none placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-blue-500/10 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                          />
                        </div>
                      </label>

                      <Button
                        type="submit"
                        disabled={loading || !name.trim()}
                        className="h-12 w-full rounded-xl"
                      >
                        {loading ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <MessageSquareText className="mr-2 h-4 w-4" />
                        )}
                        Buat akun &amp; kirim kode
                      </Button>
                    </form>
                  ) : (
                    <div className="space-y-5">
                      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#25D366]/25 bg-[#25D366]/5 px-4 py-3 text-sm">
                        <WhatsAppIcon className="h-5 w-5 shrink-0 text-[#25D366]" />
                        <div className="min-w-0 flex-1 text-slate-500 dark:text-slate-400">
                          <span className="block text-xs text-slate-500 dark:text-slate-400">
                            Nomor WhatsApp
                          </span>
                          <span className="block truncate font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {phoneDisplay}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setWaStep("phone");
                            setOtp("");
                          }}
                          className="text-xs font-medium text-slate-600 underline-offset-4 hover:underline dark:text-slate-300"
                        >
                          Ganti
                        </button>
                      </div>

                      {/* 6 kotak; satu input transparan di atasnya → tempel/autofill tetap jalan.
                          Otomatis verifikasi saat digit ke-6 terisi. */}
                      <label className="relative block">
                        <span className="sr-only">Kode 6 digit</span>
                        <div className="grid grid-cols-6 gap-2" aria-hidden>
                          {Array.from({ length: 6 }).map((_, i) => {
                            const ch = otp[i];
                            const active = !loading && i === Math.min(otp.length, 5);
                            return (
                              <div
                                key={i}
                                className={`flex aspect-[4/5] items-center justify-center rounded-xl border text-2xl font-semibold tabular-nums transition ${
                                  active
                                    ? "border-blue-500 ring-4 ring-blue-500/10"
                                    : ch
                                      ? "border-slate-300 dark:border-white/20"
                                      : "border-slate-200 dark:border-white/10"
                                } bg-white text-slate-950 dark:bg-white/5 dark:text-white`}
                              >
                                {ch ?? (active ? <span className="h-6 w-px animate-pulse bg-blue-500" /> : null)}
                              </div>
                            );
                          })}
                        </div>
                        <input
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          autoFocus
                          maxLength={6}
                          value={otp}
                          disabled={loading}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                            setOtp(v);
                            if (v.length === 6) void handleVerifyOtp(v);
                          }}
                          className="absolute inset-0 h-full w-full cursor-text opacity-0"
                        />
                      </label>

                      <Button
                        type="button"
                        onClick={() => void handleVerifyOtp()}
                        disabled={loading || otp.length !== 6}
                        className="h-12 w-full rounded-xl"
                      >
                        {loading ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <ArrowRight className="mr-2 h-4 w-4" />
                        )}
                        {loading ? "Memeriksa kode..." : "Masuk"}
                      </Button>

                      <p className="text-center text-sm text-slate-500 dark:text-slate-400">
                        Belum dapat kode?{" "}
                        <button
                          type="button"
                          onClick={handleResendOtp}
                          disabled={resendIn > 0 || resending || loading}
                          className="font-semibold text-blue-600 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline dark:text-blue-400"
                        >
                          {resending
                            ? "Mengirim..."
                            : resendIn > 0
                              ? `Kirim ulang (${resendIn} dtk)`
                              : "Kirim ulang kode"}
                        </button>
                      </p>
                    </div>
                  )}

                </div>
              ) : (
                <form onSubmit={handleEmailLogin} className="space-y-5">
                  <label className="block space-y-2">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Email
                    </span>
                    <div className="relative mt-2">
                      <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nama@domain.com"
                        className="h-12 rounded-xl border-slate-200 bg-white pl-11 text-base shadow-none placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-blue-500/10 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                      />
                    </div>
                  </label>

                  <label className="block space-y-2">
                    <span className="flex items-center justify-between text-sm font-medium text-slate-700 dark:text-slate-300">
                      Password
                      <button
                        type="button"
                        onClick={() => setForgotOpen(true)}
                        className="text-xs font-medium text-blue-600 underline-offset-4 hover:underline dark:text-blue-400"
                      >
                        Lupa password?
                      </button>
                    </span>
                    <div className="relative mt-2">
                      <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="kata sandi"
                        className="h-12 rounded-xl border-slate-200 bg-white pl-11 text-base shadow-none placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-blue-500/10 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                      />
                    </div>
                  </label>

                  <Button
                    type="submit"
                    disabled={loading}
                    className="h-12 w-full rounded-xl"
                  >
                    {loading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowRight className="mr-2 h-4 w-4" />
                    )}
                    Masuk
                  </Button>

                </form>
              )}

              {view === "hub" ? (
                <>
                  <p className="border-t border-slate-200 pt-4 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                    Mau daftar pakai email?{" "}
                    <Link
                      href={registerHref}
                      className="font-semibold text-blue-600 underline-offset-4 hover:underline dark:text-blue-400"
                    >
                      Daftar di sini
                    </Link>
                  </p>
                  <p className="-mt-2 text-center text-xs text-slate-400">
                    Dengan masuk, kamu setuju dengan{" "}
                    <Link href="/terms" className="underline underline-offset-2 hover:text-slate-600">
                      Syarat
                    </Link>{" "}
                    &amp;{" "}
                    <Link href="/privacy" className="underline underline-offset-2 hover:text-slate-600">
                      Kebijakan Privasi
                    </Link>
                    .
                  </p>
                </>
              ) : null}
            </CardContent>
          </Card>

          {view === "hub" ? (
                  <div className="flex items-center justify-center">
                    <Link
                      href={adminHref}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 underline-offset-4 transition hover:text-slate-700 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      Punya bisnis? Masuk sebagai admin
                    </Link>
                  </div>
          ) : null}
        </div>
      </div>

      <Sheet
        open={forgotOpen}
        onOpenChange={(open) => {
          setForgotOpen(open);
          if (!open) {
            setForgotMode("wa");
            setForgotStep("request");
            setForgotCode("");
            setForgotPassword("");
            setForgotConfirmPassword("");
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[90dvh] overflow-y-auto rounded-t-2xl border-0 bg-white px-0 pb-0 pt-0 dark:bg-[#0b0f19]"
        >
          <SheetHeader className="border-b border-slate-200/80 pb-4 dark:border-white/10">
            <SheetTitle>Reset password customer</SheetTitle>
            <SheetDescription>
              Pilih jalur yang masih kamu punya akses.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4">
            {forgotStep === "request" ? (
              <>
                <div className="grid grid-cols-2 gap-2 rounded-full border border-transparent bg-[#eff6ff] p-1 dark:border-white/5 dark:bg-white/5">
                  <button
                    type="button"
                    onClick={() => setForgotMode("wa")}
                    className={`${tabBase} ${forgotMode === "wa" ? tabActive : tabInactive}`}
                  >
                    <Phone className="h-4 w-4" />
                    WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => setForgotMode("email")}
                    className={`${tabBase} ${forgotMode === "email" ? tabActive : tabInactive}`}
                  >
                    <Mail className="h-4 w-4" />
                    Email
                  </button>
                </div>

                {forgotMode === "wa" ? (
                  <>
                <div className="rounded-2xl border border-[#1d4ed81a] bg-[#eff6ff] px-4 py-3 text-sm text-[#334155] dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                  Kami kirim OTP reset ke WhatsApp yang terdaftar.
                </div>
                <label className="block space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-[#1d4ed8] dark:text-sky-300">
                    Nomor WhatsApp
                  </span>
                  <div className="relative mt-2">
                    <Phone className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1d4ed8] dark:text-sky-300" />
                    <Input
                      type="tel"
                      inputMode="tel"
                      value={forgotPhone}
                      onChange={(e) => setForgotPhone(e.target.value.replace(/\D/g, ""))}
                      placeholder="08xxxxxxxxxx"
                      className="h-12 rounded-xl border-[#1d4ed826] bg-white/90 pl-11 text-base shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-1 focus-visible:ring-[#3b82f6] dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                    />
                  </div>
                </label>

                <Button
                  type="button"
                  onClick={handleRequestForgotPassword}
                  disabled={forgotLoading}
                  className="h-12 w-full rounded-xl bg-gradient-to-r from-[#1d4ed8] to-[#3b82f6] text-white shadow-xl shadow-blue-500/20 hover:from-[#1741b8] hover:to-[#2563eb]"
                >
                  {forgotLoading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <MessageSquareText className="mr-2 h-4 w-4" />
                  )}
                  Kirim OTP reset
                </Button>
                  </>
                ) : (
                  <>
                    <div className="rounded-2xl border border-[#1d4ed81a] bg-[#eff6ff] px-4 py-3 text-sm text-[#334155] dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                      Kami kirim link reset ke email akun yang aktif.
                    </div>
                    <label className="block space-y-2">
                      <span className="text-xs font-medium uppercase tracking-[0.18em] text-[#1d4ed8] dark:text-sky-300">
                        Email terverifikasi
                      </span>
                      <div className="relative mt-2">
                        <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1d4ed8] dark:text-sky-300" />
                        <Input
                          type="email"
                          value={forgotEmail}
                          onChange={(e) => setForgotEmail(e.target.value)}
                          placeholder="nama@domain.com"
                          className="h-12 rounded-xl border-[#1d4ed826] bg-white/90 pl-11 text-base shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-1 focus-visible:ring-[#3b82f6] dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                        />
                      </div>
                    </label>

                    <Button
                      type="button"
                      onClick={handleRequestForgotPasswordEmail}
                      disabled={forgotLoading}
                      className="h-12 w-full rounded-xl bg-gradient-to-r from-[#1d4ed8] to-[#3b82f6] text-white shadow-xl shadow-blue-500/20 hover:from-[#1741b8] hover:to-[#2563eb]"
                    >
                      {forgotLoading ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Mail className="mr-2 h-4 w-4" />
                      )}
                      Kirim link reset
                    </Button>
                  </>
                )}
              </>
            ) : (
              <form onSubmit={handleVerifyForgotPassword} className="space-y-4">
                <div className="rounded-2xl border border-[#1d4ed81a] bg-[#eff6ff] px-4 py-3 text-sm text-[#334155] dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                  OTP dikirim ke <span className="font-semibold">{forgotPhone}</span>.
                </div>

                <label className="block space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-[#1d4ed8] dark:text-sky-300">
                    OTP 6 digit
                  </span>
                  <div className="relative mt-2">
                    <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1d4ed8] dark:text-sky-300" />
                    <Input
                      inputMode="numeric"
                      maxLength={6}
                      value={forgotCode}
                      onChange={(e) => setForgotCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="6 digit"
                      className="h-12 rounded-xl border-[#1d4ed826] bg-white/90 pl-11 text-base tracking-[0.32em] shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-1 focus-visible:ring-[#3b82f6] dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                    />
                  </div>
                </label>

                <label className="block space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-[#1d4ed8] dark:text-sky-300">
                    Password baru
                  </span>
                  <div className="relative mt-2">
                    <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1d4ed8] dark:text-sky-300" />
                    <Input
                      type="password"
                      value={forgotPassword}
                      onChange={(e) => setForgotPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="h-12 rounded-xl border-[#1d4ed826] bg-white/90 pl-11 text-base shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-1 focus-visible:ring-[#3b82f6] dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                    />
                  </div>
                </label>

                <label className="block space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-[#1d4ed8] dark:text-sky-300">
                    Ulangi password baru
                  </span>
                  <div className="relative mt-2">
                    <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1d4ed8] dark:text-sky-300" />
                    <Input
                      type="password"
                      value={forgotConfirmPassword}
                      onChange={(e) => setForgotConfirmPassword(e.target.value)}
                      placeholder="Ketik ulang password baru"
                      className="h-12 rounded-xl border-[#1d4ed826] bg-white/90 pl-11 text-base shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-1 focus-visible:ring-[#3b82f6] dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500"
                    />
                  </div>
                </label>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 flex-1 rounded-xl"
                    onClick={() => setForgotStep("request")}
                  >
                    Ganti nomor
                  </Button>
                  <Button
                    type="submit"
                    disabled={forgotLoading}
                    className="h-12 flex-1 rounded-xl bg-gradient-to-r from-[#0f1f4a] to-[#1d4ed8] text-white shadow-xl shadow-blue-500/20 hover:from-[#0b1838] hover:to-[#1741b8]"
                  >
                    {forgotLoading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowRight className="mr-2 h-4 w-4" />
                    )}
                    Reset
                  </Button>
                </div>
              </form>
            )}
          </div>

          <SheetFooter className="border-t border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0b0f19]" />
        </SheetContent>
      </Sheet>
    </main>
  );
}
