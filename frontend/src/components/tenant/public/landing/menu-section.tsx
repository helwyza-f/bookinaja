"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { type BuilderMenuItem } from "@/lib/page-builder";
import { cn } from "@/lib/utils";
import { MenuItemCard } from "./menu-item-card";

type MenuSectionBodyProps = {
  items: BuilderMenuItem[];
  variant: string; // grouped | list | grid
  showUnavailable: boolean;
  showPrices: boolean;
  orderHint: string; // "none" | "app" | "catalog" | "table_off"
  /** Label meja bila datang dari scan QR (untuk banner "table_off"). */
  tableLabel?: string | null;
  /** Halaman tanpa navbar (QR meja): chip menempel di top-0 & gaya normal. */
  standalone?: boolean;
  /** Teks notice katalog-saja (editable via Page Builder; default adaptif). */
  catalogNoticeText?: string;
  primaryColor: string;
  preset: string;
  radiusStyle: string;
  previewMode: "desktop" | "mobile";
  themeVisuals: {
    eyebrowClass: string;
    bodyClass: string;
    emptyStateClass: string;
    secondaryButtonClass: string;
  };
};

// Body section menu F&B (display-only, Fase 1). Variant:
//  - grouped: item dikelompokkan per kategori (chip filter + heading)
//  - list: satu kolom rapat
//  - grid: kartu seragam
// Lihat docs/landing-menu-section-spec.md §3.
export function MenuSectionBody({
  items,
  variant,
  showUnavailable,
  showPrices,
  orderHint,
  tableLabel,
  standalone = false,
  catalogNoticeText,
  primaryColor,
  preset,
  radiusStyle,
  previewMode,
  themeVisuals,
}: MenuSectionBodyProps) {
  // Item Habis: disembunyikan bila show_unavailable=false, selain itu tampil
  // dengan badge Habis.
  const visibleItems = useMemo(
    () => (showUnavailable ? items : items.filter((i) => i.is_available)),
    [items, showUnavailable],
  );

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const item of visibleItems) {
      const label = String(item.category || "").trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      ordered.push(label);
    }
    return ordered;
  }, [visibleItems]);

  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  // Auto-scroll ke item pertama saat ganti filter (biar tak "nyangkut" di
  // posisi scroll sebelumnya). Skip render awal.
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [activeCategory]);
  const isGrouped = variant === "grouped";
  const isList = variant === "list";
  const showCategoryChips = isGrouped && categories.length > 1;

  const filtered = useMemo(() => {
    if (!activeCategory) return visibleItems;
    return visibleItems.filter(
      (i) => String(i.category || "").trim().toLowerCase() === activeCategory.toLowerCase(),
    );
  }, [visibleItems, activeCategory]);

  // Banner ajakan mode-aware (dikendalikan orderHint dari renderer):
  //  • "app"     → tenant menerima order: ajak pesan lewat app / scan QR meja.
  //  • "catalog" → mode katalog-saja (etalase): banner NETRAL, tanpa ajakan
  //                pesan online yang menyesatkan (order online belum aktif).
  //  • "none"    → ordering web aktif, keranjang menggantikan banner.
  // Datang dari scan QR meja tapi order online sedang nonaktif → sadar-meja.
  const tableName = tableLabel?.trim() || "";
  const bannerCopy =
    orderHint === "app"
      ? "Pratinjau: di halaman asli customer bisa pesan langsung dari sini, lewat app Bookinaja, atau scan QR di meja."
      : orderHint === "table_off"
        ? `${tableName ? `${tableName}: ` : ""}pemesanan online dari HP sedang nonaktif. Silakan pesan langsung ke pelayan atau kasir.`
        : orderHint === "catalog"
          ? (catalogNoticeText?.trim() ||
            "Katalog kami. Untuk memesan, silakan kunjungi atau hubungi kami.")
          : null;
  const orderBanner = bannerCopy ? (
    <div
      className={cn(
        "mb-6 flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm",
        themeVisuals.emptyStateClass,
      )}
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white"
        style={{ backgroundColor: primaryColor }}
        aria-hidden
      >
        🍽️
      </span>
      <span className={themeVisuals.bodyClass}>{bannerCopy}</span>
    </div>
  ) : null;

  if (!visibleItems.length) {
    return (
      <div className="w-full">
        {orderBanner}
        <div className={cn("col-span-full p-8 text-center text-sm", themeVisuals.emptyStateClass, "border rounded-2xl")}>
          Menu belum tersedia. Tambahkan menu agar tampil di landing.
        </div>
      </div>
    );
  }

  const cardGrid = (list: BuilderMenuItem[]) => (
    <div
      className={cn(
        "grid w-full items-stretch gap-4",
        previewMode === "desktop" ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4" : "grid-cols-2",
      )}
    >
      {list.map((item) => (
        <MenuItemCard
          key={item.id}
          item={item}
          primaryColor={primaryColor}
          preset={preset}
          radiusStyle={radiusStyle}
          showPrices={showPrices}
        />
      ))}
    </div>
  );

  const cardList = (list: BuilderMenuItem[]) => (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      {list.map((item) => (
        <MenuItemCard
          key={item.id}
          item={item}
          primaryColor={primaryColor}
          preset={preset}
          radiusStyle={radiusStyle}
          showPrices={showPrices}
          dense
        />
      ))}
    </div>
  );

  const renderItems = (list: BuilderMenuItem[]) => (isList ? cardList(list) : cardGrid(list));

  // Grouped (tanpa filter aktif): tampilkan heading per kategori berurutan.
  if (isGrouped && !activeCategory && categories.length > 0) {
    const uncategorized = filtered.filter((i) => !String(i.category || "").trim());
    return (
      <div className="w-full space-y-10">
        {orderBanner}
        {showCategoryChips ? (
          <CategoryChips
            categories={categories}
            active={activeCategory}
            onSelect={setActiveCategory}
            primaryColor={primaryColor}
            secondaryButtonClass={themeVisuals.secondaryButtonClass}
            standalone={standalone}
          />
        ) : null}
        {categories.map((cat) => {
          const group = filtered.filter(
            (i) => String(i.category || "").trim().toLowerCase() === cat.toLowerCase(),
          );
          if (!group.length) return null;
          return (
            <div key={cat} className="space-y-4">
              <div className={themeVisuals.eyebrowClass}>{cat}</div>
              {renderItems(group)}
            </div>
          );
        })}
        {uncategorized.length ? (
          <div className="space-y-4">
            <div className={themeVisuals.eyebrowClass}>Lainnya</div>
            {renderItems(uncategorized)}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    // Chips jadi anak langsung container tinggi ini (bukan wrapper pendek) agar
    // position:sticky punya ruang jalan saat scroll. Jarak ke item lewat mt di
    // pembungkus item, bukan mb pada chips.
    <div className="w-full">
      {orderBanner}
      {showCategoryChips ? (
        <CategoryChips
          categories={categories}
          active={activeCategory}
          onSelect={setActiveCategory}
          primaryColor={primaryColor}
          secondaryButtonClass={themeVisuals.secondaryButtonClass}
          standalone={standalone}
        />
      ) : null}
      <div
        ref={resultsRef}
        className={cn(
          showCategoryChips && "mt-4 md:mt-6",
          // Sisakan ruang utk navbar + chip sticky saat auto-scroll ke atas.
          standalone ? "scroll-mt-[72px] md:scroll-mt-0" : "scroll-mt-[140px] md:scroll-mt-0",
        )}
      >
        {filtered.length ? renderItems(filtered) : (
          <p className={cn("py-10 text-center text-sm", themeVisuals.bodyClass)}>
            Belum ada menu di kategori ini.
          </p>
        )}
      </div>
    </div>
  );
}

function CategoryChips({
  categories,
  active,
  onSelect,
  primaryColor,
  secondaryButtonClass,
  standalone = false,
}: {
  standalone?: boolean;
  categories: string[];
  active: string | null;
  onSelect: (value: string | null) => void;
  primaryColor: string;
  secondaryButtonClass: string;
}) {
  return (
    // Sticky kategori saat scroll di mobile - pola sama dgn katalog layanan
    // (resource). Nempel di bawah navbar (top-[82px]); desktop tetap wrap/center.
    <div className={cn("-mx-6 flex snap-x gap-2 overflow-x-auto px-6 [scrollbar-width:none] max-md:sticky max-md:z-30", standalone ? "max-md:top-0" : "max-md:top-[82px]", " max-md:scroll-pl-6 max-md:border-b max-md:border-black/10 max-md:bg-white/80 max-md:py-3 max-md:pl-7 max-md:backdrop-blur-md max-md:dark:border-white/10 max-md:dark:bg-neutral-900/80 md:mx-0 md:flex-wrap md:justify-center md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden")}>
      {[null, ...categories].map((cat) => {
        const isActive = (cat === null && active === null) || (cat !== null && active === cat);
        return (
          <button
            key={cat ?? "__all__"}
            type="button"
            onClick={() => onSelect(cat)}
            className={cn(
              "shrink-0 snap-start whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold transition-colors",
              // Landing ikut gaya tema; halaman QR meja pakai gaya normal (spt kasir).
              standalone ? "text-sm font-semibold" : "uppercase italic tracking-wide",
              isActive ? "text-white" : secondaryButtonClass,
            )}
            style={isActive ? { backgroundColor: primaryColor } : undefined}
          >
            {cat ?? "Semua"}
          </button>
        );
      })}
    </div>
  );
}
