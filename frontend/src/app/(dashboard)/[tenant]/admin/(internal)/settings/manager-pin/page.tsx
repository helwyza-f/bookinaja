"use client";

// PIN Manajer - PIN global per tenant untuk aksi krusial kasir. Satu akun owner
// sering dipakai bergantian beberapa kasir di satu tablet; PIN ini cukup
// diketahui 1 orang (owner/manajer). Mirror mobile `manager_pin_screen.dart`.
// Hash PIN = PIN laci kas lama (tenants.cash_drawer_pin_code); daftar aksi =
// tenants.manager_pin_actions. Toggle aksi tersimpan langsung & butuh PIN.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  ShieldCheck,
  ShieldOff,
  Trash2,
  XCircle,
  Archive,
  Lock,
  LockOpen,
  ChevronRight,
  ArrowUpFromLine,
  BadgeCheck,
  Calculator,
  Undo2,
  IdCard,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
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
import { CashPinDialog } from "@/components/pos/cash-pin-dialog";
import { verifyManagerPin } from "@/components/pos/manager-pin-gate";
import { MANAGER_PIN_ACTIONS, type ManagerPinAction } from "@/lib/manager-pin";

type State = { pinSet: boolean; pinLength: number; actions: ManagerPinAction[]; drawerEnabled: boolean };

const ICONS: Record<ManagerPinAction, typeof Trash2> = {
  order_delete: Trash2,
  order_cancel: XCircle,
  drawer_open: Archive,
  cash_out: ArrowUpFromLine,
  payment_verify: BadgeCheck,
  shift_adjust: Calculator,
  bpay_payout: Undo2,
  member_manage: IdCard,
  order_refund: Undo2,
};

type PinDialog = { mode: "verify" } | { mode: "create" } | null;

