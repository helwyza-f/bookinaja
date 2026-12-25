import { readableThemeColor } from "@/lib/readable-color";
import { parseOptionGroups, parseVariants, type MenuOptionGroup, type MenuVariant } from "@/lib/menu-options";
import { isFnbCategory, offersSelfOrder } from "@/lib/category-taxonomy";

export type BuilderSectionType =
  | "hero"
  | "highlights"
  | "catalog"
  | "menu" // blok commerce F&B (mode-aware). Lihat docs/landing-menu-section-spec.md.
  | "gallery"
  | "testimonials"
  | "faq"
  | "about"
  | "contact"
  | "booking_form";

export type BuilderSection = {
  id: string;
  type: BuilderSectionType;
  label: string;
  enabled: boolean;
  variant?: string;
  props?: Record<string, unknown>;
};

export type LandingPageConfig = {
  version: number;
  sections: BuilderSection[];
};

export type LandingThemeConfig = {
  preset: string;
  primary_color: string;
  accent_color: string;
  surface_style: string;
  font_style: string;
  radius_style: string;
};

export type BookingFormConfig = {
  cta_button_label: string;
  sticky_mobile_cta: boolean;
  show_whatsapp_help: boolean;
  whatsapp_label: string;
  controller_features?: {
    enable_fnb?: boolean;
    enable_addons?: boolean;
  };
};

export type BuilderProfile = {
  id?: string;
  name: string;
  slug: string;
  owner_email?: string;
  business_category?: string;
  business_type?: string;
  /** Gate tampil section menu/produk di halaman publik (default true). */
  menu_public?: boolean;
  description?: string;
  slogan?: string;
  tagline?: string;
  about_us?: string;
  features?: string[];
  address?: string;
  open_time?: string;
  close_time?: string;
  timezone?: string;
  primary_color?: string;
  logo_url?: string;
  banner_url?: string;
  gallery?: string[];
  instagram_url?: string;
  tiktok_url?: string;
  whatsapp_number?: string;
  phone?: string;
  business_email?: string;
  /** Sosial lain [{platform,handle}] - ditampilkan di footer landing. */
  socials?: { platform?: string; handle?: string }[];
  map_iframe_url?: string;
  latitude?: number | null;
  google_place_id?: string;
  google_place_name?: string;
  longitude?: number | null;
  meta_title?: string;
  meta_description?: string;
  landing_page_config?: LandingPageConfig;
  landing_theme_config?: LandingThemeConfig;
  booking_form_config?: BookingFormConfig;
};

export type BuilderResourceItem = {
  id: string;
  name: string;
  item_type: string;
  price: number;
  price_unit?: string;
  unit_duration?: number;
};

export type BuilderResource = {
  id: string;
  name: string;
  category?: string;
  operating_mode?: string;
  description?: string;
  image_url?: string;
  gallery?: string[];
  starting_price?: number;
  starting_price_unit?: string;
  primary_offer_name?: string;
  primary_offer_price?: number;
  primary_offer_unit?: string;
  primary_offer_duration?: number;
  items?: BuilderResourceItem[];
};

export type BuilderMenuItem = {
  id: string;
  name: string;
  category?: string;
  description?: string;
  price: number;
  image_url?: string;
  is_available: boolean;
  // Grup opsi yg berlaku (Wadah: Gelas/Cup …) - pemilih di pesan-di-meja.
  option_groups?: MenuOptionGroup[];
  // Varian (Fase 3) & penanda baris varian di keranjang (id induk).
  variants?: MenuVariant[];
  parent_id?: string;
};

// extractBuilderMenuPayload - mirror extractBuilderResourcesPayload untuk endpoint
// GET /public/tenants/:id/menu (fnb.GetPublicMenu). Endpoint mengembalikan array
// item mentah; toleran juga terhadap bentuk {items:[...]}.
export function extractBuilderMenuPayload(data: unknown): BuilderMenuItem[] {
  const raw = Array.isArray(data)
    ? data
    : typeof data === "object" && data !== null && Array.isArray((data as { items?: unknown[] }).items)
      ? (data as { items: unknown[] }).items
      : [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item) => ({
      id: String(item.id ?? ""),
      name: String(item.name ?? ""),
      category: item.category ? String(item.category) : undefined,
      description: item.description ? String(item.description) : undefined,
      price: Number(item.price ?? 0),
      image_url: item.image_url ? String(item.image_url) : undefined,
      // Server default is_available true; hanya false yang menyembunyikan/menandai Habis.
      is_available: item.is_available !== false,
      option_groups: parseOptionGroups(item.option_groups),
      variants: parseVariants(item.variants),
    }))
    .filter((item) => item.id && item.name);
}

