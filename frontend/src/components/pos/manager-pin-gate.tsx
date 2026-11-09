"use client";

// Keypad PIN Manajer global — dipasang sekali di layout admin. Saat server
// menolak aksi berpelindung (403 MANAGER_PIN_REQUIRED), interceptor api memanggil
// prompter di sini → keypad muncul → PIN diverifikasi ke server → request diulang
// otomatis dgn header X-Manager-Pin. Lihat lib/manager-pin.ts.

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import api from "@/lib/api";
import { CashPinDialog } from "@/components/pos/cash-pin-dialog";
import { ACTION_LABEL, registerManagerPinPrompter } from "@/lib/manager-pin";

/** Verifikasi PIN Manajer di server. 400 salah; 429 terkunci (toast). */
export async function verifyManagerPin(pin: string): Promise<boolean> {
  try {
    await api.post("/admin/manager-pin/verify", { pin }, { skipManagerPin: true });
    return true;
  } catch (error) {
    const res = (error as { response?: { status?: number; data?: { error?: string } } })?.response;
    if (res?.status === 429) toast.error(res.data?.error || "Terlalu banyak percobaan PIN salah");
    else if (res?.status !== 400) toast.error("Gagal memverifikasi PIN");
    return false;
  }
}

type Pending = { action: string; length: number; resolve: (pin: string | null) => void };

export function ManagerPinGate() {
  const [pending, setPending] = useState<Pending | null>(null);
  const lastPin = useRef("");

  useEffect(() => {
    registerManagerPinPrompter(async (action) => {
      let length = 6;
      try {
        const res = await api.get("/admin/manager-pin", { skipManagerPin: true });
        if (Number(res.data?.pin_length) === 4) length = 4;
      } catch {
        /* pakai default 6 */
      }
      return new Promise<string | null>((resolve) => setPending({ action, length, resolve }));
    });
    return () => registerManagerPinPrompter(null);
  }, []);

  if (!pending) return null;
  const label = ACTION_LABEL[pending.action] || "Aksi ini";
  return (
    <CashPinDialog
      mode="verify"
      title="PIN Manajer"
      subtitle={`${label} butuh PIN Manajer. Minta manajer/owner memasukkan PIN.`}
      pinLength={pending.length}
      verify={async (pin) => {
        const ok = await verifyManagerPin(pin);
        if (ok) lastPin.current = pin;
        return ok;
      }}
      onDone={() => {
        pending.resolve(lastPin.current);
        lastPin.current = "";
        setPending(null);
      }}
      onCancel={() => {
        pending.resolve(null);
        setPending(null);
      }}
    />
  );
}
