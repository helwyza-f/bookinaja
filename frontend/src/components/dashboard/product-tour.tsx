"use client";

// First-run Product Tour (Lapis B) — coach-marks/spotlight sekali-tampil yang
// menyorot UI dashboard nyata. Anchor ke elemen [data-tour="<href>"] (sidebar).
// Degradasi anggun: bila target tak ditemukan/terlihat (mis. nav di drawer pada
// layar kecil), langkah tampil sebagai kartu tengah tanpa spotlight.
// Selesai/skip → POST /admin/tenant/onboarding/tour-done (server-side, lintas device).

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";

export type TourStep = {
  /** Kunci anchor = nilai data-tour pada elemen target (biasanya href nav). */
  anchor?: string;
  title: string;
  body: string;
};

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 8;

function measure(anchor?: string): Rect | null {
  if (!anchor || typeof document === "undefined") return null;
  const el = document.querySelector<HTMLElement>(`[data-tour="${anchor}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  // Di luar viewport → anggap tak terlihat (fallback kartu tengah).
  if (r.bottom < 0 || r.top > window.innerHeight) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

export function ProductTour({
  active,
  steps,
  onClose,
}: {
  active: boolean;
  steps: TourStep[];
  onClose?: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [visibleSteps, setVisibleSteps] = useState<TourStep[]>(steps);

  useEffect(() => setMounted(true), []);

  // Buka sekali saat aktif; beri jeda agar sidebar sempat render. Saat membuka,
  // saring langkah yang MENARGETKAN anchor tapi elemennya tak ada di DOM
  // (mis. nav mode-dependent). Langkah tanpa anchor selalu dipertahankan.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      const filtered = steps.filter((s) => !s.anchor || measure(s.anchor));
      setVisibleSteps(filtered.length ? filtered : steps.filter((s) => !s.anchor));
      setIndex(0);
      setOpen(true);
    }, 400);
    return () => clearTimeout(t);
  }, [active, steps]);

  const step = visibleSteps[index];

  const recompute = useCallback(() => {
    setRect(measure(step?.anchor));
  }, [step]);

  useLayoutEffect(() => {
    if (!open) return;
    recompute();
    window.addEventListener("resize", recompute);
    window.addEventListener("scroll", recompute, true);
    return () => {
      window.removeEventListener("resize", recompute);
      window.removeEventListener("scroll", recompute, true);
    };
  }, [open, recompute]);

  const finish = useCallback(
    async (skipped: boolean) => {
      setOpen(false);
      onClose?.();
      try {
        await api.post("/admin/tenant/onboarding/tour-done", { done: true });
      } catch {
        // Non-kritis; tour tetap tertutup sesi ini.
      }
      void skipped;
    },
    [onClose],
  );

  const next = () => {
    if (index >= visibleSteps.length - 1) void finish(false);
    else setIndex((i) => i + 1);
  };
  const prev = () => setIndex((i) => Math.max(0, i - 1));

  if (!mounted || !open || !step) return null;

  // Posisi tooltip: di bawah target bila muat, else di atas; fallback tengah.
  const spotlight = rect
    ? {
        top: rect.top - PAD,
        left: rect.left - PAD,
        width: rect.width + PAD * 2,
        height: rect.height + PAD * 2,
      }
    : null;

  const tooltipStyle: React.CSSProperties = spotlight
    ? (() => {
        const belowSpace = window.innerHeight - (spotlight.top + spotlight.height);
        const placeBelow = belowSpace > 200;
        const left = Math.min(
          Math.max(12, spotlight.left),
          window.innerWidth - 332,
        );
        return placeBelow
          ? { top: spotlight.top + spotlight.height + 12, left }
          : { top: Math.max(12, spotlight.top - 12), left, transform: "translateY(-100%)" };
      })()
    : {
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
      };

  return createPortal(
    <div className="fixed inset-0 z-[100]" aria-live="polite" role="dialog">
      {/* Backdrop dengan lubang spotlight (box-shadow besar mengelilingi ring). */}
      {spotlight ? (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-[var(--bookinaja-400)] transition-all duration-300"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
            boxShadow: "0 0 0 9999px rgba(2,6,23,0.66)",
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-950/60" />
      )}

      {/* Penangkap klik latar = lanjut (namun tombol tetap eksplisit). */}
      <button
        type="button"
        aria-label="Lanjut"
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={next}
      />

      {/* Kartu tooltip */}
      <div
        className="absolute w-[min(320px,calc(100vw-24px))] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#0f0f17]"
        style={tooltipStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
            Panduan · {index + 1}/{visibleSteps.length}
          </span>
          <button
            type="button"
            onClick={() => void finish(true)}
            className="text-xs font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            Lewati
          </button>
        </div>
        <h3 className="mt-1.5 text-base font-bold text-slate-950 dark:text-white">
          {step.title}
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          {step.body}
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex gap-1">
            {visibleSteps.map((_, i) => (
              <span
                key={i}
                className={
                  i === index
                    ? "h-1.5 w-4 rounded-full bg-[var(--bookinaja-500)]"
                    : "h-1.5 w-1.5 rounded-full bg-slate-300 dark:bg-white/20"
                }
              />
            ))}
          </div>
          <div className="flex gap-2">
            {index > 0 ? (
              <Button variant="outline" size="sm" onClick={prev}>
                Kembali
              </Button>
            ) : null}
            <Button size="sm" onClick={next}>
              {index >= visibleSteps.length - 1 ? "Selesai" : "Lanjut"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
