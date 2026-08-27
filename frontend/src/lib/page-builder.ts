export type BuilderSectionType =
  | "hero"
  | "highlights"
  | "catalog"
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
  map_iframe_url?: string;
  latitude?: number | null;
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

export const DEFAULT_PAGE_BUILDER_CONFIG: LandingPageConfig = {
  version: 1,
  sections: [
    {
      id: "hero",
      type: "hero",
      label: "Hero",
      enabled: true,
      variant: "immersive",
      props: {
        description: "Kelola tampilan halaman publik yang lebih sesuai dengan karakter bisnis kamu.",
      },
    },
    {
      id: "highlights",
      type: "highlights",
      label: "Keunggulan",
      enabled: true,
      variant: "pills",
      props: {
        title: "Keunggulan utama",
      },
    },
    {
      id: "catalog",
      type: "catalog",
      label: "Katalog",
      enabled: true,
      variant: "cards",
      props: {
        title: "Pilih layanan",
        description: "Tampilkan resource, paket, atau unit yang paling relevan untuk customer.",
      },
    },
    {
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
    },
    {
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
    },
    {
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
    },
    {
      id: "about",
      type: "about",
      label: "Tentang Bisnis",
      enabled: true,
      variant: "split",
      props: {
        title: "Tentang bisnis ini",
      },
    },
  ],
};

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

export function normalizePageBuilderConfig(input?: Partial<LandingPageConfig> | null) {
  const defaults = DEFAULT_PAGE_BUILDER_CONFIG.sections.map(cloneSection);
  // "contact" & "booking_form" sudah dipensiunkan dari landing. Buang sisa
  // config lama milik tenant existing supaya tidak muncul sebagai card mati
  // di editor page-builder.
  const incoming = (Array.isArray(input?.sections) ? input.sections : []).filter(
    (section) => section?.type !== "contact" && section?.type !== "booking_form",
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

export function normalizeBookingFormConfig(input?: Partial<BookingFormConfig> | null) {
  return {
    ...DEFAULT_BOOKING_FORM_CONFIG,
    ...input,
  } satisfies BookingFormConfig;
}

export function enrichBuilderProfile(profile: BuilderProfile): BuilderProfile {
  const fallback =
    FALLBACK_ASSETS[profile.business_category || "gaming_hub"] || FALLBACK_ASSETS.gaming_hub;

  return {
    ...profile,
    banner_url: profile.banner_url || fallback.banner,
    tagline: profile.tagline || fallback.tagline,
    about_us: profile.about_us || fallback.copy,
    features: profile.features?.length ? profile.features : fallback.features,
  };
}
