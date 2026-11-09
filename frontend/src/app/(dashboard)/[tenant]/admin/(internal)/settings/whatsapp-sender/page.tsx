"use client";

// Nomor WhatsApp pengirim — notifikasi booking ke pelanggan (konfirmasi,
// pengingat, pembayaran) dikirim dari nomor bisnis tenant. Device dibuat oleh
// Bookinaja; owner cukup scan QR dari WhatsApp di HP. Bila terputus, notifikasi
// otomatis kembali lewat nomor Bookinaja. Mirror mobile `wa_sender_screen.dart`.

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, Send, Smartphone, Unplug } from "lucide-react";
import { toast } from "sonner";
import type { AxiosError } from "axios";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { WabaEmbeddedSignup } from "@/components/admin/waba-embedded-signup";

type Status = {
  configured: boolean;
  available: boolean;
  device_number?: string;
  status?: "pending" | "connected" | "disconnected";
  enabled?: boolean;
  active?: boolean;
  last_error?: string;
  package?: string;
  quota?: string;
  expired?: string;
  provider?: "fonnte" | "waba";
  template_status?: string;
  coexist?: boolean;
  waba?: { available: boolean; app_id: string; config_id: string };
};

const errMsg = (e: unknown, f: string) => (e as AxiosError<{ error?: string }>).response?.data?.error || f;

