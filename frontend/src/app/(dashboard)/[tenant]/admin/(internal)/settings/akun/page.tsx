"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  CheckCircle2,
  Info,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { clearTenantSession } from "@/lib/tenant-session";
import {
  getCentralAdminForgotPasswordUrl,
  getCentralAdminGoogleConnectUrl,
} from "@/lib/tenant";

type OwnerAccountResponse = {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    email_verified_at?: string | null;
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
  auth: {
    google_linked: boolean;
    has_password: boolean;
    password_setup_required: boolean;
    email_verified: boolean;
    email_verified_at?: string | null;
  };
};

const emptyAccount: OwnerAccountResponse = {
  user: { id: "", name: "", email: "", role: "owner", email_verified_at: null },
  tenant: { id: "", name: "", slug: "" },
  auth: {
    google_linked: false,
    has_password: false,
    password_setup_required: false,
    email_verified: false,
    email_verified_at: null,
  },
};

// Label seksi kecil kapital (mirror _label mobile).
function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
      {children}
    </p>
  );
}

const cardCls =
  "rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]";

export default function OwnerAccountSettingsPage() {
  const [data, setData] = useState<OwnerAccountResponse>(emptyAccount);
  const [loading, setLoading] = useState(true);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");

  const fetchAccount = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<OwnerAccountResponse>("/admin/account");
      const payload = res.data || emptyAccount;
      setData(payload);
      setName(payload.user.name || "");
      setEmail(payload.user.email || "");
    } catch {
      toast.error("Gagal memuat akun owner");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAccount();
  }, [fetchAccount]);

  const tenantSlug = data.tenant.slug || "";
  const draftEmail = email.trim().toLowerCase();
  const storedEmail = String(data.user.email || "").trim().toLowerCase();
  const emailChanged = draftEmail !== "" && draftEmail !== storedEmail;
  const hasEmail = draftEmail !== "";
  const effectiveEmailVerified = !emailChanged && hasEmail && data.auth.email_verified;
  const needsPasswordSetup =
    data.auth.password_setup_required || !data.auth.has_password;
  const googleConnectUrl = useMemo(
    () => getCentralAdminGoogleConnectUrl({ tenantSlug, next: "/admin/settings/akun" }),
    [tenantSlug],
  );
  const forgotPasswordUrl = useMemo(
    () => getCentralAdminForgotPasswordUrl({ tenantSlug }),
    [tenantSlug],
  );

  async function handleSaveIdentity() {
    if (!name.trim() || !email.trim()) {
      toast.error("Nama dan email owner wajib diisi");
      return;
    }
    setSavingIdentity(true);
    try {
      const res = await api.put("/admin/account/identity", {
        name: name.trim(),
        email: email.trim(),
      });
      const nextData = (res.data?.data || data) as OwnerAccountResponse;
      setData(nextData);
      setName(nextData.user.name || "");
      setEmail(nextData.user.email || "");
      toast.success(
        emailChanged
          ? "Email baru disimpan. Lanjut kirim verifikasi."
          : "Identitas owner diperbarui.",
      );
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data
        ?.error;
      toast.error(message || "Gagal memperbarui identitas owner");
    } finally {
      setSavingIdentity(false);
    }
  }

  async function handleSendVerification() {
    setSendingVerify(true);
    try {
      await api.post("/admin/account/email/verify/request", { email: email.trim() });
      toast.success("Link verifikasi sudah dikirim.");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data
        ?.error;
      toast.error(message || "Gagal mengirim verifikasi email");
    } finally {
      setSendingVerify(false);
    }
  }

  async function handleSavePassword() {
    if (!newPassword.trim() || newPassword.trim().length < 6) {
      toast.error("Password minimal 6 karakter");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Konfirmasi password belum cocok");
      return;
    }
    setSavingPassword(true);
    try {
      if (needsPasswordSetup) {
        await api.post("/admin/account/password/setup", { new_password: newPassword });
      } else {
        if (!currentPassword.trim()) {
          toast.error("Isi password saat ini dulu");
          setSavingPassword(false);
          return;
        }
        await api.post("/admin/account/password/change", {
          current_password: currentPassword,
          new_password: newPassword,
        });
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success(
        needsPasswordSetup ? "Password cadangan berhasil dibuat." : "Password berhasil diganti.",
      );
      await fetchAccount();
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data
        ?.error;
      toast.error(message || "Gagal menyimpan password owner");
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleDeleteAccount() {
    if (!tenantSlug || deleteConfirmText.trim() !== tenantSlug) {
      toast.error("Ketik slug tenant dengan benar");
      return;
    }
    setDeleting(true);
    try {
      await api.delete("/admin/account", {
        data: { confirm_text: deleteConfirmText.trim(), current_password: deletePassword },
      });
      clearTenantSession();
      toast.success("Akses owner dihapus.");
      window.location.assign("/");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data
        ?.error;
      toast.error(message || "Akun owner belum bisa dihapus");
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    );
  }

  const initial = (name.trim()[0] || data.user.email.trim()[0] || "?").toUpperCase();

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-16">
      {/* Header profil */}
      <div className={`flex items-center gap-4 p-4 ${cardCls}`}>
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--bookinaja-600)] to-[var(--bookinaja-400)] text-2xl font-extrabold text-white">
          {initial}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-bold text-slate-950 dark:text-white">
            {name.trim() || "Owner"}
          </div>
          <div className="truncate text-sm text-slate-500 dark:text-slate-400">
            {data.user.email || "—"}
          </div>
          <div className="mt-1.5">
            {effectiveEmailVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> Email terverifikasi
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                <Info className="h-3 w-3" /> Email belum terverifikasi
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Nudge: login Google tanpa password */}
      {needsPasswordSetup && data.auth.google_linked && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs leading-relaxed text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/[0.08] dark:text-blue-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          Kamu masuk pakai Google &amp; belum punya password. Buat password agar tetap bisa masuk
          lewat email walau tanpa akses Google.
        </div>
      )}

      {/* IDENTITAS OWNER */}
      <section className="space-y-2.5">
        <SectionLabel>Identitas owner</SectionLabel>
        <div className={`space-y-4 p-5 ${cardCls}`}>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Email owner dipakai untuk login manual, notifikasi penting, dan pemulihan akun.
          </p>
          <div className="space-y-2">
            <Label>Nama owner</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-11 rounded-xl" />
          </div>
          <div className="space-y-2">
            <Label>Email owner</Label>
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              className="h-11 rounded-xl"
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
            {emailChanged
              ? "Simpan email baru dulu, lalu kirim verifikasi."
              : effectiveEmailVerified
                ? "Email owner sudah siap dipakai untuk login dan recovery."
                : hasEmail
                  ? "Verifikasi email ini agar jalur recovery aman."
                  : "Tambahkan email owner yang aktif."}
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void handleSaveIdentity()} disabled={savingIdentity}>
              {savingIdentity ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Simpan identitas
            </Button>
            <Button
              variant="outline"
              onClick={() => void handleSendVerification()}
              disabled={sendingVerify || !hasEmail || emailChanged}
            >
              {sendingVerify ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Mail className="mr-2 h-4 w-4" />
              )}
              {emailChanged
                ? "Simpan email dulu"
                : effectiveEmailVerified
                  ? "Kirim ulang verifikasi"
                  : "Kirim verifikasi"}
            </Button>
          </div>
        </div>
      </section>

      {/* KEAMANAN */}
      <section className="space-y-2.5">
        <SectionLabel>Keamanan</SectionLabel>
        <div className={`space-y-4 p-5 ${cardCls}`}>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
            {needsPasswordSetup
              ? "Buat password cadangan untuk login manual saat Google tidak bisa dipakai."
              : effectiveEmailVerified
                ? "Link reset password akan dikirim ke email owner yang sudah terverifikasi."
                : "Pastikan email owner aktif dan terverifikasi untuk pemulihan akun."}
          </div>
          {!needsPasswordSetup && (
            <div className="space-y-2">
              <Label>Password saat ini</Label>
              <Input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="h-11 rounded-xl"
              />
            </div>
          )}
          <div className="space-y-2">
            <Label>{needsPasswordSetup ? "Password baru" : "Password pengganti"}</Label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-11 rounded-xl"
            />
          </div>
          <div className="space-y-2">
            <Label>Konfirmasi password</Label>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="h-11 rounded-xl"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void handleSavePassword()} disabled={savingPassword}>
              {savingPassword ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="mr-2 h-4 w-4" />
              )}
              {needsPasswordSetup ? "Buat password" : "Ganti password"}
            </Button>
            <Button asChild variant="outline">
              <a href={forgotPasswordUrl}>Lupa password</a>
            </Button>
          </div>
        </div>
      </section>

      {/* AKUN TERHUBUNG */}
      <section className="space-y-2.5">
        <SectionLabel>Akun terhubung</SectionLabel>
        <div className={`flex items-center gap-3 p-4 ${cardCls}`}>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-lg font-bold text-[#4285F4] dark:bg-white/10">
            G
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Google</div>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              {data.auth.google_linked
                ? `Terhubung — ${data.user.email}`
                : "Belum terhubung ke jalur login owner"}
            </div>
          </div>
          {data.auth.google_linked ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> Terhubung
            </span>
          ) : (
            <Button asChild size="sm" variant="outline" className="shrink-0">
              <a href={googleConnectUrl}>
                <Link2 className="mr-1.5 h-4 w-4" />
                Hubungkan
              </a>
            </Button>
          )}
        </div>
        {data.auth.google_linked && (
          <Button asChild variant="ghost" size="sm" className="text-slate-500">
            <a href={googleConnectUrl}>
              <ArrowRightLeft className="mr-1.5 h-4 w-4" />
              Ganti akun Google
            </a>
          </Button>
        )}
      </section>

      {/* ZONA BERBAHAYA */}
      <section className="space-y-2.5">
        <SectionLabel>Zona berbahaya</SectionLabel>
        <div className="space-y-4 rounded-2xl border border-rose-200 bg-rose-50/50 p-5 dark:border-rose-500/25 dark:bg-rose-500/[0.05]">
          <div className="flex items-start gap-2 text-sm leading-relaxed text-rose-700 dark:text-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            Menghapus akun owner menutup sesi ini. Kamu harus menyiapkan owner baru lewat jalur
            yang aman.
          </div>
          <div className="space-y-2">
            <Label>Ketik slug tenant untuk konfirmasi</Label>
            <Input
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder={tenantSlug || "slug-tenant"}
              className="h-11 rounded-xl"
            />
          </div>
          {!needsPasswordSetup && (
            <div className="space-y-2">
              <Label>Password owner saat ini</Label>
              <Input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                className="h-11 rounded-xl"
              />
            </div>
          )}
          <Button
            variant="destructive"
            onClick={() => void handleDeleteAccount()}
            disabled={deleting}
          >
            {deleting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Hapus akun owner
          </Button>
        </div>
      </section>
    </div>
  );
}
