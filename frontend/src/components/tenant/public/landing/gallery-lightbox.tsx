"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

/**
 * Lightbox galeri reusable: overlay gambar besar yang bisa di-geser kiri/kanan
 * (swipe di layar sentuh), tombol prev/next, panah keyboard + Esc, counter, dan
 * kunci scroll body saat terbuka. Controlled: parent memegang `index` (null =
 * tertutup) dan setter lewat `onNavigate` / `onClose`.
 *
 * Dipakai di semua galeri (marquee/grid/showcase landing + detail resource) agar
 * perilakunya identik.
 */
export function GalleryLightbox({
  images,
  index,
  onClose,
  onNavigate,
  altPrefix = "Foto",
}: {
  images: string[];
  index: number | null;
  onClose: () => void;
  onNavigate: (next: number) => void;
  altPrefix?: string;
}) {
  const count = images.length;
  const open = index !== null && index >= 0 && index < count;
  const touchStartX = useRef<number | null>(null);

  // Panah kiri/kanan + Esc, dan kunci scroll body selama lightbox terbuka.
  // Re-subscribe tiap index berubah (murah) supaya nilainya selalu terkini.
  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onNavigate((index + 1) % count);
      else if (e.key === "ArrowLeft") onNavigate((index - 1 + count) % count);
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [index, count, onNavigate, onClose]);

  if (!open || index === null) return null;

  const showPrev = () => onNavigate((index - 1 + count) % count);
  const showNext = () => onNavigate((index + 1) % count);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-4"
      onClick={onClose}
    >
      <button
        type="button"
        aria-label="Tutup"
        className="absolute right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        onClick={onClose}
      >
        <X className="h-5 w-5" />
      </button>

      {count > 1 ? (
        <>
          <button
            type="button"
            aria-label="Sebelumnya"
            className="absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:left-5"
            onClick={(e) => {
              e.stopPropagation();
              showPrev();
            }}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            aria-label="Berikutnya"
            className="absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:right-5"
            onClick={(e) => {
              e.stopPropagation();
              showNext();
            }}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </>
      ) : null}

      {/* Wadah gambar: swipe kiri/kanan di layar sentuh. */}
      <div
        className="flex max-h-[85vh] max-w-[92vw] items-center justify-center"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartX.current;
          touchStartX.current = null;
          if (start === null) return;
          const dx = (e.changedTouches[0]?.clientX ?? start) - start;
          if (Math.abs(dx) < 40) return;
          if (dx < 0) showNext();
          else showPrev();
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={images[index]}
          alt={`${altPrefix} ${index + 1}`}
          className="max-h-[85vh] max-w-[92vw] select-none rounded-2xl object-contain"
          draggable={false}
        />
      </div>

      {count > 1 ? (
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white">
          {index + 1} / {count}
        </div>
      ) : null}
    </div>
  );
}
