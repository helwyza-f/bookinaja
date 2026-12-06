"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { getAccountMe } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { BookinajaAuthLogo } from "@/components/auth/bookinaja-auth-logo";
import { WhatsappField, type PhoneStatus } from "@/components/auth/whatsapp-field";

// Gerbang area akun (/app/*): akun bisnis WAJIB punya No. WhatsApp. Jalur daftar
// Google tak pernah menanyakannya (dan akun lama sebelum migrasi 149 kosong),
// jadi diminta di sini sebelum bisa membuat/membuka workspace.
export function AccountPhoneGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "need" | "ok">("checking");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<PhoneStatus>("idle");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAccountMe()
      .then((me) => {
        if (cancelled) return;
        const hasPhone = Boolean((me.account.phone || "").trim());
        // Pendaftaran belum selesai (tanpa WA & tanpa bisnis) → wizard /signup
        // menangani keduanya dalam satu alur. Gerbang ini untuk akun lama.
        if (!hasPhone && me.workspaces.length === 0) {
          window.location.replace("/signup");
          return;
        }
        setState(hasPhone ? "ok" : "need");
      })
      // Gagal baca akun (belum login dll) → biarkan halaman menangani sendiri.
      .catch(() => !cancelled && setState("ok"));
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === "ok") return <>{children}</>;
  if (state === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  const save = async () => {
    if (status !== "valid" || saving) return;
    setSaving(true);
    try {
      await api.post("/app/account/phone", { phone });
      toast.success("Nomor WhatsApp disimpan");
      setState("ok");
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menyimpan nomor");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-6">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6">
        <BookinajaAuthLogo />
        <h1 className="mt-5 text-xl font-semibold text-slate-950">Lengkapi No. WhatsApp</h1>
        <p className="mt-1 text-sm text-slate-500">
          Dipakai untuk menghubungimu soal akun, langganan, dan bantuan. Cukup sekali.
        </p>
        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <WhatsappField value={phone} onChange={setPhone} status={status} onStatusChange={setStatus} />
          <Button type="submit" className="h-11 w-full rounded-xl" disabled={status !== "valid" || saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Simpan & lanjut"}
          </Button>
        </form>
      </section>
    </main>
  );
}
