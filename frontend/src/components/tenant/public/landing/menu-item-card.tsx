"use client";

import { useState } from "react";
import Image from "next/image";
import { Card } from "@/components/ui/card";
import { type BuilderMenuItem } from "@/lib/page-builder";
import { BLUR_DATA_URL } from "@/lib/blur-placeholder";
import { cn } from "@/lib/utils";
import { getLandingPresetTone } from "./theme-preset";
import { MenuQtyStepper, useMenuCart } from "./menu-order";
import { priceRangeLabel, sellableVariants } from "@/lib/menu-options";
import { OptionPickerDialog } from "@/components/pos/option-picker-dialog";

type MenuItemCardProps = {
  item: BuilderMenuItem;
  primaryColor: string;
  preset: string;
  radiusStyle: string;
  showPrices: boolean;
  /** Layout ringkas satu baris (variant list) vs kartu bergambar (grid/grouped). */
  dense?: boolean;
};

// Kartu item menu - display-only (Fase 1, tanpa CTA per item). Badge "Habis"
// bila is_available=false. Mirror gaya resource-card. Lihat
// docs/landing-menu-section-spec.md.
export function MenuItemCard({
  item,
  primaryColor,
  preset,
  radiusStyle,
  showPrices,
  dense = false,
}: MenuItemCardProps) {
  const tone = getLandingPresetTone(preset);
  const soldOut = !item.is_available;
  // Klik kartu → detail menu. Ordering aktif: lewat provider (bisa tambah ke
  // keranjang). Katalog tanpa order online: dialog lihat-saja di kartu ini.
  const cart = useMenuCart();
  const [viewOnly, setViewOnly] = useState(false);
  const openDetail = () => (cart?.active ? cart.openDetail(item) : setViewOnly(true));
  const clickable = {
    role: "button" as const,
    tabIndex: 0,
    onClick: openDetail,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openDetail();
      }
    },
  };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const detailDialog = viewOnly ? (
    <OptionPickerDialog
      target={{
        id: item.id,
        name: item.name,
        price: Number(item.price || 0),
        groups: item.option_groups || [],
        variants: sellableVariants(item.variants).map((v) => ({ id: v.id, name: v.name, price: v.price })),
        imageUrl: item.image_url,
        description: item.description,
        readOnly: true,
      }}
      onClose={() => setViewOnly(false)}
      onConfirm={() => setViewOnly(false)}
    />
  ) : null;
  const radiusClass =
    radiusStyle === "square" ? "rounded-[0.9rem]" : radiusStyle === "soft" ? "rounded-[1.4rem]" : "rounded-[1.2rem]";

  const price = showPrices ? (
    <span
      className={cn("text-base font-semibold tracking-normal", soldOut && "opacity-60")}
      style={{ color: primaryColor }}
    >
      {priceRangeLabel(Number(item.price || 0), item.variants)}
    </span>
  ) : null;

  const soldOutBadge = soldOut ? (
    <span className="inline-flex items-center rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-white">
      Habis
    </span>
  ) : null;

  if (dense) {
    return (
      <Card
        {...clickable}
        className={cn("flex cursor-pointer items-center gap-4 border p-3 backdrop-blur", tone.card, radiusClass, soldOut && "opacity-80")}
      >
        {detailDialog}
        <MenuThumb item={item} className="h-16 w-16 shrink-0" radiusClass={radiusClass} soldOut={soldOut} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h4 className={cn("truncate text-sm font-semibold", tone.title)}>{item.name}</h4>
            {soldOutBadge}
          </div>
          {item.description ? (
            <p className={cn("mt-0.5 line-clamp-1 text-xs leading-5", tone.body)}>{item.description}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5 pl-2">
          {price}
          <div onClick={stop} onKeyDown={stop}>
            <MenuQtyStepper item={item} />
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card
      {...clickable}
      className={cn("flex h-full cursor-pointer flex-col overflow-hidden border p-0 backdrop-blur", tone.card, radiusClass, soldOut && "opacity-85")}
    >
      {detailDialog}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-white/5 sm:aspect-[4/3]">
        <MenuThumb item={item} fill radiusClass="" soldOut={soldOut} />
        {soldOut ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/45">
            <span className="rounded-full bg-black/70 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white">
              Habis
            </span>
          </div>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <h4 className={cn("line-clamp-2 text-sm font-semibold leading-tight", tone.title)}>{item.name}</h4>
        {item.description ? (
          <p className={cn("mt-1 line-clamp-1 text-xs leading-5 sm:mt-1.5 sm:line-clamp-2", tone.body)}>{item.description}</p>
        ) : null}
        {/* Kartu grid sempit di mobile (2 kolom) → harga di atas, aksi lebar
            penuh di bawah agar tombol "Tambah"/stepper rapi & tak terpotong. */}
        <div className="mt-auto flex flex-col gap-2 pt-2.5 sm:gap-2.5 sm:pt-3">
          {price}
          <div onClick={stop} onKeyDown={stop}>
            <MenuQtyStepper item={item} block />
          </div>
        </div>
      </div>
    </Card>
  );
}

function MenuThumb({
  item,
  className,
  radiusClass,
  fill = false,
  soldOut,
}: {
  item: BuilderMenuItem;
  className?: string;
  radiusClass: string;
  fill?: boolean;
  soldOut: boolean;
}) {
  const initial = (item.name || "?").trim().charAt(0).toUpperCase();
  if (item.image_url) {
    return (
      <div
        className={cn(
          "relative overflow-hidden",
          radiusClass,
          // <Image fill> keluar dari flow → wrapper wajib punya ukuran.
          // Mode fill: isi penuh parent aspect box; selain itu pakai className.
          fill ? "absolute inset-0" : className,
        )}
      >
        <Image
          src={item.image_url}
          alt={item.name}
          fill
          sizes={fill ? "(min-width: 768px) 33vw, 100vw" : "64px"}
          placeholder="blur"
          blurDataURL={BLUR_DATA_URL}
          className={cn("object-cover object-center", soldOut && "grayscale")}
        />
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex items-center justify-center bg-slate-100 text-lg font-black text-slate-400 dark:bg-white/5 dark:text-white/40",
        radiusClass,
        fill ? "absolute inset-0" : className,
      )}
    >
      {initial}
    </div>
  );
}
