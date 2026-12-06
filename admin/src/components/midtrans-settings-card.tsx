"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Copy, KeyRound, Loader2, ShieldCheck, XCircle } from "lucide-react";
import {
  getPlatformMidtrans,
  testPlatformMidtrans,
  updatePlatformMidtrans,
  type MidtransEnvView,
} from "@/lib/platform-admin";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

type Mode = "sandbox" | "production";

// URL webhook mengikuti API server yang dipakai panel ini (prod ≠ staging).
const API_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL || "https://bookinaja.com/api/v1").origin;
  } catch {
    return "https://bookinaja.com";
  }
})();
const webhookURL = `${API_ORIGIN}/api/webhooks/midtrans`;
const BOTH_WEBHOOKS =
  "https://bookinaja.com/api/webhooks/midtrans,https://dev-api.bookinaja.com/api/webhooks/midtrans";

function errMsg(err: unknown, fallback: string) {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
}

// Key & mode Midtrans AKUN PLATFORM untuk menagih langganan tenant. Disimpan
// terenkripsi di server; server key tak pernah ditampilkan utuh.
export function MidtransSettingsCard() {
  const { data, isLoading, mutate } = useSWR("platform-midtrans", getPlatformMidtrans);
  const [switchTo, setSwitchTo] = useState<Mode | null>(null);
  const [switching, setSwitching] = useState(false);

  const mode = data?.mode ?? "sandbox";

  async function confirmSwitch() {
    if (!switchTo) return;
    setSwitching(true);
    try {
      await mutate(updatePlatformMidtrans({ mode: switchTo }), { revalidate: false });
      toast.success(`Mode Midtrans: ${switchTo === "production" ? "Production" : "Sandbox"}`);
      setSwitchTo(null);
    } catch (err) {
      toast.error(errMsg(err, "Gagal mengganti mode"));
    } finally {
      setSwitching(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4" />
          Midtrans - Pembayaran Langganan
        </CardTitle>
        <CardDescription>
          Key akun Midtrans Bookinaja untuk menagih langganan tenant (QRIS). Isi key Sandbox dan
          Production, lalu pilih mode yang aktif.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat…
          </div>
        ) : !data ? (
          <p className="text-sm text-muted-foreground">Gagal memuat pengaturan Midtrans.</p>
        ) : (
          <>
            {!data.encryption_ready ? (
              <Notice tone="danger">
                PAYMENT_SECRET_KEY belum diset di server - key tidak bisa disimpan.
              </Notice>
            ) : null}
            {data.active_source === "env" ? (
              <Notice tone="warn">
                Mode {mode} belum punya key di sini, jadi server memakai key dari env
                (MIDTRANS_SERVER_KEY). Isi key di bawah untuk mengambil alih.
              </Notice>
            ) : null}
            {data.active_source === "none" ? (
              <Notice tone="danger">
                Belum ada key untuk mode {mode}. Tenant belum bisa membayar langganan.
              </Notice>
            ) : null}

            <div>
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">Mode aktif</Label>
              <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-muted p-1">
                {(["sandbox", "production"] as Mode[]).map((m) => {
                  const ready = m === "sandbox" ? data.sandbox.configured : data.production.configured;
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={m === mode}
                      onClick={() => {
                        if (!ready) {
                          toast.error(`Isi server key ${m} dulu sebelum mengaktifkan mode ini.`);
                          return;
                        }
                        setSwitchTo(m);
                      }}
                      className={cn(
                        "rounded-md px-3 py-2 text-sm font-semibold transition-colors",
                        m === mode
                          ? m === "production"
                            ? "bg-emerald-600 text-white shadow-sm"
                            : "bg-amber-500 text-white shadow-sm"
                          : "text-muted-foreground hover:bg-background",
                      )}
                    >
                      {m === "production" ? "Production" : "Sandbox"}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {mode === "production"
                  ? "Tagihan langganan memakai uang sungguhan."
                  : "Mode uji: QR hanya bisa dibayar lewat simulator Midtrans."}
              </p>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <EnvKeyForm env="sandbox" view={data.sandbox} active={mode === "sandbox"} onSaved={() => mutate()} />
              <EnvKeyForm env="production" view={data.production} active={mode === "production"} onSaved={() => mutate()} />
            </div>

            <div className="space-y-2 rounded-lg border border-dashed p-3 text-xs leading-5 text-muted-foreground">
              <div>
                Payment Notification URL server ini - isi di dashboard Midtrans (Sandbox &amp; Production):
              </div>
              <div className="flex items-center gap-2">
                <code className="break-all font-mono text-foreground">{webhookURL}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(webhookURL);
                    toast.success("URL disalin");
                  }}
                  className="shrink-0 rounded p-1 hover:bg-muted"
                  aria-label="Salin URL"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <div>
                Staging dan prod memakai akun Sandbox yang sama? Isi kedua URL dipisah koma di
                environment Sandbox:{" "}
                <code className="break-all font-mono text-foreground">{BOTH_WEBHOOKS}</code>
              </div>
            </div>
          </>
        )}
      </CardContent>

      <AlertDialog open={switchTo !== null} onOpenChange={(o) => !o && setSwitchTo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Pindah ke mode {switchTo === "production" ? "Production" : "Sandbox"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {switchTo === "production"
                ? "Semua tagihan langganan baru akan memakai key Production dan menagih uang sungguhan. Pastikan akun Midtrans production sudah aktif dan Notification URL sudah diisi."
                : "Tagihan langganan baru akan memakai key Sandbox. Tenant tidak bisa membayar dengan e-wallet sungguhan selama mode ini aktif."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={switching}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmSwitch();
              }}
              disabled={switching}
            >
              {switching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Ya, pindah
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function EnvKeyForm({
  env,
  view,
  active,
  onSaved,
}: {
  env: Mode;
  view: MidtransEnvView;
  active: boolean;
  onSaved: () => void;
}) {
  const [serverKey, setServerKey] = useState("");
  const [clientKey, setClientKey] = useState(view.client_key || "");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const label = env === "production" ? "Production" : "Sandbox";
  const dirty = serverKey.trim() !== "" || clientKey.trim() !== (view.client_key || "");

  async function save() {
    setSaving(true);
    try {
      await updatePlatformMidtrans({
        [env]: { server_key: serverKey.trim(), client_key: clientKey.trim() },
      });
      setServerKey("");
      toast.success(`Key ${label} disimpan`);
      onSaved();
    } catch (err) {
      toast.error(errMsg(err, "Gagal menyimpan key"));
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    try {
      const res = await testPlatformMidtrans(env);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      toast.error(errMsg(err, "Gagal menguji key"));
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className={cn("space-y-3 rounded-lg border p-4", active && "border-primary/50 bg-primary/[0.03]")}>
      <div className="flex items-center justify-between">
        <span className="font-semibold">{label}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs",
            view.configured ? "text-emerald-600" : "text-muted-foreground",
          )}
        >
          {view.configured ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
          {view.configured ? (active ? "Terisi · aktif" : "Terisi") : "Belum diisi"}
        </span>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${env}-server`}>Server key</Label>
        <Input
          id={`${env}-server`}
          type="password"
          autoComplete="off"
          placeholder={view.configured ? view.server_key_masked : "Mid-server-…"}
          value={serverKey}
          onChange={(e) => setServerKey(e.target.value)}
        />
        {view.configured ? (
          <p className="text-[11px] text-muted-foreground">Kosongkan bila tidak ingin mengganti.</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${env}-client`}>Client key</Label>
        <Input
          id={`${env}-client`}
          autoComplete="off"
          placeholder="Mid-client-…"
          value={clientKey}
          onChange={(e) => setClientKey(e.target.value)}
        />
      </div>

      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={!dirty || saving}>
          {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
          Simpan
        </Button>
        <Button size="sm" variant="outline" onClick={test} disabled={!view.configured || testing}>
          {testing ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <ShieldCheck className="mr-1.5 h-4 w-4" />
          )}
          Tes key
        </Button>
      </div>
    </div>
  );
}

function Notice({ tone, children }: { tone: "warn" | "danger"; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-5",
        tone === "danger"
          ? "border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-300"
          : "border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-300",
      )}
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
