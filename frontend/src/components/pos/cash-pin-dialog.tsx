"use client";

// Keypad PIN laci kas - mirror mobile `cash_pin_sheet.dart`. Keypad angka sendiri
// (bukan keyboard device); begitu digit penuh (4/6) langsung diproses - kasir cepat,
// orang lain sulit mengintip. Dua mode:
//  - verify : cocokkan PIN lewat server (POST /admin/cash/drawer/pin/verify) → onDone(true).
//  - create : pilih panjang (4/6) → ketik → konfirmasi → onDone(pin).
// Batal lewat ikon ✕ di kiri tombol 0 (atau tombol Batal di layar pilih panjang).

import { useCallback, useEffect, useRef, useState } from "react";
import { LockKeyhole, X, Delete } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

/**
 * Penanda PIN dari respons /admin/cash/settings. Hash PIN tak pernah dikirim ke
 * klien (rahasia); server hanya memberi cash_drawer_pin_set + _length. Penanda =
 * panjang PIN ("4"/"6") bila aktif, "" bila tanpa PIN.
 */
export function pinMarkerFrom(d: Record<string, unknown> | null | undefined): string {
  if (!d || d.cash_drawer_pin_set !== true) return "";
  return Number(d.cash_drawer_pin_length) === 4 ? "4" : "6";
}

/**
 * Penanda PIN khusus buka laci manual: kosong bila PIN Manajer tak melindungi
 * aksi "drawer_open" (manager_pin_actions). Field absen (server lama) = dilindungi.
 */
export function drawerPinMarkerFrom(d: Record<string, unknown> | null | undefined): string {
  const actions = d?.manager_pin_actions;
  if (Array.isArray(actions) && !actions.includes("drawer_open")) return "";
  return pinMarkerFrom(d);
}

/** Verifikasi PIN di server. 400 = salah; 429 = terkunci (toast). */
export async function verifyDrawerPin(pin: string): Promise<boolean> {
  try {
    await api.post("/admin/cash/drawer/pin/verify", { pin });
    return true;
  } catch (error) {
    const res = (error as { response?: { status?: number; data?: { error?: string } } })?.response;
    if (res?.status === 429) toast.error(res.data?.error || "Terlalu banyak percobaan PIN salah");
    else if (res?.status !== 400) toast.error("Gagal memverifikasi PIN");
    return false;
  }
}

/** Panjang PIN tersimpan (4/6) dari penanda; default 6. */
export function pinLengthOf(marker: string): number {
  return marker === "4" ? 4 : 6;
}

export function hasPin(pinCode: string | undefined | null): boolean {
  return Boolean(pinCode && pinCode.trim());
}

type Phase = "choose" | "enter" | "confirm";

