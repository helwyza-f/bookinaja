"use client";

import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { GalleryLightbox } from "./gallery-lightbox";

/**
 * Grid/showcase galeri statis (non-marquee) yang gambarnya bisa diklik → buka
 * lightbox swipeable. Header section (eyebrow/judul) tetap dirender pemanggil;
 * komponen ini hanya bagian gambar + lightbox agar bisa pakai state sendiri.
 *
 * Lightbox selalu menavigasi SELURUH `images` (showcase hanya menampilkan 4
 * pertama sebagai thumbnail, tapi swipe tetap bisa ke semua foto).
 */
export function GalleryStaticImages({
  images,
  cardClass,
  variant,
  altPrefix = "Galeri",
}: {
  images: string[];
  cardClass: string;
  variant: "grid" | "showcase";
  altPrefix?: string;
}) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  const lb = (
    <GalleryLightbox
      images={images}
      index={lightbox}
      onClose={() => setLightbox(null)}
      onNavigate={setLightbox}
      altPrefix={altPrefix}
    />
  );

  if (variant === "showcase") {
    return (
      <>
        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <button
            type="button"
            onClick={() => setLightbox(0)}
            className={cn(cardClass, "cursor-pointer overflow-hidden p-0")}
          >
            <div className="relative aspect-[16/10] w-full">
              <Image
                src={images[0]}
                alt={`${altPrefix} 1`}
                fill
                sizes="(min-width: 1024px) 55vw, 100vw"
                className="object-cover object-center"
              />
            </div>
          </button>
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
            {images.slice(1, 4).map((image, index) => (
              <button
                key={`${image}-${index}`}
                type="button"
                onClick={() => setLightbox(index + 1)}
                className={cn(cardClass, "cursor-pointer overflow-hidden p-0")}
              >
                <div className="relative aspect-[4/3] w-full">
                  <Image
                    src={image}
                    alt={`${altPrefix} ${index + 2}`}
                    fill
                    sizes="(min-width: 1024px) 22vw, 33vw"
                    className="object-cover object-center"
                  />
                </div>
              </button>
            ))}
          </div>
        </div>
        {lb}
      </>
    );
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {images.map((image, index) => (
          <button
            key={`${image}-${index}`}
            type="button"
            onClick={() => setLightbox(index)}
            className={cn(cardClass, "cursor-pointer overflow-hidden p-0")}
          >
            <div className="relative aspect-[4/3] w-full">
              <Image
                src={image}
                alt={`${altPrefix} ${index + 1}`}
                fill
                sizes="(min-width: 1024px) 30vw, 50vw"
                className="object-cover object-center"
              />
            </div>
          </button>
        ))}
      </div>
      {lb}
    </>
  );
}
