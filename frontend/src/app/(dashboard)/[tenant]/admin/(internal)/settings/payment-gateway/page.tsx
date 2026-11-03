"use client";

// Payment gateway (BYO) — mirror payment_gateway_settings.dart mobile:
// Midtrans & Xendit disimpan BERDAMPINGAN (tab provider), satu yang aktif.
// Kartu status + rincian, lingkungan, kredensial, simpan / jadikan aktif /
// tes koneksi / hapus. Tambahan web: URL webhook untuk disalin ke dashboard gateway.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AxiosError } from "axios";
import {
  BadgeCheck,
  CheckCircle2,
  Circle,
  Copy,
  KeyRound,
  Loader2,
  PauseCircle,
  Power,
  RadioTower,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { analyzeTenantFeatureAccess } from "@/lib/plan-access";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

type Provider = "midtrans" | "xendit";
type Gateway = {
  provider: string;
  environment: string;
  client_key: string;
  server_key_masked: string;
  server_key_set: boolean;
  callback_secret_set: boolean;
  status: string;
  last_error?: string;
  is_active?: boolean;
};

const label = (p: string) => (p === "xendit" ? "Xendit" : "Midtrans");
const errMsg = (e: unknown, fb: string) => (e as AxiosError<{ error?: string }>)?.response?.data?.error || fb;

export default function PaymentGatewaySettingsPage() {
  const { user } = useAdminSession();
  const locked = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { anyFeatures: ["payment_method_management"] }).state !== "available",
    [user],
  );

  const [byProvider, setByProvider] = useState<Record<string, Gateway>>({});
  const [provider, setProvider] = useState<Provider>("midtrans");
  const [environment, setEnvironment] = useState("sandbox");
  const [serverKey, setServerKey] = useState("");
  const [clientKey, setClientKey] = useState("");
  const [callbackSecret, setCallbackSecret] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const gw: Gateway | undefined = byProvider[provider];
  const hasCreds = Boolean(gw?.server_key_set && gw?.provider);
  const disabled = (gw?.status || "").toLowerCase() === "disabled";
  const verified = ["verified", "active"].includes((gw?.status || "").toLowerCase());
  const configured = hasCreds && !disabled;
  const stateLabel = !hasCreds ? "Belum di-setup" : disabled ? "Nonaktif" : verified ? "Aktif · terverifikasi" : "Aktif · belum dites";

  const bind = useCallback((p: Provider, map: Record<string, Gateway>) => {
    setProvider(p);
    const g = map[p];
    setEnvironment(g?.environment || "sandbox");
    setClientKey(g?.client_key || "");
    setServerKey("");
    setCallbackSecret("");
  }, []);

  const load = useCallback(
    async (keep?: Provider) => {
      try {
        const res = await api.get("/admin/payment-gateway/all");
        const items: Gateway[] = Array.isArray(res.data?.items) ? res.data.items : [];
        const map: Record<string, Gateway> = {};
        items.filter((g) => g.provider).forEach((g) => (map[g.provider] = g));
        setByProvider(map);
        const active = String(res.data?.active_provider || "");
        bind(keep ?? ((active as Provider) || "midtrans"), map);
      } catch {
        setByProvider({});
      } finally {
        setLoading(false);
      }
    },
    [bind],
  );

  useEffect(() => {
    if (locked) setLoading(false);
    else void load();
  }, [locked, load]);

  const webhookUrl = useMemo(() => {
    const origin = API_BASE.replace(/\/api\/v1\/?$/, "").replace(/\/$/, "");
    const u = user as Record<string, unknown> | null;
    const tenantId = String(u?.tenant_id || u?.tenantID || u?.tenantId || "");
    return provider === "xendit" && tenantId ? `${origin}/api/webhooks/xendit/${tenantId}` : `${origin}/api/webhooks/midtrans`;
  }, [provider, user]);

  const save = async () => {
    if (!gw?.server_key_set && !serverKey.trim()) return toast.error("Server key wajib diisi");
    if (provider === "midtrans" && !gw?.client_key && !clientKey.trim()) return toast.error("Client key wajib untuk Midtrans");
    if (provider === "xendit" && !gw?.callback_secret_set && !callbackSecret.trim())
      return toast.error("Callback verification token wajib untuk Xendit");
    setSaving(true);
    try {
      await api.put("/admin/payment-gateway", {
        provider,
        environment,
        server_key: serverKey.trim(),
        client_key: clientKey.trim(),
        callback_secret: callbackSecret.trim(),
      });
      toast.success(`${label(provider)} tersimpan`, { description: "Provider ini kini aktif. Metode online bisa diaktifkan." });
      await load(provider);
    } catch (e) {
      toast.error("Gagal menyimpan", { description: errMsg(e, "Coba lagi.") });
    } finally {
      setSaving(false);
    }
  };

  const setActive = async () => {
    try {
      await api.post("/admin/payment-gateway/activate", { provider });
      toast.success(`${label(provider)} dijadikan aktif`);
      await load(provider);
    } catch (e) {
      toast.error("Gagal mengaktifkan", { description: errMsg(e, "Coba lagi.") });
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      await api.post(`/admin/payment-gateway/test?provider=${provider}`);
      toast.success(`Koneksi ${label(provider)} OK`);
      await load(provider);
    } catch (e) {
      toast.error("Tes koneksi gagal", { description: errMsg(e, "Coba lagi.") });
    } finally {
      setTesting(false);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/admin/payment-gateway?provider=${provider}`);
      setConfirmDelete(false);
      toast.success(`Konfigurasi ${label(provider)} dihapus`);
      await load(provider);
    } catch (e) {
      toast.error("Gagal menghapus", { description: errMsg(e, "Coba lagi.") });
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-xl space-y-3">
        <div className="h-28 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-48 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  const segment = <T extends string>(value: T, options: [T, string][], onChange: (v: T) => void) => (
    <div className="flex rounded-xl bg-slate-100 p-[3px] dark:bg-white/5">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn(
            "flex-1 rounded-[10px] py-2 text-sm font-bold transition",
            value === v ? "bg-white text-slate-950 shadow-sm dark:bg-white/15 dark:text-white" : "text-slate-400",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );

  const StatusIcon = configured ? BadgeCheck : disabled ? PauseCircle : KeyRound;

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-12">
      <h1 className="text-lg font-bold text-slate-950 dark:text-white">Payment Gateway</h1>
      <PlanFeatureCallout
        input={user || {}}
        title="Payment Gateway"
        description="Hubungkan gateway pembayaran milikmu untuk menerima uang langsung ke akun bisnismu."
        requirement={{ anyFeatures: ["payment_method_management"] }}
      />
      {locked ? null : (
        <>
          {/* Kartu status */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
            <div className="flex items-center gap-3">
              <span
                className={cn(
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                  configured ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10" : disabled ? "bg-amber-50 text-amber-600 dark:bg-amber-500/10" : "bg-slate-100 text-slate-400 dark:bg-white/5",
                )}
              >
                <StatusIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[15px] font-extrabold text-slate-950 dark:text-white">{stateLabel}</span>
                  {hasCreds ? (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-bold",
                        gw?.is_active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-white/10",
                      )}
                    >
                      {gw?.is_active ? "Aktif" : "Cadangan"}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-xs leading-snug text-slate-500">
                  {!hasCreds
                    ? `Isi kredensial ${label(provider)} untuk memakainya.`
                    : gw?.is_active
                      ? "Provider aktif — dipakai untuk pembayaran online."
                      : "Tersimpan, tapi bukan provider aktif. Jadikan aktif untuk memakainya."}
                </p>
              </div>
            </div>
            {hasCreds && gw ? (
              <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-white/5">
                <Detail label="Provider" value={label(gw.provider)} />
                <Detail label="Lingkungan" value={gw.environment === "production" ? "Produksi" : "Sandbox"} />
                <Detail label="Server key" value={gw.server_key_set ? gw.server_key_masked || "Terisi" : "Belum diisi"} ok={gw.server_key_set} />
                {gw.provider === "xendit" ? (
                  <Detail label="Callback token" value={gw.callback_secret_set ? "Terisi" : "Belum diisi"} ok={gw.callback_secret_set} />
                ) : (
                  <Detail label="Client key" value={gw.client_key || "Belum diisi"} ok={Boolean(gw.client_key)} />
                )}
                {gw.last_error ? <p className="pt-1 text-xs text-red-600">{gw.last_error}</p> : null}
              </div>
            ) : null}
          </div>

          <Section label="Provider">
            {segment<Provider>(
              provider,
              [
                ["midtrans", byProvider.midtrans?.server_key_set ? "Midtrans ●" : "Midtrans"],
                ["xendit", byProvider.xendit?.server_key_set ? "Xendit ●" : "Xendit"],
              ],
              (v) => v !== provider && bind(v, byProvider),
            )}
            <p className="mt-1.5 px-0.5 text-[11px] text-slate-500">Midtrans &amp; Xendit disimpan terpisah. ● = sudah terisi.</p>
          </Section>

          <Section label="Lingkungan">
            {segment(environment, [["sandbox", "Sandbox (uji)"], ["production", "Produksi"]], setEnvironment)}
          </Section>

          <Section label="Kredensial">
            <p className="mb-2.5 px-0.5 text-xs text-slate-500">Ambil dari dashboard {label(provider)}. Disimpan terenkripsi.</p>
            <div className="space-y-2.5">
              <Field label="Server key">
                <Input
                  type="password"
                  value={serverKey}
                  onChange={(e) => setServerKey(e.target.value)}
                  placeholder={gw?.server_key_set ? "•••• tersimpan — isi untuk ganti" : "Server key dari dashboard gateway"}
                />
              </Field>
              {provider === "midtrans" ? (
                <Field label="Client key" hint="Dipakai di browser customer untuk Snap — bersifat publik.">
                  <Input value={clientKey} onChange={(e) => setClientKey(e.target.value)} placeholder="Client key (publik) dari Midtrans" />
                </Field>
              ) : (
                <Field label="Callback verification token" hint="Dipakai untuk memverifikasi webhook dari Xendit.">
                  <Input
                    type="password"
                    value={callbackSecret}
                    onChange={(e) => setCallbackSecret(e.target.value)}
                    placeholder={gw?.callback_secret_set ? "•••• tersimpan — isi untuk ganti" : "Token verifikasi webhook Xendit"}
                  />
                </Field>
              )}
            </div>
          </Section>

          {/* Tambahan web: URL webhook */}
          <Section label="URL webhook">
            <div className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2.5 dark:bg-white/5">
              <span className="min-w-0 flex-1 truncate text-xs text-slate-600 dark:text-slate-300">{webhookUrl}</span>
              <button
                type="button"
                aria-label="Salin URL webhook"
                onClick={() => {
                  void navigator.clipboard.writeText(webhookUrl);
                  toast.success("URL webhook disalin");
                }}
                className="text-blue-600"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 px-0.5 text-[11px] text-slate-500">Tempel di pengaturan notifikasi/webhook dashboard {label(provider)}.</p>
          </Section>

          <div className="space-y-2.5 pt-1">
            <Button onClick={() => void save()} disabled={saving} className="h-12 w-full rounded-xl text-[15px] font-bold">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : hasCreds ? "Perbarui kredensial" : "Simpan kredensial"}
            </Button>
            {hasCreds && !gw?.is_active ? (
              <Button variant="outline" onClick={() => void setActive()} className="h-11 w-full gap-2 rounded-xl text-emerald-600">
                <Power className="h-4 w-4" />
                Jadikan {label(provider)} aktif
              </Button>
            ) : null}
            {hasCreds ? (
              <>
                <Button variant="outline" onClick={() => void test()} disabled={testing} className="h-11 w-full gap-2 rounded-xl text-blue-600">
                  {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RadioTower className="h-4 w-4" />}
                  Tes koneksi
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(true)} className="w-full gap-2 text-red-600 hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                  Hapus konfigurasi {label(provider)}
                </Button>
              </>
            ) : null}
          </div>
        </>
      )}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus konfigurasi {label(provider)}?</DialogTitle>
            <DialogDescription>
              Kredensial {label(provider)} dihapus permanen. Konfigurasi provider lain tidak terpengaruh. Bila{" "}
              {label(provider)} sedang aktif, pembayaran online dimatikan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Batal
            </Button>
            <Button variant="destructive" onClick={() => void remove()}>
              Hapus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 px-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      {children}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      {children}
      {hint ? <p className="text-[11px] text-slate-500">{hint}</p> : null}
    </div>
  );
}

function Detail({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      {ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> : <Circle className="h-3.5 w-3.5 text-slate-300" />}
      <span className="w-28 text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right font-semibold text-slate-800 dark:text-slate-200">{value}</span>
    </div>
  );
}