export function CashPinDialog({
  mode,
  title,
  subtitle,
  pinLength = 6,
  verify,
  onDone,
  onCancel,
}: {
  mode: "verify" | "create";
  title?: string;
  subtitle?: string;
  pinLength?: number; // mode verify: panjang PIN tersimpan
  verify?: (pin: string) => Promise<boolean>; // mode verify
  onDone: (result: string | true) => void; // create → pin; verify → true
  onCancel: () => void;
}) {
  const [phase, setPhase] = useState<Phase>(mode === "create" ? "choose" : "enter");
  const [length, setLength] = useState(mode === "create" ? 6 : pinLength);
  const [pin, setPin] = useState("");
  const [firstEntry, setFirstEntry] = useState("");
  const [error, setError] = useState(false);
  const [shake, setShake] = useState(false);
  const busy = useRef(false);

  const effTitle = phase === "choose" ? "Panjang PIN" : title || (mode === "create" ? "Buat PIN" : "Masukkan PIN");
  const effSubtitle =
    phase === "confirm"
      ? "Ulangi PIN untuk konfirmasi."
      : phase === "choose"
        ? "Pilih panjang PIN yang dipakai kasir."
        : subtitle || (mode === "create" ? "PIN ini mengunci buka laci & setelan." : "Masukkan PIN laci kas untuk melanjutkan.");

  const wrong = useCallback(() => {
    setError(true);
    setPin("");
    busy.current = false;
    setShake(true);
    window.setTimeout(() => setShake(false), 400);
  }, []);

  const submit = useCallback(
    async (full: string) => {
      busy.current = true;
      await new Promise((r) => setTimeout(r, 140)); // titik terakhir sempat terlihat terisi
      if (mode === "verify") {
        const ok = verify ? await verify(full) : false;
        if (ok) onDone(true);
        else wrong();
        return;
      }
      // create
      if (phase === "enter") {
        setFirstEntry(full);
        setPin("");
        setPhase("confirm");
        setError(false);
        busy.current = false;
        return;
      }
      if (full === firstEntry) {
        onDone(full);
      } else {
        setFirstEntry("");
        setPhase("enter");
        wrong();
      }
    },
    [mode, phase, firstEntry, verify, onDone, wrong],
  );

  const press = useCallback(
    (d: string) => {
      if (busy.current || pin.length >= length) return;
      const next = pin + d;
      setPin(next);
      setError(false);
      if (next.length === length) void submit(next);
    },
    [pin, length, submit],
  );

  const backspace = useCallback(() => {
    if (busy.current || !pin.length) return;
    setPin((p) => p.slice(0, -1));
  }, [pin.length]);

  // Keyboard fisik juga boleh (angka, backspace, Esc) - nyaman di desktop.
  useEffect(() => {
    if (phase === "choose") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= "0" && e.key <= "9") press(e.key);
      else if (e.key === "Backspace") backspace();
      else if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, press, backspace, onCancel]);

  // Portal ke <body> + z di atas Dialog (overlay z-120 / konten z-130): keypad
  // sering dibuka DARI dalam dialog lain (mis. panel Kas) - tanpa ini tertimpa.
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/70 p-0 sm:p-6">
      <div className="flex h-full w-full flex-col items-center justify-center bg-white px-6 py-8 dark:bg-[#0f0f17] sm:h-auto sm:max-w-sm sm:rounded-3xl sm:py-10 sm:shadow-2xl">
        <div className="rounded-full bg-blue-50 p-3 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
          <LockKeyhole className="h-6 w-6" />
        </div>
        <h2 className="mt-3 text-lg font-semibold text-slate-950 dark:text-white">{effTitle}</h2>
        <p className="mt-1 max-w-[18rem] text-center text-sm text-slate-500 dark:text-slate-400">{effSubtitle}</p>

        {phase === "choose" ? (
          <div className="mt-7 w-full max-w-[18rem]">
            <div className="flex gap-3">
              {[4, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setLength(n);
                    setPhase("enter");
                  }}
                  className="flex flex-1 flex-col items-center rounded-2xl border border-slate-200 py-4 text-blue-600 transition-colors hover:border-blue-400 dark:border-white/10 dark:text-blue-300"
                >
                  <span className="text-2xl font-extrabold text-slate-900 dark:text-white">{n}</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">angka</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onCancel}
              className="mt-5 w-full py-2 text-sm font-medium text-slate-500 dark:text-slate-400"
            >
              Batal
            </button>
          </div>
        ) : (
          <>
            {/* titik PIN */}
            <div className={cn("mt-7 flex items-center justify-center gap-3", shake && "animate-[shake_0.4s]")}>
              {Array.from({ length }).map((_, i) => {
                const filled = i < pin.length;
                return (
                  <span
                    key={i}
                    className={cn(
                      "h-3.5 w-3.5 rounded-full border-[1.6px] transition-colors",
                      error
                        ? "border-rose-500"
                        : "border-blue-500",
                      filled && (error ? "bg-rose-500" : "bg-blue-500"),
                    )}
                  />
                );
              })}
            </div>
            <div className="mt-2 h-5 text-sm text-rose-500">
              {error ? (mode === "create" ? "PIN tidak cocok, ulangi." : "PIN salah, coba lagi.") : ""}
            </div>

            {/* keypad */}
            <div className="mt-2 grid w-full max-w-[18rem] grid-cols-3 gap-2.5">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <KeypadKey key={d} onClick={() => press(d)}>
                  <span className="text-2xl font-semibold text-slate-900 dark:text-white">{d}</span>
                </KeypadKey>
              ))}
              <button
                type="button"
                onClick={onCancel}
                className="flex h-14 items-center justify-center rounded-2xl text-slate-400 transition-colors hover:bg-slate-100 dark:hover:bg-white/5"
                aria-label="Batal"
              >
                <X className="h-6 w-6" />
              </button>
              <KeypadKey onClick={() => press("0")}>
                <span className="text-2xl font-semibold text-slate-900 dark:text-white">0</span>
              </KeypadKey>
              <button
                type="button"
                onClick={backspace}
                className="flex h-14 items-center justify-center rounded-2xl text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5"
                aria-label="Hapus"
              >
                <Delete className="h-6 w-6" />
              </button>
            </div>
          </>
        )}
      </div>
      <style>{`@keyframes shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-8px)}40%{transform:translateX(8px)}60%{transform:translateX(-5px)}80%{transform:translateX(5px)}}`}</style>
    </div>,
    document.body,
  );
}

function KeypadKey({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-14 items-center justify-center rounded-2xl bg-slate-100 transition-colors hover:bg-slate-200 active:scale-95 dark:bg-white/[0.06] dark:hover:bg-white/10"
    >
      {children}
    </button>
  );
}
