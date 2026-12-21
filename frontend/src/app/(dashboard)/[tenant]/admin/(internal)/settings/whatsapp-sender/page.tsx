"use client";

// Nomor WhatsApp pengirim - WhatsApp Business resmi (Meta) milik tenant via
// Embedded Signup. Notifikasi booking ke pelanggan (konfirmasi, pengingat,
// pembayaran) dikirim dari nomor bisnis tenant setelah template disetujui
// Meta; selain itu tetap lewat nomor Bookinaja. Mirror mobile
// `wa_sender_screen.dart` (mobile membuka halaman ini).

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, Loader2, MessageCircle, Send, Unplug } from "lucide-react";
import { toast } from "sonner";
import type { AxiosError } from "axios";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { WabaTemplatePreview } from "@/components/admin/waba-template-preview";
import { WabaEmbeddedSignup } from "@/components/admin/waba-embedded-signup";

type Status = {
  configured: boolean;
  device_number?: string;
  status?: string;
  enabled?: boolean;
  active?: boolean;
  last_error?: string;
  template_status?: string;
  coexist?: boolean;
  waba?: { available: boolean; app_id: string; config_id: string };
  customer_auto_notif?: boolean;
};

const errMsg = (e: unknown, f: string) => (e as AxiosError<{ error?: string }>).response?.data?.error || f;

