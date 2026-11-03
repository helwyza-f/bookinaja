"use client";

import { useEffect, useRef, useState } from "react";
import type { AxiosError } from "axios";
import {
  Info,
  Save,
  Wallet,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  ChevronRight,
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
import {
  CashPinDialog,
  hasPin,
  pinLengthOf,
  pinMarkerFrom,
  verifyDrawerPin,
} from "@/components/pos/cash-pin-dialog";

// Setelan Cash Drawer & Sesi Kas — mirror mobile `cash_drawer_settings_screen.dart`.
// Sepenuhnya opt-in, default MATI. Tersimpan server-side (GET/PUT /admin/cash/settings)
// & dipakai POS mobile (buka laci via printer thermal). Web tak menggerakkan hardware,
// jadi tombol "tes buka laci" tak ada di sini — cukup konfigurasi kebijakan + kelola PIN.
//
// PIN laci (KEAMANAN): bila aktif, setelan ini terkunci sampai PIN benar (verifikasi
// di server; hash tak pernah dikirim ke klien). Ubah/hapus PIN mengirim PIN yang
// dipakai membuka kunci sebagai current_pin. Owner punya "Lupa PIN" (password akun).

type CashSettings = {
  cash_drawer_enabled: boolean;
  cash_drawer_pin: 2 | 5;
  cash_drawer_open_on_cash: boolean;
  cash_drawer_open_on_print: boolean;
  cash_session_enabled: boolean;
  cash_session_require_daily_close: boolean;
  cash_drawer_pin_code: string; // penanda PIN ("4"/"6"; "" = tanpa PIN); read-only di sini
};

const DEFAULTS: CashSettings = {
  cash_drawer_enabled: false,
  cash_drawer_pin: 2,
  cash_drawer_open_on_cash: true,
  cash_drawer_open_on_print: false,
  cash_session_enabled: false,
  cash_session_require_daily_close: false,
  cash_drawer_pin_code: "",
};

type PinDialogState =
  | { mode: "verify"; purpose: "unlock" }
  | { mode: "create" }
  | null;

export default function CashDrawerSettingsPage() {
  const { user } = useAdminSession();
  const isOwner = String(user?.role || "").toLowerCase() === "owner";

  const [settings, setSettings] = useState<CashSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [locked, setLocked] = useState(false); // PIN aktif & belum di-unlock
  const [pinDialog, setPinDialog] = useState<PinDialogState>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotPw, setForgotPw] = useState("");
  const [forgotBusy, setForgotBusy] = useState(false);
  // Nilai sesi kas tersimpan terakhir — dipakai mendeteksi "mematikan sesi" saat Simpan.
  const savedSessionEnabled = useRef(false);
  // PIN yang terakhir terverifikasi/diset — dikirim sbg current_pin saat ubah/hapus.
  const knownPin = useRef("");
  const verifyAndRemember = async (pin: string) => {
    const ok = await verifyDrawerPin(pin);
    if (ok) knownPin.current = pin;
    return ok;
  };

  const applyFromServer = (d: Record<string, unknown>) => {
    const pinCode = pinMarkerFrom(d);
    savedSessionEnabled.current = Boolean(d.cash_session_enabled);
    return {
      cash_drawer_enabled: Boolean(d.cash_drawer_enabled),
      cash_drawer_pin: (d.cash_drawer_pin === 5 ? 5 : 2) as 2 | 5,
      cash_drawer_open_on_cash:
        d.cash_drawer_open_on_cash === undefined || d.cash_drawer_open_on_cash === null
          ? true
          : Boolean(d.cash_drawer_open_on_cash),
      cash_drawer_open_on_print: Boolean(d.cash_drawer_open_on_print),
      cash_session_enabled: Boolean(d.cash_session_enabled),
      cash_session_require_daily_close: Boolean(d.cash_session_require_daily_close),
      cash_drawer_pin_code: pinCode,
    };
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.get("/admin/cash/settings");
        const next = applyFromServer(res.data || {});
        setSettings(next);
        if (hasPin(next.cash_drawer_pin_code)) {
          setLocked(true);
          setPinDialog({ mode: "verify", purpose: "unlock" }); // minta PIN sebelum tampilkan
        }
      } catch {
        toast.error("Gagal memuat setelan cash drawer");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  // --- Flow PIN ---------------------------------------------------------------

  const refetchPinCode = async () => {
    const res = await api.get("/admin/cash/settings");
    const code = pinMarkerFrom(res.data);
    setSettings((c) => ({ ...c, cash_drawer_pin_code: code }));
    return code;
  };

  // Set/ubah/hapus PIN ('' = hapus), lalu tarik ulang hash untuk verifikasi berikutnya.
  const persistPin = async (pin: string) => {
    try {
      await api.put("/admin/cash/drawer/pin", { pin, current_pin: knownPin.current });
      knownPin.current = pin;
      await refetchPinCode();
      toast.success(pin ? "PIN disimpan" : "PIN dihapus");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan PIN");
    } finally {
      setPinDialog(null);
    }
  };

  const removePin = () => {
    // Konfirmasi hapus lewat toast action (ringan; setara AlertDialog mobile).
    toast("Hapus PIN laci?", {
      description: "Setelah dihapus, buka laci & setelan tak lagi minta PIN.",
      action: { label: "Hapus", onClick: () => void persistPin("") },
      cancel: { label: "Batal", onClick: () => {} },
    });
  };

  const onTogglePin = (v: boolean) => {
    if (v) setPinDialog({ mode: "create" });
    else removePin();
  };

  const forgotPin = async () => {
    const pw = forgotPw.trim();
    if (!pw) return;
    setForgotBusy(true);
    try {
      await api.post("/admin/cash/drawer/pin/forgot", { password: pw });
      knownPin.current = "";
      await refetchPinCode();
      setForgotOpen(false);
      setForgotPw("");
      setPinDialog(null);
      setLocked(false);
      toast.success("PIN direset");
    } catch {
      toast.error("Gagal reset", { description: "Password salah atau tak diizinkan." });
    } finally {
      setForgotBusy(false);
    }
  };

  const onPinDone = (result: string | true) => {
    if (!pinDialog) return;
    if (pinDialog.mode === "verify") {
      setLocked(false);
      setPinDialog(null);
    } else {
      void persistPin(result as string);
    }
  };

  // --- Simpan setelan ---------------------------------------------------------

  const doSave = async () => {
    setSaving(true);
    try {
      await api.put("/admin/cash/settings", {
        cash_drawer_enabled: settings.cash_drawer_enabled,
        cash_drawer_pin: settings.cash_drawer_pin === 5 ? 5 : 2,
        cash_drawer_open_on_cash: settings.cash_drawer_open_on_cash,
        cash_drawer_open_on_print: settings.cash_drawer_open_on_print,
        cash_session_enabled: settings.cash_session_enabled,
        cash_session_require_daily_close: settings.cash_session_require_daily_close,
      });
      savedSessionEnabled.current = settings.cash_session_enabled;
      toast.success("Setelan cash drawer disimpan");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan setelan");
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    // Mematikan Sesi Kas saat masih ada shift terbuka → konfirmasi dulu (paritas mobile).
    const turningOffSession = !settings.cash_session_enabled && savedSessionEnabled.current;
    if (turningOffSession) {
      let hasOpenShift = false;
      try {
        const res = await api.get("/admin/cash/session/current");
        hasOpenShift = Boolean(res.data && res.data.id);
      } catch {
        /* abaikan: kalau gagal cek, lanjut simpan saja */
      }
      if (hasOpenShift) {
        toast("Masih ada sesi kas berjalan", {
          description:
            "Shift kas masih terbuka. Kalau Sesi Kas dimatikan, shift itu tak akan tampil lagi & tak menghasilkan laporan tutup buku. Sebaiknya tutup kas dulu di menu Kasir.",
          action: { label: "Matikan saja", onClick: () => void doSave() },
          cancel: { label: "Batal", onClick: () => {} },
          duration: 10000,
        });
        return;
      }
    }
    await doSave();
  };

  // --- Render -----------------------------------------------------------------

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  const pinActive = hasPin(settings.cash_drawer_pin_code);

  // Gerbang terkunci: setelan tak ditampilkan sampai PIN benar.
  if (locked) {
    return (
      <>
        <div className="mx-auto flex min-h-[60vh] max-w-3xl flex-col items-center justify-center text-center">
          <div className="rounded-full bg-slate-100 p-4 text-slate-400 dark:bg-white/5">
            <Lock className="h-8 w-8" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">
            Setelan terkunci PIN
          </h1>
          <p className="mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
            Masukkan PIN laci kas untuk membuka setelan ini.
          </p>
          <Button
            className="mt-5 gap-2"
            onClick={() => setPinDialog({ mode: "verify", purpose: "unlock" })}
          >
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
        {pinDialog && (
          <CashPinDialog
            mode={pinDialog.mode}
            pinLength={pinLengthOf(settings.cash_drawer_pin_code)}
            title="PIN laci kas"
            subtitle="Masukkan PIN untuk membuka setelan."
            verify={verifyAndRemember}
            onDone={onPinDone}
            onCancel={() => setPinDialog(null)}
          />
        )}
        <ForgotPinDialog
          open={forgotOpen}
          onOpenChange={setForgotOpen}
          password={forgotPw}
          setPassword={setForgotPw}
          busy={forgotBusy}
          onSubmit={() => void forgotPin()}
        />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-blue-50 p-2 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">Cash Drawer</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Fitur opsional untuk bisnis yang punya laci kas. Kalau tak diaktifkan, kasir
              berjalan seperti biasa tanpa perubahan apa pun.
            </p>
          </div>
        </div>
      </Card>

      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <span>
          Laci kas terhubung ke printer thermal (kabel RJ11) lewat aplikasi kasir di HP/tablet.
          Setelan di sini tersimpan untuk seluruh perangkat; buka laci fisik hanya bekerja dari
          aplikasi mobile yang terhubung printer.
        </span>
      </div>

      {/* LACI KAS (HARDWARE) */}
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Laci kas (hardware)
        </p>
        <div className="space-y-4">
          <ToggleRow
            title="Aktifkan laci kas"
            desc="Laci terhubung ke printer thermal (kabel RJ11)."
            checked={settings.cash_drawer_enabled}
            onChange={(v) => setSettings((c) => ({ ...c, cash_drawer_enabled: v }))}
          />

          <div
            className={cn(
              "space-y-4 transition-opacity",
              settings.cash_drawer_enabled ? "opacity-100" : "pointer-events-none opacity-50",
            )}
          >
            <div className="rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    Pin sinyal laci
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Kebanyakan laci pakai pin 2. Ganti ke 5 kalau tak terbuka.
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {[2, 5].map((pin) => {
                    const active = settings.cash_drawer_pin === pin;
                    return (
                      <button
                        key={pin}
                        type="button"
                        onClick={() =>
                          setSettings((c) => ({ ...c, cash_drawer_pin: pin as 2 | 5 }))
                        }
                        className={cn(
                          "rounded-full border px-4 py-1.5 text-sm font-bold transition-colors",
                          active
                            ? "border-blue-500 bg-blue-500 text-white"
                            : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300",
                        )}
                      >
                        Pin {pin}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <ToggleRow
              title="Buka otomatis saat bayar tunai"
              desc="Laci pop begitu pembayaran tunai selesai."
              checked={settings.cash_drawer_open_on_cash}
              onChange={(v) => setSettings((c) => ({ ...c, cash_drawer_open_on_cash: v }))}
            />
            <ToggleRow
              title="Buka otomatis saat cetak struk"
              desc="Laci pop tiap struk dicetak."
              checked={settings.cash_drawer_open_on_print}
              onChange={(v) => setSettings((c) => ({ ...c, cash_drawer_open_on_print: v }))}
            />
          </div>
        </div>
      </Card>

      {/* KEAMANAN (PIN) */}
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Keamanan</p>
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10">
            <div className="flex items-start gap-3">
              <KeyRound
                className={cn(
                  "mt-0.5 h-5 w-5 shrink-0",
                  pinActive ? "text-blue-600 dark:text-blue-300" : "text-slate-400",
                )}
              />
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Kunci dengan PIN
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Buka laci (kasir &amp; tes) dan setelan ini butuh PIN. Keypad angka di aplikasi,
                  aman dari sembarang staf.
                </div>
              </div>
            </div>
            <Switch checked={pinActive} onCheckedChange={onTogglePin} />
          </div>

          {pinActive && (
            <button
              type="button"
              onClick={() => setPinDialog({ mode: "create" })}
              className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3 text-left transition-colors hover:border-slate-300 dark:border-white/10"
            >
              <div className="flex items-start gap-3">
                <Pencil className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">Ubah PIN</div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Ganti PIN laci kas dengan yang baru.
                  </div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
            </button>
          )}
        </div>
      </Card>

      {/* SESI KAS / SHIFT */}
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Sesi kas / shift
        </p>
        <div className="space-y-4">
          <ToggleRow
            title="Aktifkan sesi kas (shift)"
            desc="Catat modal awal, kas masuk/keluar, dan selisih saat tutup shift."
            checked={settings.cash_session_enabled}
            onChange={(v) => setSettings((c) => ({ ...c, cash_session_enabled: v }))}
          />
          <div
            className={cn(
              "transition-opacity",
              settings.cash_session_enabled ? "opacity-100" : "pointer-events-none opacity-50",
            )}
          >
            <ToggleRow
              title="Wajib tutup buku tiap hari"
              desc="Kasir diingatkan menutup sesi bila terlewat ganti hari, sehingga tiap hari punya laporan tutup buku."
              checked={settings.cash_session_require_daily_close}
              onChange={(v) =>
                setSettings((c) => ({ ...c, cash_session_require_daily_close: v }))
              }
            />
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button onClick={() => void save()} disabled={saving} className="gap-2">
          <Save className="h-4 w-4" />
          {saving ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>

      {pinDialog && (
        <CashPinDialog
          mode={pinDialog.mode}
          pinLength={pinLengthOf(settings.cash_drawer_pin_code)}
          verify={verifyAndRemember}
          onDone={onPinDone}
          onCancel={() => setPinDialog(null)}
        />
      )}
    </div>
  );
}

function ForgotPinDialog({
  open,
  onOpenChange,
  password,
  setPassword,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  password: string;
  setPassword: (v: string) => void;
  busy: boolean;
  onSubmit: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset PIN laci</DialogTitle>
          <DialogDescription>
            Masukkan password akun pemilik untuk menghapus PIN laci. Setelah direset, buka laci
            &amp; setelan tak lagi minta PIN.
          </DialogDescription>
        </DialogHeader>
        <Input
          type="password"
          autoFocus
          placeholder="Password akun"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !busy) onSubmit();
          }}
        />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button onClick={onSubmit} disabled={busy || !password.trim()}>
            {busy ? "Mereset..." : "Reset PIN"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ToggleRow({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10">
      <div>
        <div className="text-sm font-semibold text-slate-900 dark:text-white">{title}</div>
        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{desc}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
