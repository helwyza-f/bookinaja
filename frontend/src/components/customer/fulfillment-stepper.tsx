"use client";

// Stepper penyiapan pesanan (read-only) — mirror FulfillmentStepperRow mobile:
// placed → preparing → ready. Bulatan terisi + garis penghubung sampai langkah
// aktif; langkah aktif diberi titik, langkah selesai diberi centang.

import { Check } from "lucide-react";

const STEPS: { key: string; label: string }[] = [
  { key: "placed", label: "Diterima" },
  { key: "preparing", label: "Disiapkan" },
  { key: "ready", label: "Siap" },
];

export function fulfillmentIndex(status?: string) {
  const i = STEPS.findIndex((s) => s.key === String(status || ""));
  return i < 0 ? 0 : i;
}

export function FulfillmentStepper({ status, accent = "#2F6BFF" }: { status?: string; accent?: string }) {
  const idx = fulfillmentIndex(status);
  return (
    <div className="flex items-start">
      {STEPS.map((step, i) => {
        const done = i < idx;
        const active = i === idx;
        const reached = i <= idx;
        return (
          <div key={step.key} className="flex flex-1 flex-col items-center">
            <div className="flex w-full items-center">
              {/* garis kiri */}
              <div
                className="h-[2px] flex-1 rounded"
                style={{ backgroundColor: i === 0 ? "transparent" : i <= idx ? accent : "#E2E6EE" }}
              />
              <div
                className="flex h-6 w-6 items-center justify-center rounded-full"
                style={{
                  backgroundColor: reached ? accent : "#E2E6EE",
                }}
              >
                {done ? (
                  <Check className="h-3 w-3 text-white" />
                ) : active ? (
                  <span className="h-2 w-2 rounded-full bg-white" />
                ) : null}
              </div>
              {/* garis kanan */}
              <div
                className="h-[2px] flex-1 rounded"
                style={{ backgroundColor: i === STEPS.length - 1 ? "transparent" : i < idx ? accent : "#E2E6EE" }}
              />
            </div>
            <div
              className="mt-1 text-[11px] font-bold"
              style={{ color: reached ? accent : "#8A93A8" }}
            >
              {step.label}
            </div>
          </div>
        );
      })}
    </div>
  );
}