export default function WhatsAppSenderPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [testPhone, setTestPhone] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await api.get<Status>("/admin/wa-sender");
      setSt(res.data);
    } catch {
      toast.error("Gagal memuat status nomor WhatsApp");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const test = async () => {
    setBusy("test");
    try {
      await api.post("/admin/wa-sender/test", { phone: testPhone.trim() });
      toast.success("Pesan tes terkirim", { description: "Cek WhatsApp di nomor tujuan. Bila tidak masuk dalam beberapa menit, periksa metode pembayaran di akun Meta kamu." });
    } catch (e) {
      toast.error(errMsg(e, "Pesan tes gagal"));
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (on: boolean) => {
    setBusy("toggle");
    try {
      const res = await api.put<Status>("/admin/wa-sender/enabled", { enabled: on });
      setSt(res.data);
    } catch (e) {
      toast.error(errMsg(e, "Gagal menyimpan"));
    } finally {
      setBusy(null);
    }
  };

  const toggleAuto = async (on: boolean) => {
    setBusy("auto");
    try {
      const res = await api.put<Status>("/admin/wa-sender/customer-notif", { enabled: on });
      setSt(res.data);
      toast.success(on ? "Notifikasi WhatsApp ke pelanggan dinyalakan" : "Notifikasi WhatsApp ke pelanggan dimatikan");
    } catch (e) {
      toast.error(errMsg(e, "Gagal menyimpan"));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = () =>
    toast("Putuskan WhatsApp Business?", {
      description: "Notifikasi pelanggan kembali dikirim dari nomor Bookinaja. Kamu bisa menghubungkan lagi kapan saja.",
      action: {
        label: "Putuskan",
        onClick: async () => {
          setBusy("disconnect");
          try {
            const res = await api.post<Status>("/admin/wa-sender/disconnect");
            setSt(res.data);
            toast.success("WhatsApp Business diputuskan");
          } catch (e) {
            toast.error(errMsg(e, "Gagal memutuskan"));
          } finally {
            setBusy(null);
          }
        },
      },
      cancel: { label: "Batal", onClick: () => {} },
    });

  if (!st) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  const connected = st.configured && st.status === "connected";
  const tmpl = (st.template_status || "").toUpperCase();
  const ready = !!st.waba?.available;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-950 dark:text-white">Kirim notifikasi WhatsApp otomatis ke pelanggan</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Konfirmasi booking, pengingat sesi, sesi dimulai, dan info pembayaran.{" "}
              {st.customer_auto_notif === false
                ? "Sedang dimatikan, pelanggan tidak menerima pesan otomatis. Kirim nota manual & broadcast tetap bisa."
                : "Matikan bila kamu tidak ingin pelanggan menerima pesan otomatis."}
            </p>
          </div>
          <Switch
            checked={st.customer_auto_notif !== false}
            disabled={busy !== null}
            onCheckedChange={(v) => void toggleAuto(v)}
          />
        </div>
      </Card>

      <Card
        className={cn(
          "rounded-[1.75rem] p-6",
          st.active
            ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/20 dark:bg-emerald-500/[0.06]"
            : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
        )}
      >
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "rounded-xl p-2.5",
              st.active
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "bg-slate-100 text-slate-500 dark:bg-white/5",
            )}
          >
            {connected ? <BadgeCheck className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">
              {connected ? `WhatsApp Business: +${st.device_number}` : "Kirim notifikasi dari nomor bisnismu"}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {connected
                ? st.active
                  ? "Konfirmasi booking, pengingat, dan info pembayaran ke pelanggan dikirim dari nomor ini."
                  : st.enabled === false
                    ? "Nomor tersambung tapi sedang tidak dipakai. Notifikasi dikirim dari nomor Bookinaja."
                    : "Nomor sudah tersambung. Notifikasi mulai dikirim dari nomor ini setelah template disetujui Meta."
                : "Saat ini notifikasi ke pelanggan dikirim dari nomor Bookinaja. Hubungkan WhatsApp Business resmi supaya pelanggan menerima pesan langsung dari nomor bisnismu."}
            </p>

            {connected && tmpl !== "APPROVED" && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {tmpl === "REJECTED"
                    ? "Template pesan ditolak Meta. Tim Bookinaja akan membantu, sementara notifikasi lewat nomor Bookinaja."
                    : "Template pesan sedang ditinjau Meta (biasanya beberapa menit, maks. 24 jam). Sementara itu notifikasi tetap dikirim lewat nomor Bookinaja."}
                </span>
              </div>
            )}

            {connected && (
              <>
                <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/70 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                  <span className="text-sm text-slate-700 dark:text-slate-200">Pakai nomor ini untuk notifikasi</span>
                  <Switch checked={!!st.enabled} disabled={busy !== null} onCheckedChange={(v) => void toggle(v)} />
                </div>
                <form
                  className="mt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void test();
                  }}
                >
                  <label htmlFor="wa-test-phone" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Kirim pesan tes ke nomor lain
                  </label>
                  <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                    <Input
                      id="wa-test-phone"
                      type="tel"
                      inputMode="tel"
                      placeholder="08123456789"
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                      disabled={busy !== null || tmpl !== "APPROVED"}
                      className="sm:max-w-56"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      className="gap-2"
                      disabled={busy !== null || tmpl !== "APPROVED" || !testPhone.trim()}
                    >
                      {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      Kirim pesan tes
                    </Button>
                  </div>
                </form>
                <div className="mt-3">
                  <Button size="sm" variant="ghost" className="gap-2 text-rose-600" disabled={busy !== null} onClick={disconnect}>
                    <Unplug className="h-4 w-4" />
                    Putuskan
                  </Button>
                </div>
              </>
            )}

            {!connected && ready && (
              <div className="mt-4">
                <WabaEmbeddedSignup appId={st.waba!.app_id} configId={st.waba!.config_id} onDone={load} />
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Login Facebook, pilih akun bisnis, lalu verifikasi nomor, sekitar 10 menit.
                </p>
              </div>
            )}

            {!connected && !ready && (
              <p className="mt-3 text-xs text-slate-500">
                Fitur ini belum aktif di server. Hubungi tim Bookinaja untuk mengaktifkannya.
              </p>
            )}
          </div>
        </div>
      </Card>

      <WabaTemplatePreview />

      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-white/10 dark:bg-[#0f0f17] dark:text-slate-300">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Yang perlu diketahui</p>
        <ul className="space-y-1.5">
          {[
            "Jalur resmi WhatsApp Business dari Meta. Meta tetap bisa meninjau atau memblokir nomor, jadi sebaiknya jangan pakai nomor utama usahamu.",
            "Nomor yang sudah dipakai di aplikasi WhatsApp Business tetap bisa dipakai chat di HP seperti biasa.",
            "Yang dikirim dari nomor ini: konfirmasi booking, pengingat sesi, sesi dimulai, dan info pembayaran.",
            "Biaya pesan dari Meta ditagih langsung ke akun bisnismu, tanpa biaya bulanan tambahan dari Bookinaja.",
            "Kalau ada kendala pengiriman, notifikasi otomatis lewat nomor Bookinaja, pelanggan tetap menerima.",
          ].map((t) => (
            <li key={t} className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