export function extractBuilderResourcesPayload(data: unknown): BuilderResource[] {
  if (Array.isArray(data)) {
    return data as BuilderResource[];
  }

  if (typeof data === "object" && data !== null) {
    if (Array.isArray((data as { resources?: unknown[] }).resources)) {
      return (data as { resources: BuilderResource[] }).resources;
    }

    if (Array.isArray((data as { items?: unknown[] }).items)) {
      return (data as { items: BuilderResource[] }).items;
    }
  }

  return [];
}

type FallbackAsset = {
  banner: string;
  tagline: string;
  copy: string;
  features: string[];
};

const FALLBACK_ASSETS: Record<string, FallbackAsset> = {
  gaming_hub: {
    banner:
      "https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=2070",
    tagline: "Booking siap pakai",
    copy: "Pilih unit, cek slot, dan lanjut booking dari satu halaman.",
    features: [
      "Booking online",
      "Slot real-time",
      "Pembayaran DP",
      "Kontak cepat",
    ],
  },
  creative_space: {
    banner:
      "https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?q=80&w=2070",
    tagline: "Unlimited Creativity",
    copy: "Ruang estetik dengan pencahayaan profesional.",
    features: [
      "Pro Lighting",
      "Set Aesthetic",
      "High-End Camera",
      "Private Studio",
    ],
  },
  sport_center: {
    banner:
      "https://images.unsplash.com/photo-1541534741688-6078c6bfb5c5?q=80&w=2070",
    tagline: "World Class Facility",
    copy: "Fasilitas olahraga standar internasional.",
    features: ["Vinyl Court", "Locker Room", "Standard Inter", "Training Gear"],
  },
  social_space: {
    banner:
      "https://images.unsplash.com/photo-1527192491265-7e15c55b1ed2?q=80&w=2070",
    tagline: "Elite Collaboration",
    copy: "Lingkungan produktif yang homey dan nyaman.",
    features: ["Fast Wi-Fi", "Free Coffee", "Focus Zone", "Meeting Room"],
  },
};

// Fallback F&B (cafe/resto/dll) - framing menu, bukan booking.
const FNB_FALLBACK: FallbackAsset = {
  banner:
    "https://images.unsplash.com/photo-1554118811-1e0d58224f24?q=80&w=2070",
  tagline: "Menu favorit, tinggal pesan.",
  copy: "Lihat menu kami dan pesan dengan mudah.",
  features: ["Menu lengkap", "Harga jelas", "Pesan praktis", "Layanan ramah"],
};

// Fallback katalog-only (bengkel/cuci motor/retail - tak terima pesanan online):
// netral, TANPA framing booking/menu yang menyesatkan.
const CATALOG_FALLBACK: FallbackAsset = {
  banner:
    "https://images.unsplash.com/photo-1486262715619-67b85e0b08d3?q=80&w=2070",
  tagline: "Katalog & layanan kami.",
  copy: "Lihat daftar produk & layanan kami. Hubungi atau datang langsung.",
  features: ["Layanan lengkap", "Harga jelas", "Pelayanan cepat", "Kualitas terjaga"],
};

// Section default individual - sumber komposisi mode-aware. Blok commerce
// (catalog untuk booking, menu untuk F&B) dipilih per app_mode di
// defaultPageBuilderConfig. Lihat docs/landing-menu-section-spec.md.
const HERO_SECTION: BuilderSection = {
  id: "hero",
  type: "hero",
  label: "Hero",
  enabled: true,
  variant: "immersive",
  // Tanpa default description: biar hero jatuh ke about_us tenant (customer-facing),
  // bukan copy admin. Owner bisa isi "Deskripsi hero" di Page Builder.
  props: {},
};

const HIGHLIGHTS_SECTION: BuilderSection = {
  id: "highlights",
  type: "highlights",
  label: "Keunggulan",
  enabled: true,
  variant: "pills",
  props: {
    title: "Keunggulan utama",
  },
};

const CATALOG_SECTION: BuilderSection = {
  id: "catalog",
  type: "catalog",
  label: "Katalog",
  enabled: true,
  variant: "cards",
  props: {
    title: "Pilih layanan",
    description: "Tampilkan resource, paket, atau unit yang paling relevan untuk customer.",
  },
};

/** Judul/deskripsi katalog belum diubah owner, jadi boleh mengikuti gaya tampilannya. */
export function isDefaultCatalogText(key: "title" | "description", section: BuilderSection): boolean {
  const value = section.props?.[key];
  return !value || value === CATALOG_SECTION.props?.[key];
}

