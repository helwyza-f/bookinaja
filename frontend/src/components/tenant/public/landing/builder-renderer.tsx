"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TenantNavbar } from "./navbar";
import { TenantHero } from "./hero";
import { HeroBanner } from "./hero-banner";
import { GallerySection } from "./gallery-section";
import { GalleryStaticImages } from "./gallery-static";
import { TenantFooter } from "./footer";
import { CatalogPackages } from "./catalog-packages";
import { ResourceCard } from "./resource-card";
import { MenuSectionBody } from "./menu-section";
import { MenuOrderProvider, type MenuOrderingConfig } from "./menu-order";
import { ActivePricingBanner } from "./active-pricing-banner";
import { ActiveBogoBadge } from "./active-bogo-badge";
import { getLandingPresetTone } from "./theme-preset";
import { catalogLabels, isFnbCategory, offersSelfOrder } from "@/lib/category-taxonomy";
import { cn } from "@/lib/utils";
import {
  isDefaultCatalogText,
  type BookingFormConfig,
  type BuilderMenuItem,
  type BuilderProfile,
  type BuilderResource,
  type BuilderResourceItem,
  type BuilderSection,
  type LandingPageConfig,
  type LandingThemeConfig,
  appModeFromConfig,
  enrichBuilderProfile,
  normalizeBookingFormConfig,
  normalizePageBuilderConfig,
  normalizeThemeConfig,
} from "@/lib/page-builder";

type BuilderRendererProps = {
  profile: BuilderProfile;
  resources: BuilderResource[];
  /** Item menu F&B untuk section "menu" (mode-aware). Kosong bila landing tak
   *  memuat section menu / tenant bukan F&B. Lihat docs/landing-menu-section-spec.md. */
  menuItems?: BuilderMenuItem[];
  /** Order web (Fase 2). Bila enabled, section menu memunculkan stepper qty +
   *  keranjang. Hanya di landing publik nyata (bukan pratinjau editor). */
  menuOrdering?: MenuOrderingConfig | null;
  /** Tenant menerima order online (fnb_published). Membedakan landing pos mode
   *  KATALOG-SAJA (etalase, is_published) dari mode BISA-ORDER: banner ajakan
   *  "pesan/scan QR" hanya relevan bila menerima order. */
  acceptsOrders?: boolean;
  /** Customer datang lewat scan QR meja (?table=). Dipakai agar, saat tenant
   *  TIDAK menerima order online (fnb OFF), banner menu bisa sadar-meja
   *  ("Meja X - pemesanan online nonaktif") alih-alih katalog generik. */
  scannedFromTable?: boolean;
  /** Label meja hasil resolve token (mis. "Meja 3"); kosong = tak diketahui. */
  tableLabel?: string | null;
  pageConfig?: LandingPageConfig | null;
  themeConfig?: LandingThemeConfig | null;
  bookingFormConfig?: BookingFormConfig | null;
  previewMode?: "desktop" | "mobile";
  isEditorPreview?: boolean;
  /** Pratinjau owner (app ?preview=1): tandai slot kosong dengan label lokasi.
   *  Tidak pernah aktif untuk customer. Terpisah dari isEditorPreview agar
   *  booking tetap interaktif di pratinjau. */
  showFieldHints?: boolean;
  embedded?: boolean;
};

export function LandingBuilderRenderer({
  profile,
  resources,
  menuItems = [],
  menuOrdering = null,
  acceptsOrders = false,
  scannedFromTable = false,
  tableLabel = null,
  pageConfig,
  themeConfig,
  bookingFormConfig,
  previewMode = "desktop",
  isEditorPreview = false,
  showFieldHints = false,
  embedded = false,
}: BuilderRendererProps) {
  // Pratinjau owner: baca ?focus=<field>, lalu scroll + sorot elemen
  // bertanda data-field itu. Aman untuk customer (hanya jalan bila showFieldHints).
  useEffect(() => {
    if (!showFieldHints || typeof window === "undefined") return;
    const focus = new URLSearchParams(window.location.search).get("focus");
    if (!focus) return;
    let cancelled = false;
    // Tunggu render + gambar ter-layout dulu sebelum scroll.
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      // Beberapa field punya varian mobile & desktop (mis. features/tagline)
      // dengan salah satunya disembunyikan (display:none). Pilih yang benar-benar
      // terlihat agar frame sorot tidak jatuh ke elemen tersembunyi (nol ukuran).
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(`[data-field="${CSS.escape(focus)}"]`),
      );
      const el =
        candidates.find((c) => c.offsetParent !== null && c.getClientRects().length > 0) ||
        candidates[0];
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const prev = el.style.cssText;
      el.style.outline = "3px solid #2563eb";
      el.style.outlineOffset = "4px";
      el.style.borderRadius = "10px";
      el.style.transition = "outline-color 0.4s ease";
      window.setTimeout(() => {
        if (!cancelled) el.style.cssText = prev;
      }, 2600);
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showFieldHints]);

  const normalizedProfile = enrichBuilderProfile(profile);
  // app_mode disimpan backend di dalam booking_form_config (key app_mode). Dipakai
  // untuk compose blok commerce mode-aware (catalog vs menu).
  const appMode = appModeFromConfig(bookingFormConfig as { app_mode?: unknown } | null);
  const page = normalizePageBuilderConfig(pageConfig, appMode);
  const theme = normalizeThemeConfig(themeConfig, normalizedProfile.primary_color);
  const bookingForm = normalizeBookingFormConfig(bookingFormConfig);
  const content = {
    banner: normalizedProfile.banner_url || "",
    tagline: normalizedProfile.tagline || "Booking online yang lebih cepat dan jelas.",
    description:
      normalizedProfile.about_us ||
      `Selamat datang di ${normalizedProfile.name || "bisnis kami"}.`,
    features: normalizedProfile.features?.length
      ? normalizedProfile.features
      : ["Fleksibel", "Cepat", "Bisa diubah tenant"],
  };
  const surfaceClass = getPreviewSurfaceClass(theme);
  const previewFontStyle = getPreviewFontStyle(theme.font_style);
  const themeVisuals = getThemeVisuals(theme);
  const leadingSection = page.sections.find((section) => section.enabled);
  const hasLeadingHero = leadingSection?.type === "hero";
  const navigableSections = page.sections.filter((section) =>
    isSectionNavigable({
      section,
      profile: normalizedProfile,
      resources,
      menuItems,
    }),
  );

  const getBestPrice = (resource: BuilderResource) => {
    if (typeof resource.starting_price === "number" && resource.starting_price > 0) {
      return {
        value: Number(resource.starting_price),
        unit: resource.starting_price_unit === "hour" ? "jam" : "sesi",
      };
    }
    const mains = resource.items?.filter(
      (item: BuilderResourceItem) => item.item_type === "main_option" || item.item_type === "main",
    );
    if (!mains?.length) return null;
    const lowest = mains.reduce((prev: BuilderResourceItem, curr: BuilderResourceItem) =>
      prev.price < curr.price ? prev : curr,
    );
    return {
      value: Number(lowest.price),
      unit: lowest.price_unit === "hour" ? "jam" : "sesi",
    };
  };

  const containerClass = embedded
    // overflow-x-clip (bukan overflow-hidden) agar scroll horizontal tetap
    // tercegah tanpa membuat scroll-container yang mematahkan position:sticky
    // pada filter chip katalog.
    ? "w-full overflow-x-clip bg-white dark:bg-[#050505]"
    : previewMode === "mobile"
      ? "mx-auto w-[390px] overflow-hidden rounded-[2.5rem] border border-slate-200 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.18)] dark:border-white/10 dark:bg-[#050505]"
      : "w-full overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#050505]";

  return (
    <div className={cn(containerClass, previewFontStyle.className)} style={previewFontStyle.style}>
      <div className={cn("relative min-h-full", surfaceClass)}>
        <TenantNavbar
          profile={normalizedProfile}
          previewMode={previewMode}
          embedded={embedded}
          enableCustomerContext={!isEditorPreview}
          sections={navigableSections}
          landingTheme={{
            primary: theme.primary_color,
            accent: theme.accent_color,
            preset: theme.preset,
            radiusStyle: theme.radius_style,
          }}
        />
        <main
          className={
            !hasLeadingHero
              ? previewMode === "mobile"
                ? embedded
                  ? "pt-24"
                  : "pt-20"
                : "pt-32 md:pt-40"
              : ""
          }
        >
          {(() => {
            const enabled = page.sections.filter((section) => {
              if (!section.enabled) return false;
              // Section menu/produk hanya tayang publik bila menu_public (default true).
              if (section.type === "menu" && normalizedProfile.menu_public === false) return false;
              return true;
            });
            const nodes: React.ReactNode[] = enabled.map((section) =>
              renderSection({
                section,
                profile: normalizedProfile,
                resources,
                menuItems,
                menuOrdering,
                acceptsOrders,
                scannedFromTable,
                tableLabel,
                theme,
                themeVisuals,
                content,
                bookingForm,
                getBestPrice,
                previewMode,
                showFieldHints,
                // Section kosong (menu/testimoni tanpa isi) hanya ditampilkan di
                // editor/pratinjau owner - pelanggan tak melihat placeholder.
                showEmpty: isEditorPreview || showFieldHints,
              }),
            );
            // Banner aturan harga aktif: sekali, mode-aware (booking-only, kasir-only,
            // booking+kasir). Ditaruh setelah hero (bila ada) agar tak menutup hero.
            if (!isEditorPreview && normalizedProfile.id) {
              const insertAt = enabled[0]?.type === "hero" ? 1 : 0;
              nodes.splice(
                insertAt,
                0,
                <div
                  key="__active_pricing_banner"
                  className="mx-auto w-full max-w-6xl px-6 pt-6 md:px-8"
                >
                  <ActivePricingBanner
                    tenantId={normalizedProfile.id}
                    primaryColor={theme.primary_color}
                  />
                  <ActiveBogoBadge
                    tenantId={normalizedProfile.id}
                    className="mt-3"
                  />
                </div>,
              );
            }
            return nodes;
          })()}
        </main>
        {previewMode === "mobile" && bookingForm.sticky_mobile_cta ? (
          <MobileStickyBookingBar
            primaryColor={theme.primary_color}
            label={bookingForm.cta_button_label}
            isEditorPreview={isEditorPreview}
          />
        ) : null}
        <TenantFooter
          profile={normalizedProfile}
          primaryColor={theme.primary_color}
          accentColor={theme.accent_color}
          preset={theme.preset}
          radiusStyle={theme.radius_style}
          showFieldHints={showFieldHints}
        />
      </div>
    </div>
  );
}