export default function ManagerPinPage() {
  const { user } = useAdminSession();
  const isOwner = String(user?.role || "").toLowerCase() === "owner";
  const [st, setSt] = useState<State | null>(null);
  const [locked, setLocked] = useState(false);
  const [dialog, setDialog] = useState<PinDialog>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotPw, setForgotPw] = useState("");
  const [forgotBusy, setForgotBusy] = useState(false);
  const knownPin = useRef("");

  const load = async () => {
    const res = await api.get("/admin/manager-pin");
    const d = res.data || {};
    const next: State = {
      pinSet: Boolean(d.pin_set),
      pinLength: Number(d.pin_length) === 4 ? 4 : 6,
      actions: Array.isArray(d.actions) ? d.actions : [],
      drawerEnabled: Boolean(d.drawer_enabled),
    };
    setSt(next);
    return next;
  };

  useEffect(() => {
    load()
      .then((s) => {
        if (s.pinSet) {
          setLocked(true);
          setDialog({ mode: "verify" });
        }
      })
      .catch(() => toast.error("Gagal memuat PIN Manajer"));
  }, []);

  const persistPin = async (pin: string) => {
    try {
      await api.put("/admin/manager-pin", { pin, current_pin: knownPin.current }, { skipManagerPin: true });
      knownPin.current = pin;
      await load();
      toast.success(pin ? "PIN Manajer disimpan" : "PIN Manajer dimatikan");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan PIN");
    } finally {
      setDialog(null);
    }
  };

  const turnOff = () =>
    toast("Matikan PIN Manajer?", {
      description: "Semua aksi (hapus, batal, buka laci) tak lagi minta PIN.",
      action: { label: "Matikan", onClick: () => void persistPin("") },
      cancel: { label: "Batal", onClick: () => {} },
    });

  const toggleAction = async (key: ManagerPinAction, on: boolean) => {
    if (!st) return;
    const next = on ? [...st.actions, key] : st.actions.filter((a) => a !== key);
    setBusyKey(key);
    setSt({ ...st, actions: next });
    try {
      const res = await api.put(
        "/admin/manager-pin/actions",
        { actions: next, pin: knownPin.current },
        { skipManagerPin: true },
      );
      setSt((c) => (c ? { ...c, actions: res.data?.actions || next } : c));
    } catch (error) {
      setSt((c) => (c ? { ...c, actions: st.actions } : c));
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan");
    } finally {
      setBusyKey(null);
    }
  };

  const forgotPin = async () => {
    const pw = forgotPw.trim();
    if (!pw) return;
    setForgotBusy(true);
    try {
      await api.post("/admin/manager-pin/forgot", { password: pw }, { skipManagerPin: true });
      knownPin.current = "";
      await load();
      setForgotOpen(false);
      setForgotPw("");
      setDialog(null);
      setLocked(false);
      toast.success("PIN Manajer direset");
    } catch {
      toast.error("Gagal reset", { description: "Password salah atau tak diizinkan." });
    } finally {
      setForgotBusy(false);
    }
  };

  if (!st) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  const dialogs = (
    <>
      {dialog && (
        <CashPinDialog
          mode={dialog.mode}
          pinLength={st.pinLength}
          title={dialog.mode === "verify" ? "PIN Manajer" : undefined}
          subtitle={dialog.mode === "verify" ? "Masukkan PIN Manajer untuk membuka setelan ini." : "PIN ini mengunci aksi penting di kasir."}
          verify={async (pin) => {
            const ok = await verifyManagerPin(pin);
            if (ok) knownPin.current = pin;
            return ok;
          }}
          onDone={(r) => {
            if (dialog.mode === "verify") {
              setLocked(false);
              setDialog(null);
            } else void persistPin(r as string);
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset PIN Manajer</DialogTitle>
            <DialogDescription>
              Masukkan password akun pemilik. PIN akan dihapus, buat PIN baru setelahnya.
            </DialogDescription>
          </DialogHeader>
          <Input
            type="password"
            autoFocus
            placeholder="Password akun"
            value={forgotPw}
            onChange={(e) => setForgotPw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !forgotBusy) void forgotPin();
            }}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setForgotOpen(false)}>
              Batal
            </Button>
            <Button onClick={() => void forgotPin()} disabled={forgotBusy || !forgotPw.trim()}>
              {forgotBusy ? "Mereset..." : "Reset PIN"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  if (locked) {
    return (
      <>
        <div className="mx-auto flex min-h-[60vh] max-w-3xl flex-col items-center justify-center text-center">
          <div className="rounded-full bg-slate-100 p-4 text-slate-400 dark:bg-white/5">
            <Lock className="h-8 w-8" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">Terkunci PIN Manajer</h1>
          <p className="mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
            Masukkan PIN Manajer untuk membuka setelan ini.
          </p>
          <Button className="mt-5 gap-2" onClick={() => setDialog({ mode: "verify" })}>
            <LockOpen className="h-4 w-4" />
            Masukkan PIN
          </Button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="mt-3 text-sm font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400"
            >
              Lupa PIN?
            </button>
          )}
        </div>
        {dialogs}
      </>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* STATUS */}
      <Card
        className={cn(
          "rounded-[1.75rem] p-6",
          st.pinSet
            ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/20 dark:bg-emerald-500/[0.06]"
            : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
        )}
      >
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "rounded-xl p-2.5",
              st.pinSet
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "bg-slate-100 text-slate-500 dark:bg-white/5",
            )}
          >
            {st.pinSet ? <ShieldCheck className="h-6 w-6" /> : <ShieldOff className="h-6 w-6" />}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">
              {st.pinSet ? "PIN Manajer aktif" : "PIN Manajer belum aktif"}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {st.pinSet
                ? "Aksi penting di kasir butuh PIN ini. Cukup owner/manajer yang tahu, kasir lain tak perlu."
                : "Satu tablet dipakai beberapa kasir? Kunci aksi penting seperti hapus & batal transaksi dengan PIN yang cuma diketahui owner/manajer."}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {st.pinSet ? (
                <>
                  <Button variant="outline" size="sm" onClick={() => setDialog({ mode: "create" })}>
                    Ubah PIN
                  </Button>
                  <Button variant="ghost" size="sm" className="text-rose-600" onClick={turnOff}>
                    Matikan
                  </Button>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setForgotOpen(true)}
                      className="ml-1 text-sm font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400"
                    >
                      Lupa PIN?
                    </button>
                  )}
                </>
              ) : (
                <Button size="sm" onClick={() => setDialog({ mode: "create" })}>
                  Buat PIN
                </Button>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* AKSI */}
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Aksi yang butuh PIN</p>
        <div className="space-y-3">
          {MANAGER_PIN_ACTIONS.filter((a) => !a.needsDrawer || st.drawerEnabled).map((a) => {
            const Icon = ICONS[a.key];
            const on = st.actions.includes(a.key);
            return (
              <div
                key={a.key}
                className={cn(
                  "flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10",
                  !st.pinSet && "opacity-50",
                )}
              >
                <div className="flex items-start gap-3">
                  <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", on && st.pinSet ? "text-blue-600 dark:text-blue-300" : "text-slate-400")} />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{a.desc}</div>
                  </div>
                </div>
                <Switch
                  checked={on}
                  disabled={!st.pinSet || busyKey === a.key}
                  onCheckedChange={(v) => void toggleAction(a.key, v)}
                />
              </div>
            );
          })}
        </div>
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          Buka laci otomatis saat bayar tunai &amp; buang keranjang kasir yang belum dibayar tidak butuh PIN.
          Tiap pemakaian PIN tercatat di log aktivitas.
        </p>
      </Card>

      <Link
        href="/admin/settings/log-aktivitas"
        className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium text-slate-700 hover:border-slate-300 dark:border-white/10 dark:bg-[#0f0f17] dark:text-slate-200"
      >
        Lihat log aktivitas
        <ChevronRight className="h-4 w-4 text-slate-400" />
      </Link>

      {dialogs}
    </div>
  );
}