const MENU_SECTION: BuilderSection = {
  id: "menu",
  type: "menu",
  label: "Menu",
  enabled: true,
  variant: "grouped", // grouped (per kategori) | list | grid
  // Tanpa default title/description: biar jatuh ke default ADAPTIF per kategori
  // di renderer (F&B "Menu/Pilih menu favoritmu"; non-F&B "Katalog/..."). Owner
  // tetap bisa override lewat Page Builder.
  props: {
    show_unavailable: true, // tampilkan item Habis (badge) atau sembunyikan
    show_prices: true,
    order_hint: "app", // Fase 1: "app" | "none" - cara pesan (banner)
  },
};

const GALLERY_SECTION: BuilderSection = {
  id: "gallery",
  type: "gallery",
  label: "Galeri",
  enabled: true,
  variant: "bento",
  props: {
    eyebrow: "Visual Experience",
    title: "Inside The Hub.",
    description: "Tampilkan suasana, setup, dan detail bisnis dari sudut terbaik.",
  },
};

const TESTIMONIALS_SECTION: BuilderSection = {
  id: "testimonials",
  type: "testimonials",
  label: "Testimoni",
  enabled: false,
  variant: "cards",
  props: {
    title: "Kata pelanggan",
    items: [
      { name: "Customer pertama", quote: "Proses booking rapi dan respons tim cepat." },
      { name: "Customer kedua", quote: "Lokasi enak dicari dan cocok untuk repeat booking." },
    ],
  },
};

const FAQ_SECTION: BuilderSection = {
  id: "faq",
  type: "faq",
  label: "FAQ",
  enabled: false,
  variant: "accordion",
  props: {
    title: "Pertanyaan yang sering muncul",
    items: [
      { question: "Bagaimana cara booking?", answer: "Pilih resource, tentukan jadwal, lalu lanjutkan checkout." },
      { question: "Bisa hubungi WhatsApp?", answer: "Bisa. Tombol WhatsApp akan tampil jika nomor bisnis sudah diisi." },
    ],
  },
};

const ABOUT_SECTION: BuilderSection = {
  id: "about",
  type: "about",
  label: "Tentang Bisnis",
  enabled: true,
  variant: "split",
  props: {
    title: "Tentang bisnis ini",
  },
};

/** Baca app_mode kanonik dari booking_form_config (disimpan backend di key
 *  `app_mode`). Default "booking_pos" bila tak dikenal. */
export function appModeFromConfig(input?: { app_mode?: unknown } | null): string {
  const raw = String(input?.app_mode || "").trim();
  if (raw === "pos_only" || raw === "booking_only" || raw === "booking_pos") return raw;
  return "booking_pos";
}

/** Susun default config per app_mode: blok commerce mengikuti model bisnis -
 *  booking_only → catalog; pos_only → menu; booking_pos → catalog + menu. */
export function defaultPageBuilderConfig(appMode?: string): LandingPageConfig {
  const mode = appModeFromConfig({ app_mode: appMode });
  const commerce =
    mode === "pos_only"
      ? [MENU_SECTION]
      : mode === "booking_pos"
        ? [CATALOG_SECTION, MENU_SECTION]
        : [CATALOG_SECTION]; // booking_only + fallback
  return {
    version: 1,
    sections: [
      HERO_SECTION,
      HIGHLIGHTS_SECTION,
      ...commerce,
      GALLERY_SECTION,
      TESTIMONIALS_SECTION,
      FAQ_SECTION,
      ABOUT_SECTION,
    ],
  };
}

// Dipertahankan demi kompatibilitas pemanggil lama (booking_pos = superset).
export const DEFAULT_PAGE_BUILDER_CONFIG: LandingPageConfig = defaultPageBuilderConfig("booking_pos");

export const DEFAULT_THEME_CONFIG: LandingThemeConfig = {
  preset: "bookinaja-classic",
  primary_color: "#3b82f6",
  accent_color: "#0f1f4a",
  surface_style: "soft",
  font_style: "bold",
  radius_style: "rounded",
};

export const DEFAULT_BOOKING_FORM_CONFIG: BookingFormConfig = {
  cta_button_label: "Cek Ketersediaan",
  sticky_mobile_cta: true,
  show_whatsapp_help: true,
  whatsapp_label: "Butuh bantuan cepat? Chat WhatsApp",
};

function cloneSection(section: BuilderSection): BuilderSection {
  return {
    ...section,
    props: section.props ? structuredClone(section.props) : {},
  };
}

