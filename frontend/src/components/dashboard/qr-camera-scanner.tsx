"use client";

// Pemindai QR kamera untuk kasir web, tanpa dependency: pakai BarcodeDetector
// native (Chrome/Android/desktop Chrome) + getUserMedia. Fallback jelas bila
// browser tak mendukung → kasir masukkan token manual. Dipakai di scan loyalti.

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

type BarcodeLike = { rawValue: string };
type DetectorLike = { detect: (src: CanvasImageSource) => Promise<BarcodeLike[]> };

export function QrCameraScanner({
  onDetect,
  onClose,
}: {
  onDetect: (text: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string>("");
  // Dihitung sekali saat mount (client): BarcodeDetector + getUserMedia tersedia?
  const [unsupported] = useState(() => {
    if (typeof navigator === "undefined") return true;
    const hasDetector = Boolean(
      (globalThis as unknown as { BarcodeDetector?: unknown }).BarcodeDetector,
    );
    return !hasDetector || !navigator.mediaDevices?.getUserMedia;
  });

  useEffect(() => {
    if (unsupported) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;

    const DetectorCtor = (
      globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => DetectorLike }
    ).BarcodeDetector!;
    const detector = new DetectorCtor({ formats: ["qr_code"] });

    const scan = async () => {
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        try {
          const codes = await detector.detect(video);
          const hit = codes.find((c) => c.rawValue?.trim());
          if (hit) {
            onDetect(hit.rawValue.trim());
            return; // berhenti setelah satu deteksi; parent yang menutup
          }
        } catch {
          /* frame gagal dibaca - lanjut */
        }
      }
      raf = requestAnimationFrame(() => void scan());
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        raf = requestAnimationFrame(() => void scan());
      } catch {
        setError("Tidak bisa mengakses kamera. Izinkan kamera atau masukkan token manual.");
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onDetect, unsupported]);

  return (
    <div className="space-y-2 rounded-2xl border border-slate-200 bg-black p-2 dark:border-white/10">
      <div className="relative overflow-hidden rounded-xl">
        {!unsupported && (
          <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
        )}
        {!unsupported && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-40 w-40 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup pemindai"
          className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur"
        >
          <X className="h-4 w-4" />
        </button>
        {unsupported && (
          <div className="p-6 text-center text-sm text-white/90">
            Browser ini tidak mendukung pindai kamera. Masukkan token manual, atau pakai Chrome
            terbaru.
          </div>
        )}
      </div>
      {error && <p className="px-1 text-xs text-rose-400">{error}</p>}
      {!error && !unsupported && (
        <p className="px-1 pb-1 text-center text-[11px] text-white/70">
          Arahkan kamera ke QR kartu pelanggan
        </p>
      )}
    </div>
  );
}