export default function WhatsAppSenderPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [number, setNumber] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get<Status>("/admin/wa-sender");
      setSt(res.data);
      if (res.data.device_number) setNumber((n) => n || res.data.device_number || "");
    } catch {
      toast.error("Gagal memuat status nomor WhatsApp");
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (poll.current) clearInterval(poll.current);
    };
  }, [load]);

  const stopPoll = () => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
  };

  // QR WhatsApp berganti tiap ±20 dtk — ambil ulang sampai tersambung.
  const startPoll = () => {
    stopPoll();
    poll.current = setInterval(async () => {
      try {
        const res = await api.get<{ qr: string; connected: boolean }>("/admin/wa-sender/qr");
        if (res.data.connected) {
          stopPoll();
          setQr(null);
          toast.success("Nomor WhatsApp tersambung");
          await load();
        } else if (res.data.qr) {
          setQr(res.data.qr);
        }
      } catch {
        /* biarkan; coba lagi di putaran berikut */
      }
    }, 5000);
  };

  const connect = async () => {
    setBusy("connect");
    try {
      const res = await api.post<{ qr: string; connected: boolean }>("/admin/wa-sender/connect", { number });
      if (res.data.connected) {
        toast.success("Nomor WhatsApp tersambung");
        await load();
      } else {
        setQr(res.data.qr);
        startPoll();
      }
    } catch (e) {
      toast.error(errMsg(e, "Gagal menyiapkan nomor"));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      await api.post("/admin/wa-sender/test", {});
      toast.success("Pesan tes terkirim", { description: "Cek chat WhatsApp di nomor ini." });
    } catch (e) {
      toast.error(errMsg(e, "Pesan tes gagal"));
      await load();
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

  const disconnect = () =>
    toast("Putuskan nomor WhatsApp?", {
      description: "Notifikasi pelanggan kembali dikirim dari nomor Bookinaja. Kamu bisa scan ulang kapan saja.",
      action: {
        label: "Putuskan",
        onClick: async () => {
          setBusy("disconnect");
          try {
            const res = await api.post<Status>("/admin/wa-sender/disconnect");
            setSt(res.data);
            toast.success("Nomor diputuskan");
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
  const isWaba = st.provider === "waba";
  const wabaReady = !!st.waba?.available;
  const canSetup = st.available || (st.configured && !isWaba);
  const tmpl = (st.template_status || "").toUpperCase();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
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
            <MessageCircle className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">
              {connected
                ? `${isWaba ? "WhatsApp Business resmi" : "Terhubung"}: +${st.device_number}`
                : "Kirim notifikasi dari nomor bisnismu"}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {connected
                ? st.active
                  ? "Konfirmasi booking, pengingat, dan info pembayaran ke pelanggan dikirim dari nomor ini."
                  : "Nomor tersambung tapi sedang tidak dipakai. Notifikasi dikirim dari nomor Bookinaja."
                : "Saat ini notifikasi ke pelanggan dikirim dari nomor Bookinaja. Sambungkan nomor WhatsApp bisnismu supaya pelanggan menerima pesan langsung dari kamu."}
            </p>

            {st.configured && st.status === "disconnected" && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Nomor +{st.device_number} terputus. Notifikasi sementara dikirim dari nomor Bookinaja — scan ulang QR
                  untuk menyambungkan lagi.
                </span>
              </div>
            )}

            {connected && isWaba && tmpl !== "APPROVED" && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {tmpl === "REJECTED"
                    ? "Template pesan ditolak Meta. Tim Bookinaja akan membantu — sementara notifikasi lewat nomor Bookinaja."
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
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="gap-2" disabled={busy !== null} onClick={() => void test()}>
                    {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Kirim pesan tes
                  </Button>
                  <Button size="sm" variant="ghost" className="gap-2 text-rose-600" disabled={busy !== null} onClick={disconnect}>
                    <Unplug className="h-4 w-4" />
                    Putuskan
                  </Button>
                </div>
              </>
            )}

            {!connected && canSetup && !qr && (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                {wabaReady && (
                  <p className="w-full text-xs font-semibold uppercase tracking-wide text-slate-400 sm:hidden">Cara cepat · scan QR</p>
                )}
                <Input
                  inputMode="tel"
                  placeholder="Nomor WhatsApp, mis. 0812xxxx"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  className="sm:max-w-xs"
                />
                <Button
                  className="gap-2"
                  disabled={busy !== null || number.replace(/\D/g, "").length < 9}
                  onClick={() => void connect()}
                >
                  {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />}
                  {st.configured ? "Sambungkan ulang" : "Sambungkan"}
                </Button>
              </div>
            )}

            {!connected && wabaReady && !qr && (
              <div className="mt-5 rounded-2xl border border-slate-200 p-4 dark:border-white/10">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Atau: WhatsApp Business resmi (Meta)</p>
                <p className="mb-3 mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Jalur resmi, aman dari blokir. Login Facebook, pilih akun bisnis, lalu verifikasi nomor — sekitar 10 menit.
                  Biaya pesan dari Meta ditagih langsung ke akun bisnismu.
                </p>
                <WabaEmbeddedSignup appId={st.waba!.app_id} configId={st.waba!.config_id} onDone={load} />
              </div>
            )}

            {!canSetup && !wabaReady && (
              <p className="mt-3 text-xs text-slate-500">
                Fitur ini belum aktif di server. Hubungi tim Bookinaja untuk mengaktifkannya.
              </p>
            )}
          </div>
        </div>

        {qr && !connected && (
          <div className="mt-5 grid gap-5 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-[220px_1fr] dark:border-white/10 dark:bg-[#0b0b12]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/png;base64,${qr}`} alt="QR WhatsApp" className="mx-auto h-[220px] w-[220px] rounded-lg bg-white p-2" />
            <div className="text-sm text-slate-600 dark:text-slate-300">
              <p className="font-semibold text-slate-900 dark:text-white">Scan dari WhatsApp di HP</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Buka WhatsApp di HP dengan nomor +{number.replace(/\D/g, "").replace(/^0/, "62")}</li>
                <li>Ketuk ⋮ / Pengaturan → <b>Perangkat tertaut</b></li>
                <li>Ketuk <b>Tautkan perangkat</b>, lalu arahkan kamera ke QR ini</li>
              </ol>
              <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Menunggu scan… QR diperbarui otomatis.
              </p>
              <Button
                size="sm"
                variant="ghost"
                className="mt-2 px-0 text-slate-500"
                onClick={() => {
                  stopPoll();
                  setQr(null);
                }}
              >
                Batal
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-white/10 dark:bg-[#0f0f17] dark:text-slate-300">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Yang perlu diketahui</p>
        <ul className="space-y-1.5">
          {[
            "Nomor tetap bisa dipakai chat di HP seperti biasa — Bookinaja tersambung sebagai perangkat tertaut.",
            "Yang dikirim dari nomor ini: konfirmasi booking, pengingat sesi, sesi dimulai, dan info pembayaran.",
            "Kalau nomor terputus (HP lama offline, logout perangkat tertaut), notifikasi otomatis lewat nomor Bookinaja — pelanggan tetap menerima.",
            "Hindari mengirim pesan massal dari nomor ini agar tidak dibatasi WhatsApp.",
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