function renderSection({
  section,
  profile,
  resources,
  menuItems,
  menuOrdering,
  acceptsOrders,
  scannedFromTable,
  tableLabel,
  theme,
  themeVisuals,
  content,
  bookingForm,
  getBestPrice,
  previewMode,
  showFieldHints,
  showEmpty = false,
}: {
  section: BuilderSection;
  profile: BuilderProfile;
  resources: BuilderResource[];
  menuItems: BuilderMenuItem[];
  menuOrdering: MenuOrderingConfig | null;
  acceptsOrders: boolean;
  scannedFromTable: boolean;
  tableLabel: string | null;
  theme: LandingThemeConfig;
  themeVisuals: ReturnType<typeof getThemeVisuals>;
  content: { banner: string; tagline: string; description: string; features: string[] };
  bookingForm: BookingFormConfig;
  getBestPrice: (resource: BuilderResource) => { value: number; unit: string } | null;
  previewMode: "desktop" | "mobile";
  showFieldHints: boolean;
  showEmpty?: boolean;
}) {
  const sectionVariant = section.variant || "";
  const testimonials = readObjectArray(section.props?.items);
  const faqs = readObjectArray(section.props?.items);
  switch (section.type) {
    case "hero": {
      if (sectionVariant === "banner") {
        return (
          <div key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type}>
            <HeroBanner
              name={profile.name}
              tagline={String(section.props?.tagline || content.tagline)}
              banner={content.banner}
              address={profile.address}
              hours={profile.open_time && profile.close_time ? `Buka ${profile.open_time}-${profile.close_time}` : undefined}
              primaryColor={theme.primary_color}
            />
          </div>
        );
      }
      // Bisnis katalog-only (non-F&B & tak bisa self-order: bengkel/cuci/retail):
      // default badge & CTA jangan booking-sentris. Tetap bisa di-override tenant.
      const heroCat = profile.business_category;
      const isCatalogOnly = !isFnbCategory(heroCat) && !offersSelfOrder(heroCat);
      const heroSlogan = isCatalogOnly
        ? profile.slogan || "Katalog & Layanan"
        : profile.slogan;
      const heroCta =
        bookingForm.cta_button_label &&
        bookingForm.cta_button_label !== "Cek Ketersediaan"
          ? bookingForm.cta_button_label
          : isCatalogOnly
            ? "Lihat Katalog"
            : bookingForm.cta_button_label;
      return (
        <div key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type}>
          <TenantHero
            profile={{ ...profile, slogan: heroSlogan }}
            content={{
              ...content,
              tagline: String(section.props?.tagline || content.tagline),
              description: String(section.props?.description || content.description),
              ctaLabel: heroCta,
            }}
            theme={{
              primary: theme.primary_color,
              preset: theme.preset,
              accent: theme.accent_color,
              radiusStyle: theme.radius_style,
            }}
            variant={sectionVariant as "immersive" | "split" | "compact"}
          />
        </div>
      );
    }
    case "highlights":
      return (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="relative z-10 -mt-1 px-6 py-12 md:px-8 md:py-18">
          <div className="mx-auto max-w-6xl">
            <div className="mb-8 space-y-3 md:mb-10">
              <div className="flex items-center gap-3">
                <div className="h-1.5 w-10 rounded-full" style={themeVisuals.accentBarStyle} />
                <span className={themeVisuals.eyebrowClass}>
                  {String(section.props?.title || "Kenapa orang pilih tempat ini")}
                </span>
              </div>
              <p className={cn("max-w-2xl text-sm leading-7", themeVisuals.bodyClass)}>
                {String(
                  section.props?.description ||
                    "Informasi yang penting buat customer dibikin singkat, jadi orang cepat paham apa yang menarik dari tempat ini.",
                )}
              </p>
            </div>
            {sectionVariant === "grid" ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {content.features.map((feature, index) => (
                  <Card
                    key={`${feature}-${index}`}
                    className={cn(themeVisuals.cardClass, "p-5 md:p-6")}
                  >
                    <div
                      className="mb-4 h-10 w-10 rounded-2xl border border-white/10"
                      style={{
                        backgroundColor: `${theme.primary_color}22`,
                        color: theme.primary_color,
                      }}
                    >
                      <div className="flex h-full w-full items-center justify-center text-sm font-black">
                        {String(index + 1).padStart(2, "0")}
                      </div>
                    </div>
                    <div className={cn("text-[10px] font-black uppercase tracking-[0.22em]", themeVisuals.eyebrowClass)}>
                      Highlight
                    </div>
                    <div className={cn("mt-2 text-base font-semibold leading-7 md:text-lg", themeVisuals.titleClass)}>
                      {feature}
                    </div>
                  </Card>
                ))}
              </div>
            ) : sectionVariant === "spotlight" ? (
              <div className="grid gap-4 md:grid-cols-2">
                {content.features.map((feature, index) => (
                  <div
                    key={`${feature}-${index}`}
                    className={cn(themeVisuals.panelClass, "flex gap-4 p-5 md:p-6")}
                  >
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border text-sm font-black"
                      style={themeVisuals.numberBadgeStyle}
                    >
                      {String(index + 1).padStart(2, "0")}
                    </div>
                    <div className="space-y-2">
                      <div className={cn("text-[10px] font-black uppercase tracking-[0.22em]", themeVisuals.eyebrowClass)}>
                        Keunggulan
                      </div>
                      <div className={cn("text-lg font-semibold leading-8 md:text-xl", themeVisuals.titleClass)}>
                        {feature}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                {content.features.map((feature, index) => (
                  <div
                    key={`${feature}-${index}`}
                    className={cn(
                      "inline-flex items-center gap-3 rounded-full border px-4 py-3 text-sm font-semibold shadow-sm",
                      themeVisuals.cardClass,
                    )}
                  >
                    <div
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: theme.primary_color }}
                    />
                    <span className={themeVisuals.titleClass}>{feature}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      );
    case "catalog": {
      if (!resources.length && !showEmpty) return null;
      const catalogGrid = (items: BuilderResource[]) => (
        <CatalogGrid
          resources={items}
          primaryColor={theme.primary_color}
          accentColor={theme.accent_color}
          preset={theme.preset}
          radiusStyle={theme.radius_style}
          getBestPrice={getBestPrice}
          themeVisuals={themeVisuals}
          previewMode={previewMode}
        />
      );
      if (sectionVariant === "packages" && resources.length) {
        return (
          <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="pb-20 pt-10 md:pb-28 md:pt-14">
            {/* scroll-mt: judul tidak tertutup navbar saat dibuka lewat #catalog. */}
            <div id="catalog" className="mx-auto max-w-6xl scroll-mt-28 px-6 md:scroll-mt-36 md:px-8">
              <CatalogPackages
                resources={resources}
                title={isDefaultCatalogText("title", section) ? "Pilih paket" : String(section.props?.title)}
                description={isDefaultCatalogText("description", section) ? undefined : String(section.props?.description)}
                primaryColor={theme.primary_color}
                groupImages={section.props?.group_images as Record<string, string> | undefined}
                singleColumn={previewMode === "mobile"}
                renderResources={catalogGrid}
              />
            </div>
          </section>
        );
      }
      return (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="py-16 md:py-24">
          <div
            id="catalog"
            className={cn(
              "mx-auto px-6 md:px-8",
              previewMode === "desktop" ? "max-w-[1180px]" : "max-w-6xl",
            )}
          >
            <div className="mb-10 space-y-4 text-center">
              <h2 className={cn("text-4xl font-[1000] uppercase italic tracking-tighter md:text-6xl", themeVisuals.heroTitleClass)}>
                {String(section.props?.title || "Pilih Layanan")}
              </h2>
              <p className={cn("mx-auto max-w-2xl text-sm font-medium md:text-base", themeVisuals.bodyClass)}>
                {String(
                  section.props?.description ||
                    "Tampilkan resource, paket, atau unit yang paling relevan untuk customer.",
                )}
              </p>
            </div>
            <div
              className={cn(
                "w-full",
                sectionVariant === "list" ? "mx-auto flex max-w-4xl flex-col gap-4 md:gap-5" : "mx-auto max-w-[1180px]",
              )}
            >
              {resources.length ? (
                sectionVariant === "list" ? (
                  resources.map((resource) => {
                    const bestPrice = getBestPrice(resource);
                    const isTimed = String(resource.operating_mode || "timed").toLowerCase() === "timed";
                    const href = `/resources/${resource.id}`;
                    const summary =
                      resource.description ||
                      (isTimed
                        ? "Pilih jadwal & booking online."
                        : "Produk siap dibeli langsung.");
                    return (
                      <Link key={resource.id} href={href} className="block h-full">
                        <Card className={cn(themeVisuals.cardClass, "group h-full overflow-hidden p-4 transition-transform duration-300 hover:-translate-y-1 sm:p-5")}>
                          <div className="flex h-full flex-col gap-4 sm:flex-row sm:gap-6">
                            <div className={cn("overflow-hidden sm:w-44", themeVisuals.mediaClass)}>
                              {resource.image_url ? (
                                <div className="relative aspect-[4/3] h-full w-full">
                                  <Image
                                    src={resource.image_url}
                                    alt={resource.name}
                                    fill
                                    sizes="176px"
                                    className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
                                  />
                                </div>
                              ) : (
                                // Tanpa foto: placeholder berinisial (bukan kotak kosong).
                                <div
                                  className="flex aspect-[4/3] h-full w-full items-center justify-center"
                                  style={{
                                    background: `linear-gradient(135deg, ${theme.primary_color || "#2563eb"}1f, ${theme.primary_color || "#2563eb"}0a)`,
                                  }}
                                >
                                  <span
                                    className="text-3xl font-[1000] uppercase tracking-tight opacity-70"
                                    style={{ color: theme.primary_color || "#2563eb" }}
                                  >
                                    {resource.name
                                      .split(/\s+/)
                                      .filter(Boolean)
                                      .slice(0, 2)
                                      .map((w) => w[0])
                                      .join("")}
                                  </span>
                                </div>
                              )}
                            </div>
                            <div className="flex flex-1 flex-col justify-between gap-4">
                              <div>
                                <div className={cn("text-lg font-bold", themeVisuals.titleClass)}>{resource.name}</div>
                                <div className={cn("mt-2 text-sm leading-7", themeVisuals.bodyClass)}>
                                  {summary}
                                </div>
                              </div>
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className={cn("text-sm font-semibold", themeVisuals.mutedClass)}>
                                  {bestPrice ? (
                                    <>
                                      {isTimed ? "Mulai dari " : ""}
                                      <span className={themeVisuals.titleClass}>
                                        Rp {bestPrice.value.toLocaleString("id-ID")}
                                      </span>
                                      /{isTimed ? bestPrice.unit : bestPrice.unit === "sesi" ? "pcs" : bestPrice.unit}
                                    </>
                                  ) : (
                                    isTimed ? "Harga tampil saat item utama tersedia" : "Harga tampil saat produk utama tersedia"
                                  )}
                                </div>
                                <Button asChild className={themeVisuals.primaryButtonClass} style={themeVisuals.primaryButtonStyle}>
                                  <span>Pilih</span>
                                </Button>
                              </div>
                            </div>
                          </div>
                        </Card>
                      </Link>
                    );
                  })
                ) : (
                  catalogGrid(resources)
                )
              ) : (
                <Card className={cn(themeVisuals.emptyStateClass, "col-span-full p-8 text-center text-sm")}>
                  Belum ada layanan yang bisa dibooking. Tambahkan resource agar katalog tampil di landing.
                </Card>
              )}
            </div>
          </div>
        </section>
      );
    }
    case "menu": {
      if (!menuItems.length && !showEmpty) return null;
      // Default adaptif jenis bisnis: F&B → "Menu/Pilih menu favoritmu";
      // non-F&B (bengkel/cuci/retail) → "Katalog/Produk". Tetap bisa di-override
      // lewat section.props di Page Builder.
      const menuLabels = catalogLabels(profile.business_category);
      const menuTitleDefault = menuLabels.title; // "Menu" | "Katalog"
      const menuDescDefault = menuLabels.isFnb
        ? "Pilih menu favoritmu."
        : `Lihat ${menuLabels.noun} & layanan kami.`;
      // Teks notice katalog-saja (editable; default adaptif).
      const catalogNoticeDefault = menuLabels.isFnb
        ? "Katalog menu kami. Untuk memesan, silakan datang langsung ke tempat kami."
        : "Katalog produk kami. Untuk membeli, silakan kunjungi atau hubungi kami.";
      const catalogNoticeText = String(section.props?.catalog_notice || catalogNoticeDefault);
      // Perlakukan string legacy default ("Menu"/"Pilih menu favoritmu.") sebagai
      // BELUM di-set → pakai default adaptif. Tenant F&B tak terdampak (default
      // adaptifnya memang "Menu"). Sumber baked bisa dari config lama/komposisi.
      const rawMenuTitle = String(section.props?.title || "").trim();
      const menuTitle = !rawMenuTitle || rawMenuTitle === "Menu" ? menuTitleDefault : rawMenuTitle;
      const rawMenuDesc = String(section.props?.description || "").trim();
      const menuDesc =
        !rawMenuDesc || rawMenuDesc === "Pilih menu favoritmu." ? menuDescDefault : rawMenuDesc;
      return (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="py-16 md:py-24">
          <div
            id="catalog"
            className={cn(
              "mx-auto px-6 md:px-8",
              previewMode === "desktop" ? "max-w-[1180px]" : "max-w-6xl",
            )}
          >
            <div className="mb-10 space-y-4 text-center">
              <h2 className={cn("text-4xl font-[1000] uppercase italic tracking-tighter md:text-6xl", themeVisuals.heroTitleClass)}>
                {menuTitle}
              </h2>
              <p className={cn("mx-auto max-w-2xl text-sm font-medium md:text-base", themeVisuals.bodyClass)}>
                {menuDesc}
              </p>
            </div>
            <div className="mx-auto w-full max-w-[1180px]">
              {(() => {
                const body = (
                  <MenuSectionBody
                    items={menuItems}
                    variant={sectionVariant || "grouped"}
                    showUnavailable={section.props?.show_unavailable !== false}
                    showPrices={section.props?.show_prices !== false}
                    // Banner ajakan mode-aware:
                    //  • ordering aktif → "none" (keranjang menggantikan banner)
                    //  • datang dari scan QR meja tapi ordering OFF → "table_off"
                    //    (sadar-meja: customer di meja tahu order online nonaktif)
                    //  • tenant TIDAK menerima order (katalog-saja) → "catalog"
                    //    (banner netral, tanpa ajakan pesan/scan QR yang menyesatkan)
                    //  • selainnya (pratinjau tenant bisa-order) → order_hint tenant / "app"
                    orderHint={
                      menuOrdering?.enabled
                        ? "none"
                        : scannedFromTable
                          ? "table_off"
                          : acceptsOrders
                            ? String(section.props?.order_hint || "app")
                            : "catalog"
                    }
                    tableLabel={tableLabel}
                    catalogNoticeText={catalogNoticeText}
                    primaryColor={theme.primary_color}
                    preset={theme.preset}
                    radiusStyle={theme.radius_style}
                    previewMode={previewMode}
                    themeVisuals={{
                      eyebrowClass: themeVisuals.eyebrowClass,
                      bodyClass: themeVisuals.bodyClass,
                      emptyStateClass: themeVisuals.emptyStateClass,
                      secondaryButtonClass: themeVisuals.secondaryButtonClass,
                    }}
                  />
                );
                return menuOrdering?.enabled ? (
                  <MenuOrderProvider config={menuOrdering} primaryColor={theme.primary_color}>
                    {body}
                  </MenuOrderProvider>
                ) : (
                  body
                );
              })()}
            </div>
          </div>
        </section>
      );
    }
    case "gallery":
      const galleryImages = (profile.gallery || []).filter((image) => Boolean(image?.trim()));
      // Pratinjau owner: galeri kosong tetap dirender sebagai slot hantu
      // ber-data-field, jadi "Lihat di halaman" punya target & owner tahu di
      // mana foto akan tampil. Tak pernah tampil ke customer (galeri kosong
      // hilang seperti biasa saat showFieldHints=false).
      if (galleryImages.length === 0 && showFieldHints) {
        return (
          <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="px-6 py-16 md:px-8 md:py-24">
            <div className="mx-auto max-w-6xl">
              <div className="mb-8 text-center">
                <div className={themeVisuals.eyebrowClass}>{String(section.props?.eyebrow || "Visual Experience")}</div>
                <h3 className={cn("mt-3 text-3xl font-[1000] tracking-tight md:text-5xl", themeVisuals.heroTitleClass)}>
                  {String(section.props?.title || "Inside The Hub.")}
                </h3>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    title="Foto galeri akan muncul di sini"
                    className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 text-slate-400 dark:border-white/20 dark:text-white/40"
                  >
                    <ImageIcon className="h-7 w-7" />
                    <span className="text-[11px] font-semibold">Foto galeri kosong</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      }
      return sectionVariant === "grid" ? (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="px-6 py-16 md:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mb-8 text-center">
              <div className={themeVisuals.eyebrowClass}>
                {String(section.props?.eyebrow || "Visual Experience")}
              </div>
              <h3 className={cn("mt-3 text-3xl font-[1000] tracking-tight md:text-5xl", themeVisuals.heroTitleClass)}>
                {String(section.props?.title || "Inside The Hub.")}
              </h3>
              {String(section.props?.description || "").trim() ? (
                <p className={cn("mx-auto mt-3 max-w-2xl text-sm leading-7", themeVisuals.bodyClass)}>
                  {String(section.props?.description || "")}
                </p>
              ) : null}
            </div>
            <GalleryStaticImages
              images={galleryImages}
              cardClass={themeVisuals.cardClass}
              variant="grid"
            />
          </div>
        </section>
      ) : sectionVariant === "showcase" && galleryImages.length ? (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="px-6 py-16 md:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mb-8 text-center">
              <div className={themeVisuals.eyebrowClass}>
                {String(section.props?.eyebrow || "Visual Experience")}
              </div>
              <h3 className={cn("mt-3 text-3xl font-[1000] tracking-tight md:text-5xl", themeVisuals.heroTitleClass)}>
                {String(section.props?.title || "Inside The Hub.")}
              </h3>
              {String(section.props?.description || "").trim() ? (
                <p className={cn("mx-auto mt-3 max-w-2xl text-sm leading-7", themeVisuals.bodyClass)}>
                  {String(section.props?.description || "")}
                </p>
              ) : null}
            </div>
            <GalleryStaticImages
              images={galleryImages}
              cardClass={themeVisuals.cardClass}
              variant="showcase"
            />
          </div>
        </section>
      ) : (
        <div key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type}>
          <GallerySection
            images={profile.gallery || []}
            primaryColor={theme.primary_color}
            accentColor={theme.accent_color}
            preset={theme.preset}
            radiusStyle={theme.radius_style}
            eyebrow={String(section.props?.eyebrow || "Visual Experience")}
            title={String(section.props?.title || "Inside The Hub.")}
            description={String(section.props?.description || "")}
          />
        </div>
      );
    case "testimonials":
      if (!testimonials.some((t) => String(t?.quote || "").trim()) && !showEmpty) return null;
      return (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="px-6 py-16 md:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mb-8">
              <div className={themeVisuals.eyebrowClass}>
                {String(section.props?.eyebrow || section.label)}
              </div>
              <h3 className={cn("mt-3 text-3xl font-[1000] tracking-tight md:text-5xl", themeVisuals.heroTitleClass)}>
                {String(section.props?.title || "Kata pelanggan")}
              </h3>
            </div>
            {sectionVariant === "spotlight" ? (
              <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
                <Card className={cn(themeVisuals.panelClass, "p-6 md:p-8")}>
                  <div className={themeVisuals.eyebrowClass}>Pilihan editor</div>
                  <p className={cn("mt-4 text-lg leading-8 md:text-2xl md:leading-10", themeVisuals.strongBodyClass)}>
                    &quot;{String(testimonials[0]?.quote || "Belum ada kutipan.")}&quot;
                  </p>
                  <div className={cn("mt-6 text-sm font-black uppercase tracking-[0.24em]", themeVisuals.mutedClass)}>
                    {String(testimonials[0]?.name || "Customer")}
                  </div>
                </Card>
                <div className="grid gap-4">
                  {testimonials.slice(1).map((item, index) => (
                    <Card key={`${item.name || "testimonial"}-${index}`} className={cn(themeVisuals.cardClass, "p-5")}>
                      <p className={cn("text-sm leading-7", themeVisuals.bodyClass)}>
                        &quot;{String(item.quote || "Belum ada kutipan.")}&quot;
                      </p>
                      <div className={cn("mt-4 text-xs font-black uppercase tracking-[0.2em]", themeVisuals.eyebrowMutedClass)}>
                        {String(item.name || "Customer")}
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            ) : sectionVariant === "ticker" ? (
              <div className="space-y-4">
                {testimonials.map((item, index) => (
                  <Card key={`${item.name || "testimonial"}-${index}`} className={cn(themeVisuals.cardClass, "p-5 md:p-6")}>
                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <div className="min-w-0">
                        <div className={cn("text-lg font-bold md:text-xl", themeVisuals.titleClass)}>
                          {String(item.name || "Customer")}
                        </div>
                        <p className={cn("mt-2 text-sm leading-7 md:text-base", themeVisuals.bodyClass)}>
                          &quot;{String(item.quote || "Belum ada kutipan.")}&quot;
                        </p>
                      </div>
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center text-sm font-black"
                        style={themeVisuals.numberBadgeStyle}
                      >
                        {String(index + 1).padStart(2, "0")}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {testimonials.map((item, index) => (
                  <Card key={`${item.name || "testimonial"}-${index}`} className={cn(themeVisuals.cardClass, "p-5")}>
                    <p className={cn("text-sm leading-7", themeVisuals.bodyClass)}>
                      &quot;{String(item.quote || "Belum ada kutipan.")}&quot;
                    </p>
                    <div className={cn("mt-4 text-xs font-black uppercase tracking-[0.2em]", themeVisuals.eyebrowMutedClass)}>
                      {String(item.name || "Customer")}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </section>
      );
    case "faq":
      if (!faqs.some((f) => String(f?.question || "").trim()) && !showEmpty) return null;
      return (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="px-6 py-16 md:px-8 md:py-24">
          <div className="mx-auto max-w-5xl">
            <div className="mb-8">
              <div className={themeVisuals.eyebrowClass}>
                {String(section.props?.eyebrow || section.label)}
              </div>
              <h3 className={cn("mt-3 text-3xl font-[1000] tracking-tight md:text-5xl", themeVisuals.heroTitleClass)}>
                {String(section.props?.title || "Pertanyaan yang sering muncul")}
              </h3>
            </div>
            {sectionVariant === "cards" ? (
              <div className="grid gap-4 md:grid-cols-2">
                {faqs.map((item, index) => (
                  <Card key={`${item.question || "faq"}-${index}`} className={cn(themeVisuals.cardClass, "p-5")}>
                    <div className={cn("text-base font-bold", themeVisuals.titleClass)}>
                      {String(item.question || "Pertanyaan")}
                    </div>
                    <div className={cn("mt-2 text-sm leading-7", themeVisuals.bodyClass)}>
                      {String(item.answer || "Jawaban akan ditampilkan di sini.")}
                    </div>
                  </Card>
                ))}
              </div>
            ) : sectionVariant === "split" ? (
              <div className="grid gap-4 lg:grid-cols-2">
                {faqs.map((item, index) => (
                  <Card key={`${item.question || "faq"}-${index}`} className={cn(themeVisuals.panelClass, "p-5 md:p-6")}>
                    <div className="flex gap-4">
                      <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center border text-xs font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-200"
                        style={themeVisuals.numberBadgeStyle}
                      >
                        {String(index + 1).padStart(2, "0")}
                      </div>
                      <div>
                        <div className={cn("text-lg font-bold", themeVisuals.titleClass)}>
                          {String(item.question || "Pertanyaan")}
                        </div>
                        <div className={cn("mt-3 text-sm leading-7 md:text-base", themeVisuals.bodyClass)}>
                          {String(item.answer || "Jawaban akan ditampilkan di sini.")}
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {faqs.map((item, index) => (
                  <Card key={`${item.question || "faq"}-${index}`} className={cn(themeVisuals.panelClass, "p-5")}>
                    <div className="flex gap-4">
                      <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center border text-xs font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-200"
                        style={themeVisuals.numberBadgeStyle}
                      >
                        {String(index + 1).padStart(2, "0")}
                      </div>
                      <div>
                        <div className={cn("text-base font-bold", themeVisuals.titleClass)}>
                          {String(item.question || "Pertanyaan")}
                        </div>
                        <div className={cn("mt-2 text-sm leading-7", themeVisuals.bodyClass)}>
                          {String(item.answer || "Jawaban akan ditampilkan di sini.")}
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </section>
      );
    case "about":
      const aboutImage = String(section.props?.image_url || "").trim();
      const aboutText = String(section.props?.description || profile.about_us || "").trim();
      const aboutStats = (Array.isArray(section.props?.stats) ? (section.props?.stats as { value?: unknown; label?: unknown }[]) : [])
        .map((s) => ({ value: String(s?.value || "").trim(), label: String(s?.label || "").trim() }))
        .filter((s) => s.value && s.label)
        .slice(0, 4);
      // Tanpa cerita, foto & angka → jangan tampilkan teks placeholder ke pelanggan.
      if (!aboutText && !aboutImage && aboutStats.length === 0 && !showEmpty) return null;
      return (
        <section key={section.id} id={getSectionAnchorId(section.id)} data-builder-section={section.id} data-field={section.type} className="px-6 py-16 md:px-8 md:py-24">
          <div
            className={cn(
              "mx-auto gap-8",
              sectionVariant === "centered"
                ? "max-w-4xl text-center"
                : aboutImage
                  ? "grid max-w-6xl lg:grid-cols-[1fr_0.88fr]"
                  : "max-w-4xl",
            )}
          >
            <div>
              <div className={themeVisuals.eyebrowClass}>
                {String(section.props?.eyebrow || section.label)}
              </div>
              <h3 className={cn("mt-3 text-3xl font-[1000] tracking-tight md:text-5xl", themeVisuals.heroTitleClass)}>
                {String(section.props?.title || `Tentang ${profile.name || "bisnis ini"}`)}
              </h3>
              <p className={cn("mt-5 text-sm leading-8 md:text-base", themeVisuals.bodyClass)}>
                {String(
                  section.props?.description ||
                    profile.about_us ||
                    "Ceritakan karakter bisnis, keunggulan utama, dan alasan kenapa customer harus booking di sini.",
                )}
              </p>
              {aboutStats.length > 0 ? (
                <dl
                  className={cn(
                    "mt-8 grid grid-cols-2 gap-4",
                    aboutStats.length > 2 && !aboutImage ? "sm:grid-cols-4" : "",
                  )}
                >
                  {aboutStats.map((stat, index) => (
                    <div key={index} className={cn(themeVisuals.panelClass, "p-4")}>
                      <dt className={cn("text-xs", themeVisuals.bodyClass)}>{stat.label}</dt>
                      <dd className={cn("mt-1 text-2xl font-[1000] tracking-tight md:text-3xl", themeVisuals.heroTitleClass)}>
                        {stat.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
            {aboutImage ? (
              <div className={cn(themeVisuals.panelClass, "overflow-hidden p-0")}>
                <div className="relative min-h-[320px] w-full">
                  <Image
                    src={aboutImage}
                    alt={String(section.props?.title || `Tentang ${profile.name || "bisnis ini"}`)}
                    fill
                    sizes="(min-width: 1024px) 40vw, 100vw"
                    className="object-cover object-center"
                  />
                </div>
              </div>
            ) : null}
          </div>
        </section>
      );
    // NOTE: section "contact" & "booking_form" sengaja dihapus dari landing.
    // Info kontak/lokasi/jam sudah tampil di footer, dan CTA booking sudah
    // ada di hero + sticky mobile CTA. Data profil tetap diedit lewat
    // Settings > Bisnis; config CTA (bookingForm) tetap dipakai hero & sticky.
    default:
      return null;
  }
}

function isSectionNavigable({
  section,
  profile,
  resources,
  menuItems,
}: {
  section: BuilderSection;
  profile: BuilderProfile;
  resources: BuilderResource[];
  menuItems: BuilderMenuItem[];
}) {
  if (!section.enabled) {
    return false;
  }

  switch (section.type) {
    case "catalog":
      return resources.length > 0;
    case "menu":
      return menuItems.length > 0;
    case "gallery":
      return (profile.gallery || []).some((image) => Boolean(image?.trim()));
    case "about":
      return Boolean(
        String(section.props?.description || "").trim() ||
          String(profile.about_us || "").trim() ||
          String(section.props?.image_url || "").trim(),
      );
    case "contact":
    case "booking_form":
      // Section ini tidak lagi dirender di landing (lihat renderSection).
      return false;
    default:
      return true;
  }
}

function CatalogGrid({
  resources,
  primaryColor,
  accentColor,
  preset,
  radiusStyle,
  getBestPrice,
  themeVisuals,
  previewMode,
}: {
  resources: BuilderResource[];
  primaryColor: string;
  accentColor: string;
  preset: string;
  radiusStyle: string;
  getBestPrice: (resource: BuilderResource) => { value: number; unit: string } | null;
  themeVisuals: ReturnType<typeof getThemeVisuals>;
  previewMode: "desktop" | "mobile";
}) {
  // Kategori chip: diturunkan dari nilai category resource (free-text) yang
  // sudah ada. Urutan mengikuti kemunculan pertama; chip hanya tampil kalau
  // ada lebih dari satu kategori supaya tidak jadi noise untuk tenant kecil.
  const categories = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const resource of resources) {
      const label = String(resource.category || "").trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      ordered.push(label);
    }
    return ordered;
  }, [resources]);

  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const showCategoryChips = categories.length > 1;

  const visibleResources = useMemo(() => {
    if (!activeCategory) return resources;
    return resources.filter(
      (resource) =>
        String(resource.category || "").trim().toLowerCase() ===
        activeCategory.toLowerCase(),
    );
  }, [resources, activeCategory]);

  const timedResources = visibleResources.filter(
    (resource) => String(resource.operating_mode || "timed").toLowerCase() === "timed",
  );
  const nonTimedResources = visibleResources.filter(
    (resource) => String(resource.operating_mode || "timed").toLowerCase() !== "timed",
  );
  const showSplit = timedResources.length > 0 && nonTimedResources.length > 0;

  const categoryChips = showCategoryChips ? (
    <div className="mb-6 -mx-6 flex snap-x gap-2 overflow-x-auto pl-8 pr-6 [scrollbar-width:none] max-md:sticky max-md:top-[82px] max-md:z-30 max-md:border-b max-md:border-black/10 max-md:bg-white/80 max-md:py-3 max-md:backdrop-blur-md max-md:dark:border-white/10 max-md:dark:bg-neutral-900/80 md:mx-0 md:flex-wrap md:justify-center md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
      {[null, ...categories].map((cat) => {
        const active =
          (cat === null && activeCategory === null) ||
          (cat !== null && activeCategory === cat);
        return (
          <button
            key={cat ?? "__all__"}
            type="button"
            onClick={() => setActiveCategory(cat)}
            className={cn(
              "shrink-0 snap-start whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold uppercase italic tracking-wide transition-colors",
              active ? "text-white" : themeVisuals.secondaryButtonClass,
            )}
            style={active ? { backgroundColor: primaryColor } : undefined}
          >
            {cat ?? "Semua"}
          </button>
        );
      })}
    </div>
  ) : null;

  const emptyState = (
    <p className={cn("py-10 text-center text-sm", themeVisuals.bodyClass)}>
      Belum ada unit di kategori ini.
    </p>
  );

  const renderCards = (items: BuilderResource[]) => (
    <div
      className={cn(
        "grid w-full items-stretch gap-5",
        previewMode === "desktop"
          ? "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3"
          : "grid-cols-1",
      )}
    >
      {items.map((resource) => (
        <ResourceCard
          key={resource.id}
          res={resource}
          primaryColor={primaryColor}
          accentColor={accentColor}
          preset={preset}
          radiusStyle={radiusStyle}
          getBestPrice={getBestPrice}
          viewport={previewMode}
        />
      ))}
    </div>
  );

  if (!showSplit) {
    return (
      <div className="w-full">
        {categoryChips}
        {visibleResources.length > 0 ? renderCards(visibleResources) : emptyState}
      </div>
    );
  }

  return (
    <div className="w-full space-y-10">
      {categoryChips}
      {timedResources.length > 0 && (
        <div className="space-y-5">
          <div className="space-y-1">
            <div className={themeVisuals.eyebrowClass}>Booking per sesi</div>
            <p className={cn("text-sm", themeVisuals.bodyClass)}>
              Pilih jadwal & durasi sesuai kebutuhanmu.
            </p>
          </div>
          {renderCards(timedResources)}
        </div>
      )}

      {nonTimedResources.length > 0 && (
        <div className="space-y-5">
          <div className="space-y-1">
            <div className={themeVisuals.eyebrowClass}>Beli langsung</div>
            <p className={cn("text-sm", themeVisuals.bodyClass)}>
              Dijual langsung tanpa perlu memilih jadwal.
            </p>
          </div>
          {renderCards(nonTimedResources)}
        </div>
      )}
    </div>
  );
}

function readObjectArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
}

function MobileStickyBookingBar({
  primaryColor,
  label,
  isEditorPreview,
}: {
  primaryColor: string;
  label: string;
  isEditorPreview: boolean;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[120] flex justify-center px-4 pb-4">
      <div className="pointer-events-auto w-full max-w-[360px] rounded-[1.4rem] border border-white/50 bg-white/92 p-2.5 shadow-[0_16px_40px_rgba(15,23,42,0.14)] backdrop-blur-xl dark:border-white/10 dark:bg-[#0f172a]/88">
        <Button
          className="h-11 w-full rounded-[1rem] text-sm font-black uppercase tracking-[0.14em] text-white"
          style={{ backgroundColor: primaryColor }}
          disabled={isEditorPreview}
        >
          {label}
        </Button>
      </div>
    </div>
  );
}

export function getPreviewSurfaceClass(theme: LandingThemeConfig) {
  const preset = theme.preset || "bookinaja-classic";
  switch (theme.surface_style) {
    case "contrast":
      return preset === "dark-pro"
        ? "bg-[linear-gradient(180deg,#020617_0%,#091225_22%,#0f172a_62%,#020617_100%)]"
        : preset === "bookinaja-classic"
          ? "bg-[linear-gradient(180deg,#0b1220_0%,#111827_18%,#f8fafc_52%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#020617_0%,#0b1220_24%,#050b16_100%)]"
          : "bg-[linear-gradient(180deg,#0b1220_0%,#111827_18%,#f8fafc_52%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#070b13_0%,#111827_24%,#05070d_100%)]";
    case "bright":
      return preset === "playful"
        ? "bg-[linear-gradient(180deg,#f0fdf4_0%,#ecfeff_24%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#04160e_0%,#072116_34%,#03120d_100%)]"
        : preset === "bookinaja-classic"
          ? "bg-[linear-gradient(180deg,#f0fdf4_0%,#eff6ff_36%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#03111f_0%,#0b1730_30%,#050b16_100%)]"
          : "bg-[linear-gradient(180deg,#f0fdf4_0%,#eff6ff_36%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#09111c_0%,#111827_28%,#05070d_100%)]";
    case "layered":
      return preset === "boutique"
        ? "bg-[linear-gradient(180deg,#fffaf2_0%,#f8f4ee_28%,#fefdfb_100%)] dark:bg-[linear-gradient(180deg,#120f0d_0%,#171412_30%,#0f0c0a_100%)]"
        : preset === "sunset-glow"
          ? "bg-[linear-gradient(180deg,#fff7ed_0%,#ffedd5_24%,#fffaf5_100%)] dark:bg-[linear-gradient(180deg,#2a1208_0%,#1f0d06_34%,#120804_100%)]"
        : preset === "bookinaja-classic"
          ? "bg-[linear-gradient(180deg,#f8fafc_0%,#ffffff_22%,#f8fafc_100%)] dark:bg-[linear-gradient(180deg,#07111f_0%,#0f172a_28%,#050b16_100%)]"
          : "bg-[linear-gradient(180deg,#f8fafc_0%,#ffffff_22%,#f8fafc_100%)] dark:bg-[linear-gradient(180deg,#070b13_0%,#111827_28%,#05070d_100%)]";
    default:
      return preset === "mono-luxe"
        ? "bg-[linear-gradient(180deg,#f8fafc_0%,#e5e7eb_30%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#020617_0%,#0f172a_28%,#020617_100%)]"
        : preset === "bookinaja-classic"
        ? "bg-[linear-gradient(180deg,#eef5ff_0%,#ffffff_28%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#030b18_0%,#0b1730_22%,#07111f_58%,#050b16_100%)]"
        : "bg-[linear-gradient(180deg,#f8fafc_0%,#ffffff_22%,#ffffff_100%)] dark:bg-[linear-gradient(180deg,#070b13_0%,#111827_28%,#05070d_100%)]";
  }
}

function getSectionAnchorId(sectionId: string) {
  return `landing-section-${sectionId}`;
}

export function getPreviewFontStyle(fontStyle?: string) {
  switch (fontStyle) {
    case "elegant":
      return { className: "font-serif", style: { fontFamily: "var(--font-plus-jakarta)" } };
    case "playful":
    case "bold":
      return { className: "", style: { fontFamily: "var(--font-syne)" } };
    case "minimal":
      return { className: "", style: { fontFamily: "var(--font-sans)" } };
    default:
      return { className: "", style: { fontFamily: "var(--font-plus-jakarta)" } };
  }
}

export function getThemeVisuals(theme: LandingThemeConfig) {
  const radius = getRadiusSet(theme.radius_style);
  const preset = theme.preset || "bookinaja-classic";
  const surfaceStyle = theme.surface_style || "soft";
  const fontStyle = theme.font_style || "bold";
  const tone = getLandingPresetTone(preset);

  const presetClassMap: Record<string, { panel: string; card: string; innerPanel: string; badge: string; secondaryButton: string; infoRow: string; empty: string; eyebrow: string; media: string; title: string; heroTitle: string; body: string; strongBody: string; muted: string; eyebrowMuted: string }> = {
    "bookinaja-classic": {
      panel: "border-slate-200 bg-white/92 shadow-[0_24px_70px_rgba(15,23,42,0.06)] dark:border-white/10 dark:bg-white/6",
      card: "border-slate-200 bg-white/88 shadow-[0_16px_50px_rgba(15,23,42,0.05)] dark:border-white/10 dark:bg-white/5",
      innerPanel: "border-slate-200/80 bg-slate-50/90 dark:border-white/10 dark:bg-[#0b1220]",
      badge: "border-slate-200 bg-white/96 text-slate-800 shadow-[0_10px_24px_rgba(15,23,42,0.06)] dark:border-white/10 dark:bg-white/5 dark:text-slate-100",
      secondaryButton: "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10",
      infoRow: "rounded-[1.35rem] border border-slate-200 bg-white dark:border-white/10 dark:bg-[#050505]",
      empty: "rounded-[2rem] border-dashed border-slate-300 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400",
      eyebrow: "text-slate-500 dark:text-slate-300",
      media: "rounded-[1.4rem] bg-slate-100 dark:bg-white/5",
      title: "text-slate-950 dark:text-white",
      heroTitle: "text-slate-900 dark:text-white",
      body: "text-slate-700 dark:text-slate-300",
      strongBody: "text-slate-800 dark:text-slate-100",
      muted: "text-slate-600 dark:text-slate-300",
      eyebrowMuted: "text-slate-500 dark:text-slate-300",
    },
    boutique: {
      panel: "border-stone-200 bg-[linear-gradient(180deg,rgba(255,251,245,0.98),rgba(250,247,242,0.92))] shadow-[0_28px_80px_rgba(41,37,36,0.08)] dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(25,24,23,0.95),rgba(15,14,13,0.96))]",
      card: "border-stone-200 bg-[#fffdf9] shadow-[0_18px_55px_rgba(41,37,36,0.08)] dark:border-white/10 dark:bg-[#171412]",
      innerPanel: "border-stone-200 bg-[#f8f3ec] dark:border-white/10 dark:bg-[#120f0d]",
      badge: "border-stone-200 bg-[#fffaf2]/96 text-stone-800 shadow-[0_10px_24px_rgba(41,37,36,0.07)] dark:border-white/10 dark:bg-[#1b1815] dark:text-stone-100",
      secondaryButton: "border-stone-300 bg-[#fffaf2] text-stone-700 hover:bg-[#f9f2e8] dark:border-white/10 dark:bg-[#1b1815] dark:text-stone-100 dark:hover:bg-[#221d18]",
      infoRow: "rounded-[1.5rem] border border-stone-200 bg-[#fffdf9] dark:border-white/10 dark:bg-[#171412]",
      empty: "rounded-[2rem] border-dashed border-stone-300 bg-[#faf6f0] text-stone-500 dark:border-white/10 dark:bg-[#171412] dark:text-stone-300",
      eyebrow: "text-stone-400 dark:text-stone-300",
      media: "rounded-[1.5rem] bg-[#f3ede3] dark:bg-[#1b1815]",
      title: "text-stone-900 dark:text-stone-50",
      heroTitle: "text-stone-900 dark:text-stone-50",
      body: "text-stone-600 dark:text-stone-300",
      strongBody: "text-stone-700 dark:text-stone-200",
      muted: "text-stone-500 dark:text-stone-300",
      eyebrowMuted: "text-stone-400 dark:text-stone-300",
    },
    "sunset-glow": {
      panel: "border-orange-200 bg-[linear-gradient(180deg,rgba(255,247,237,0.98),rgba(255,237,213,0.9))] shadow-[0_28px_80px_rgba(124,45,18,0.1)] dark:border-orange-500/20 dark:bg-[linear-gradient(180deg,rgba(42,18,8,0.95),rgba(28,12,6,0.96))]",
      card: "border-orange-200 bg-[#fffaf5] shadow-[0_18px_55px_rgba(124,45,18,0.1)] dark:border-orange-500/20 dark:bg-[#1c0e09]",
      innerPanel: "border-orange-200 bg-[#fff1e8] dark:border-orange-500/20 dark:bg-[#160b07]",
      badge: "border-orange-200 bg-[#fff7ed]/96 text-orange-900 shadow-[0_10px_24px_rgba(124,45,18,0.08)] dark:border-orange-500/20 dark:bg-[#221009] dark:text-orange-100",
      secondaryButton: "border-orange-300 bg-[#fff7ed] text-orange-800 hover:bg-[#ffedd5] dark:border-orange-500/20 dark:bg-[#221009] dark:text-orange-100 dark:hover:bg-[#2a140b]",
      infoRow: "rounded-[1.5rem] border border-orange-200 bg-[#fffaf5] dark:border-orange-500/20 dark:bg-[#1a0d08]",
      empty: "rounded-[2rem] border-dashed border-orange-300 bg-[#fff1e8] text-orange-700 dark:border-orange-500/20 dark:bg-[#1a0d08] dark:text-orange-200",
      eyebrow: "text-orange-500 dark:text-orange-300",
      media: "rounded-[1.5rem] bg-[#ffedd5] dark:bg-[#241109]",
      title: "text-orange-950 dark:text-orange-50",
      heroTitle: "text-orange-950 dark:text-orange-50",
      body: "text-orange-900/80 dark:text-orange-100/85",
      strongBody: "text-orange-950 dark:text-orange-50",
      muted: "text-orange-700 dark:text-orange-200",
      eyebrowMuted: "text-orange-500 dark:text-orange-300",
    },
    "mono-luxe": {
      panel: "border-slate-300 bg-[linear-gradient(180deg,rgba(255,255,255,0.96),rgba(241,245,249,0.94))] shadow-[0_28px_80px_rgba(15,23,42,0.1)] dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(15,23,42,0.96),rgba(2,6,23,0.98))]",
      card: "border-slate-300 bg-[#ffffff] shadow-[0_18px_55px_rgba(15,23,42,0.09)] dark:border-white/10 dark:bg-[#0a0f1a]",
      innerPanel: "border-slate-300 bg-slate-100/90 dark:border-white/10 dark:bg-[#08101a]",
      badge: "border-slate-300 bg-white/96 text-slate-900 shadow-[0_10px_24px_rgba(15,23,42,0.08)] dark:border-white/10 dark:bg-[#0f172a] dark:text-slate-100",
      secondaryButton: "border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-white/10 dark:bg-[#0f172a] dark:text-slate-100 dark:hover:bg-slate-800",
      infoRow: "rounded-[1.2rem] border border-slate-300 bg-white dark:border-white/10 dark:bg-[#060d19]",
      empty: "rounded-[2rem] border-dashed border-slate-300 bg-slate-100/80 text-slate-600 dark:border-white/10 dark:bg-[#08101f] dark:text-slate-300",
      eyebrow: "text-slate-500 dark:text-slate-300",
      media: "rounded-[1.3rem] bg-slate-100 dark:bg-slate-900",
      title: "text-slate-950 dark:text-slate-50",
      heroTitle: "text-slate-950 dark:text-slate-50",
      body: "text-slate-700 dark:text-slate-300",
      strongBody: "text-slate-900 dark:text-slate-100",
      muted: "text-slate-600 dark:text-slate-300",
      eyebrowMuted: "text-slate-500 dark:text-slate-300",
    },
    playful: {
      panel: "border-emerald-100 bg-[linear-gradient(180deg,rgba(248,255,250,0.98),rgba(240,253,244,0.94))] shadow-[0_24px_70px_rgba(20,83,45,0.08)] dark:border-emerald-500/20 dark:bg-[linear-gradient(180deg,rgba(5,32,20,0.92),rgba(4,24,17,0.96))]",
      card: "border-emerald-100 bg-white shadow-[0_16px_48px_rgba(20,83,45,0.08)] dark:border-emerald-500/20 dark:bg-[#082114]",
      innerPanel: "border-emerald-100 bg-emerald-50/80 dark:border-emerald-500/20 dark:bg-[#071a11]",
      badge: "border-emerald-100 bg-white/96 text-emerald-800 shadow-[0_10px_24px_rgba(20,83,45,0.07)] dark:border-emerald-500/20 dark:bg-[#0b2417] dark:text-emerald-100",
      secondaryButton: "border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50 dark:border-emerald-500/20 dark:bg-[#0b2417] dark:text-emerald-100 dark:hover:bg-[#0f2c1c]",
      infoRow: "rounded-[1.35rem] border border-emerald-100 bg-white dark:border-emerald-500/20 dark:bg-[#081a12]",
      empty: "rounded-[2rem] border-dashed border-emerald-200 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-[#081a12] dark:text-emerald-100",
      eyebrow: "text-emerald-500 dark:text-emerald-300",
      media: "rounded-[1.4rem] bg-emerald-50 dark:bg-[#0a1f15]",
      title: "text-emerald-950 dark:text-emerald-50",
      heroTitle: "text-emerald-950 dark:text-white",
      body: "text-emerald-900/80 dark:text-emerald-100/85",
      strongBody: "text-emerald-950 dark:text-emerald-50",
      muted: "text-emerald-700 dark:text-emerald-200",
      eyebrowMuted: "text-emerald-500 dark:text-emerald-300",
    },
    "dark-pro": {
      panel: "border-slate-300 bg-[linear-gradient(180deg,rgba(248,250,252,0.98),rgba(226,232,240,0.95))] shadow-[0_24px_70px_rgba(15,23,42,0.12)] dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(8,15,30,0.98),rgba(3,7,18,0.96))]",
      card: "border-slate-300 bg-[linear-gradient(180deg,rgba(255,255,255,0.92),rgba(241,245,249,0.95))] shadow-[0_16px_48px_rgba(15,23,42,0.12)] dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(15,23,42,0.9),rgba(9,13,24,0.96))]",
      innerPanel: "border-slate-300 bg-white/75 dark:border-white/10 dark:bg-[#08101f]",
      badge: "border-slate-300 bg-white/96 text-slate-800 shadow-[0_10px_24px_rgba(15,23,42,0.08)] dark:border-white/10 dark:bg-[#0f172a] dark:text-slate-100",
      secondaryButton: "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#0f172a] dark:text-slate-100 dark:hover:bg-slate-800",
      infoRow: "rounded-[1.2rem] border border-slate-300 bg-white/88 dark:border-white/10 dark:bg-[#060d19]",
      empty: "rounded-[2rem] border-dashed border-slate-300 bg-slate-100/80 text-slate-500 dark:border-white/10 dark:bg-[#08101f] dark:text-slate-300",
      eyebrow: "text-slate-500 dark:text-slate-300",
      media: "rounded-[1.3rem] bg-slate-100 dark:bg-slate-900",
      title: "text-slate-900 dark:text-slate-50",
      heroTitle: "text-slate-900 dark:text-white",
      body: "text-slate-600 dark:text-slate-300",
      strongBody: "text-slate-700 dark:text-slate-200",
      muted: "text-slate-500 dark:text-slate-300",
      eyebrowMuted: "text-slate-500 dark:text-slate-300",
    },
  };

  const presetClasses = presetClassMap[preset] || presetClassMap["bookinaja-classic"];
  const surfaceModifiers: Record<string, { panel: string; card: string; innerPanel: string; badge: string; secondaryButton: string; media: string }> = {
    soft: {
      panel: "",
      card: "",
      innerPanel: "",
      badge: "",
      secondaryButton: "",
      media: "",
    },
    bright: {
      panel: "shadow-[0_26px_80px_rgba(255,255,255,0.26)] dark:shadow-[0_24px_70px_rgba(96,165,250,0.08)]",
      card: "bg-white dark:bg-white/[0.06]",
      innerPanel: "bg-white dark:bg-white/[0.05]",
      badge: "bg-white dark:bg-white/[0.08]",
      secondaryButton: "bg-white dark:bg-white/[0.07]",
      media: "ring-1 ring-white/70 dark:ring-white/10",
    },
    layered: {
      panel: "backdrop-blur-md shadow-[0_30px_90px_rgba(15,23,42,0.1)]",
      card: "backdrop-blur-md shadow-[0_18px_60px_rgba(15,23,42,0.08)]",
      innerPanel: "backdrop-blur-md",
      badge: "shadow-sm",
      secondaryButton: "shadow-sm",
      media: "ring-1 ring-slate-200/80 dark:ring-white/10",
    },
    contrast: {
      panel: "border-slate-300/90 dark:border-white/12 shadow-[0_32px_100px_rgba(15,23,42,0.16)]",
      card: "border-slate-300/80 dark:border-white/12 shadow-[0_22px_70px_rgba(15,23,42,0.14)]",
      innerPanel: "border-slate-300/80 dark:border-white/12",
      badge: "border-slate-300/80 dark:border-white/12",
      secondaryButton: "border-slate-300/80 dark:border-white/12",
      media: "ring-1 ring-slate-300/70 dark:ring-white/12",
    },
  };
  const fontModifiers: Record<string, { eyebrow: string; title: string; heroTitle: string; body: string; badge: string }> = {
    bold: {
      eyebrow: "tracking-[0.3em]",
      title: "tracking-tight",
      heroTitle: "uppercase tracking-tighter",
      body: "",
      badge: "tracking-[0.2em]",
    },
    modern: {
      eyebrow: "tracking-[0.34em]",
      title: "tracking-tight",
      heroTitle: "tracking-[-0.04em]",
      body: "tracking-[0.01em]",
      badge: "tracking-[0.18em]",
    },
    elegant: {
      eyebrow: "tracking-[0.38em]",
      title: "tracking-[-0.02em]",
      heroTitle: "tracking-[-0.03em]",
      body: "tracking-[0.012em]",
      badge: "tracking-[0.16em]",
    },
    playful: {
      eyebrow: "tracking-[0.28em]",
      title: "tracking-[-0.015em]",
      heroTitle: "tracking-[-0.03em]",
      body: "tracking-[0.006em]",
      badge: "tracking-[0.16em]",
    },
    minimal: {
      eyebrow: "tracking-[0.26em]",
      title: "tracking-normal",
      heroTitle: "tracking-[-0.02em]",
      body: "tracking-[0.004em]",
      badge: "tracking-[0.14em]",
    },
  };

  const surfaceClass = surfaceModifiers[surfaceStyle] || surfaceModifiers.soft;
  const fontClass = fontModifiers[fontStyle] || fontModifiers.bold;

  return {
    panelClass: cn("border backdrop-blur-sm", radius.panel, presetClasses.panel, surfaceClass.panel),
    innerPanelClass: cn("border backdrop-blur-sm", radius.card, presetClasses.innerPanel, surfaceClass.innerPanel),
    cardClass: cn("border backdrop-blur-sm", radius.card, presetClasses.card, surfaceClass.card),
    badgeClass: cn("border px-4 py-2 text-xs font-bold uppercase", radius.badge, presetClasses.badge, surfaceClass.badge, fontClass.badge),
    secondaryButtonClass: cn("border", radius.badge, presetClasses.secondaryButton, surfaceClass.secondaryButton),
    infoRowClass: cn(presetClasses.infoRow),
    emptyStateClass: cn(presetClasses.empty),
    eyebrowClass: cn("text-[11px] font-black uppercase", tone.eyebrow, fontClass.eyebrow),
    eyebrowMutedClass: cn(tone.lowContrast),
    mediaClass: cn(presetClasses.media, surfaceClass.media),
    titleClass: cn(tone.title, fontClass.title),
    heroTitleClass: cn(tone.title, fontClass.heroTitle),
    bodyClass: cn(tone.body, fontClass.body),
    strongBodyClass: cn(tone.subtle),
    mutedClass: cn(tone.subtle),
    primaryButtonClass: cn(
      "text-white shadow-[0_18px_45px_rgba(15,23,42,0.14)] transition-transform duration-200 hover:-translate-y-0.5",
      radius.badge,
    ),
    primaryButtonStyle: {
      backgroundColor: theme.primary_color,
      boxShadow: `0 18px 45px ${theme.primary_color}33`,
    },
    accentBarStyle: {
      backgroundColor: theme.primary_color,
      boxShadow: `0 0 0 4px ${theme.accent_color}14`,
    },
    numberBadgeStyle: {
      borderColor: `${theme.primary_color}33`,
      color: theme.primary_color,
      backgroundColor: `${theme.primary_color}12`,
      borderRadius: radius.numericBadgeRadius,
    },
  };
}

function getRadiusSet(radiusStyle?: string) {
  switch (radiusStyle) {
    case "soft":
      return {
        panel: "rounded-[2.25rem]",
        card: "rounded-[1.75rem]",
        badge: "rounded-[1.25rem]",
        numericBadgeRadius: "1rem",
      };
    case "square":
      return {
        panel: "rounded-[1.1rem]",
        card: "rounded-[0.9rem]",
        badge: "rounded-[0.8rem]",
        numericBadgeRadius: "0.8rem",
      };
    default:
      return {
        panel: "rounded-[2rem]",
        card: "rounded-[1.5rem]",
        badge: "rounded-[999px]",
        numericBadgeRadius: "1rem",
      };
  }
}