export function normalizePageBuilderConfig(
  input?: Partial<LandingPageConfig> | null,
  appMode?: string,
) {
  const mode = appModeFromConfig({ app_mode: appMode });
  const defaults = defaultPageBuilderConfig(mode).sections.map(cloneSection);
  // "contact" & "booking_form" sudah dipensiunkan dari landing. Buang sisa
  // config lama milik tenant existing supaya tidak muncul sebagai card mati
  // di editor page-builder. Blok commerce yang tak relevan dengan app_mode juga
  // dibuang: pos_only tak butuh catalog, booking_only tak butuh menu.
  const incoming = (Array.isArray(input?.sections) ? input.sections : []).filter(
    (section) =>
      section?.type !== "contact" &&
      section?.type !== "booking_form" &&
      !(mode === "pos_only" && section?.type === "catalog") &&
      !(mode === "booking_only" && section?.type === "menu"),
  );

  if (!incoming.length) {
    return {
      version: input?.version || DEFAULT_PAGE_BUILDER_CONFIG.version,
      sections: defaults,
    } satisfies LandingPageConfig;
  }

  const defaultsByID = new Map(defaults.map((section) => [section.id, section]));
  const usedIncomingIDs = new Set<string>();

  // Ikuti urutan tersimpan (incoming) supaya hasil drag/reorder milik owner
  // tetap dipertahankan. Default hanya dipakai untuk mengisi field yang hilang,
  // bukan untuk memaksa urutan.
  const mergedKnown: BuilderSection[] = incoming
    .filter((section): section is BuilderSection => Boolean(section?.id))
    .map((matched) => {
      usedIncomingIDs.add(matched.id);
      const defaultSection = defaultsByID.get(matched.id);
      if (!defaultSection) {
        // Section custom milik tenant (tidak ada di defaults).
        return {
          ...matched,
          enabled: matched.enabled !== false,
          props: matched.props ? structuredClone(matched.props) : {},
        };
      }

      const normalizedVariant =
        defaultSection.type === "catalog" && matched.variant === "showcase"
          ? defaultSection.variant
          : matched.variant || defaultSection.variant;
      return {
        ...defaultSection,
        ...matched,
        type: matched.type || defaultSection.type,
        label: matched.label || defaultSection.label,
        variant: normalizedVariant,
        enabled: matched.enabled !== false,
        props: {
          ...(defaultSection.props ? structuredClone(defaultSection.props) : {}),
          ...((matched.props as Record<string, unknown> | undefined) || {}),
        },
      };
    });

  // Default section yang belum pernah tersimpan (mis. section baru yang kita
  // tambahkan setelah tenant terakhir menyimpan) ditempel di akhir.
  const missingDefaults = defaults.filter(
    (section) => !usedIncomingIDs.has(section.id),
  );

  return {
    version: input?.version || DEFAULT_PAGE_BUILDER_CONFIG.version,
    sections: [...mergedKnown, ...missingDefaults],
  } satisfies LandingPageConfig;
}

export function normalizeThemeConfig(input?: Partial<LandingThemeConfig> | null, primaryColor?: string) {
  return {
    ...DEFAULT_THEME_CONFIG,
    ...input,
    primary_color: input?.primary_color || primaryColor || DEFAULT_THEME_CONFIG.primary_color,
  } satisfies LandingThemeConfig;
}

/** Tema untuk halaman pelanggan: warna utama dijamin terbaca dengan teks putih.
 *  Editor memakai normalizeThemeConfig supaya setelan pemilik tidak berubah. */
export function publicThemeConfig(input?: Partial<LandingThemeConfig> | null, primaryColor?: string) {
  const theme = normalizeThemeConfig(input, primaryColor);
  return { ...theme, primary_color: readableThemeColor(theme.primary_color) } satisfies LandingThemeConfig;
}

export function normalizeBookingFormConfig(input?: Partial<BookingFormConfig> | null) {
  return {
    ...DEFAULT_BOOKING_FORM_CONFIG,
    ...input,
  } satisfies BookingFormConfig;
}

export function enrichBuilderProfile(profile: BuilderProfile): BuilderProfile {
  // Fallback adaptif jenis bisnis (bukan selalu gaming_hub):
  //  • F&B → framing menu
  //  • kategori ber-aset khusus (gaming/creative/sport/social) → asetnya
  //  • bisa self-order lain → default seating (gaming_hub)
  //  • katalog-only (bengkel/cuci/retail) → netral, tanpa framing booking
  const cat = profile.business_category || "";
  const fallback = isFnbCategory(cat)
    ? FNB_FALLBACK
    : FALLBACK_ASSETS[cat]
      ? FALLBACK_ASSETS[cat]
      : offersSelfOrder(cat)
        ? FALLBACK_ASSETS.gaming_hub
        : CATALOG_FALLBACK;

  return {
    ...profile,
    banner_url: profile.banner_url || fallback.banner,
    tagline: profile.tagline || fallback.tagline,
    about_us: profile.about_us || fallback.copy,
    features: profile.features?.length ? profile.features : fallback.features,
  };
}
