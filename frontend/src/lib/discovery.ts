import { getTenantUrl } from "@/lib/tenant";

// Rapikan nama wilayah: gabungkan deret huruf tunggal ("B A T A M" → "Batam")
// lalu Title Case ringan. Aman untuk data lama (ter-spasi) & baru.
export function normalizeRegion(raw?: string): string {
  const s = String(raw || "").trim().replace(/\s+/g, " ");
  if (!s) return "";
  const merged: string[] = [];
  let buf: string[] = [];
  for (const t of s.split(" ")) {
    if (t.length === 1 && /[A-Za-z]/.test(t)) {
      buf.push(t);
    } else {
      if (buf.length) {
        merged.push(buf.join(""));
        buf = [];
      }
      merged.push(t);
    }
  }
  if (buf.length) merged.push(buf.join(""));
  return merged
    .map((w) => {
      const up = w.toUpperCase();
      if (up === "DKI" || up === "DI") return up;
      return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w;
    })
    .join(" ");
}

// Label lokasi kartu: "Kecamatan, Kota" (fallback Kota / Provinsi).
export function tenantLocationLabel(t: {
  district?: string;
  city?: string;
  province?: string;
}): string {
  const parts = [normalizeRegion(t.district), normalizeRegion(t.city)].filter(Boolean);
  if (parts.length) return parts.join(", ");
  return normalizeRegion(t.province);
}

export type DiscoveryTenant = {
  id: string;
  item_kind?: "tenant" | "post";
  tenant_id?: string;
  name: string;
  slug: string;
  business_category?: string;
  business_type?: string;
  tagline?: string;
  slogan?: string;
  about_us?: string;
  primary_color?: string;
  logo_url?: string;
  banner_url?: string;
  open_time?: string;
  close_time?: string;
  // Wilayah manusiawi (kartu Jelajah) — biar customer scan lokasi tanpa buka profil.
  district?: string;
  city?: string;
  province?: string;
  resource_count?: number;
  // Segmen mode (dikirim backend: embed TenantDirectoryItem di feed).
  app_mode?: string; // booking_pos | booking_only | pos_only
  fnb_published?: boolean;
  offers_booking?: boolean;
  offers_dinein?: boolean; // bisa pesan online (self-order aktif)
  offers_catalog?: boolean; // etalase menu tayang, belum bisa pesan online
  starting_price?: number;
  top_resource_name?: string;
  top_resource_type?: string;
  discovery_headline?: string;
  discovery_subheadline?: string;
  discovery_tags?: string[];
  discovery_badges?: string[];
  promo_label?: string;
  featured_image_url?: string;
  highlight_copy?: string;
  discovery_featured?: boolean;
  discovery_promoted?: boolean;
  discovery_priority?: number;
  promo_starts_at?: string | null;
  promo_ends_at?: string | null;
  discovery_impressions_30d?: number;
  discovery_clicks_30d?: number;
  discovery_ctr_30d?: number;
  featured_reason?: string;
  availability_hint?: string;
  recommendation_reason?: string;
  personalization_score?: number;
  is_featured?: boolean;
  is_new?: boolean;
  is_promoted?: boolean;
  feed_title?: string;
  feed_summary?: string;
  feed_image_url?: string;
  feed_label?: string;
  feed_reason?: string;
  feed_tags?: string[];
  feed_badges?: string[];
  feed_cta?: string;
  feed_score?: number;
  post_id?: string;
  post_type?: string;
  post_status?: string;
  post_visibility?: string;
  post_caption?: string;
  post_cover_media_url?: string;
  post_thumbnail_url?: string;
  post_poster_url?: string;
  post_mime_type?: string;
  post_stream_url_hls?: string;
  post_duration_seconds?: number;
  post_width?: number;
  post_height?: number;
  post_detail_views_7d?: number;
  post_tenant_opens_7d?: number;
  post_related_clicks_7d?: number;
  post_related_tenant_opens_7d?: number;
  post_booking_starts_7d?: number;
  post_published_at?: string | null;
};

export type PostMediaMetadata = {
  duration_seconds?: number;
  poster_url?: string;
  mime_type?: string;
  width?: number;
  height?: number;
  stream_url_hls?: string;
};

export type DiscoverySection = {
  id: string;
  title: string;
  description: string;
  style: string;
  items: DiscoveryTenant[];
};

export type DiscoveryFeedResponse = {
  hero: {
    eyebrow: string;
    title: string;
    description: string;
    search_hint: string;
  };
  quick_categories: string[];
  featured: DiscoveryTenant[];
  sections: DiscoverySection[];
  personalized?: boolean;
};

export type DiscoveryPostDetailResponse = {
  item: DiscoveryTenant;
  tenant: DiscoveryTenant;
  related: DiscoveryTenant[];
};

export const formatStartingPrice = (value?: number) => {
  if (!value || value <= 0) return "Cek tenant";
  return `Mulai Rp ${new Intl.NumberFormat("id-ID").format(value)}`;
};

export const getDiscoveryCategoryLabel = (tenant: DiscoveryTenant) =>
  tenant.business_category || tenant.business_type || "Bisnis";

export const getDiscoveryItemTitle = (item: DiscoveryTenant) =>
  item.feed_title || item.discovery_headline || item.name;

// --- Mode-aware (segmen Booking / Makan) ---

export const discoveryOffersMakan = (t: DiscoveryTenant) =>
  Boolean(t.offers_dinein || t.offers_catalog);

// Badge jenis kartu: Booking / Makan / keduanya.
export const discoveryTypeLabel = (t: DiscoveryTenant): string => {
  const makan = discoveryOffersMakan(t);
  const booking = Boolean(t.offers_booking);
  if (booking && makan) return "Booking · Makan";
  if (makan) return "Makan";
  return "Booking";
};

// Footer mode-aware & akurat (pakai flag backend):
//   booking + ada layanan → "N layanan tersedia"
//   bisa pesan online (dine-in) → "Bisa pesan online"
//   etalase menu (katalog) → "Lihat menu"
//   selain itu → "" (disembunyikan)
export const discoveryFooterLabel = (t: DiscoveryTenant): string => {
  const count = t.resource_count || 0;
  if (t.offers_booking && count > 0) return `${count} layanan tersedia`;
  if (t.offers_dinein) return "Bisa pesan online";
  if (t.offers_catalog) return "Lihat menu";
  if (count > 0) return `${count} layanan tersedia`;
  return "";
};

export const getDiscoveryItemSummary = (item: DiscoveryTenant) =>
  item.feed_summary ||
  item.highlight_copy ||
  item.discovery_subheadline ||
  item.tagline ||
  item.about_us ||
  "Belum ada ringkasan singkat.";

// Host yang boleh dilewatkan ke next/image (harus sinkron dgn remotePatterns
// di next.config.ts). URL di luar daftar ini dirender sebagai <img> biasa agar
// optimizer bawaan tidak melempar error (500) saat build/runtime.
const NEXT_IMAGE_HOSTS = new Set([
  "cdn.bookinaja.com",
  "cdn-test.bookinaja.com",
  "images.unsplash.com",
]);

export const isNextOptimizableImage = (src: string): boolean => {
  if (!/^https?:\/\//i.test(src)) return false;
  try {
    return NEXT_IMAGE_HOSTS.has(new URL(src).hostname);
  } catch {
    return false;
  }
};

export const getDiscoveryItemImage = (item: DiscoveryTenant) =>
  item.post_poster_url ||
  item.post_thumbnail_url ||
  (isDiscoveryVideoPost(item) ? "" : item.feed_image_url) ||
  item.featured_image_url ||
  item.banner_url ||
  item.logo_url ||
  "";

export const getDiscoveryFallbackCover = (item: DiscoveryTenant) => {
  const category = getDiscoveryCategoryLabel(item).toLowerCase();

  if (category.includes("gaming") || category.includes("rental")) {
    return "radial-gradient(circle at 18% 18%, rgba(96,165,250,0.55), transparent 30%), linear-gradient(135deg, #0f172a 0%, #1d4ed8 55%, #38bdf8 100%)";
  }

  if (
    category.includes("creative") ||
    category.includes("studio") ||
    category.includes("photo")
  ) {
    return "radial-gradient(circle at 18% 18%, rgba(244,114,182,0.46), transparent 30%), linear-gradient(135deg, #111827 0%, #7c3aed 54%, #ec4899 100%)";
  }

  if (
    category.includes("sport") ||
    category.includes("court") ||
    category.includes("arena") ||
    category.includes("lapangan")
  ) {
    return "radial-gradient(circle at 18% 18%, rgba(134,239,172,0.46), transparent 30%), linear-gradient(135deg, #052e16 0%, #059669 55%, #22c55e 100%)";
  }

  if (
    category.includes("social") ||
    category.includes("office") ||
    category.includes("space") ||
    category.includes("meeting")
  ) {
    return "radial-gradient(circle at 18% 18%, rgba(251,191,36,0.5), transparent 30%), linear-gradient(135deg, #1f2937 0%, #f97316 56%, #facc15 100%)";
  }

  return "radial-gradient(circle at 18% 18%, rgba(125,211,252,0.42), transparent 30%), linear-gradient(135deg, #0f172a 0%, #334155 55%, #60a5fa 100%)";
};

export const getDiscoveryItemLabel = (item: DiscoveryTenant) =>
  item.feed_label || item.promo_label || getDiscoveryCategoryLabel(item);

export const getDiscoveryItemReason = (item: DiscoveryTenant) =>
  item.feed_reason || item.recommendation_reason || item.featured_reason || item.availability_hint || "";

export const getDiscoveryItemBadges = (item: DiscoveryTenant) =>
  (item.feed_badges && item.feed_badges.length > 0
    ? item.feed_badges
    : item.discovery_badges?.length
      ? item.discovery_badges
      : item.discovery_tags) || [];

export const getDiscoveryItemTags = (item: DiscoveryTenant) =>
  (item.feed_tags && item.feed_tags.length > 0 ? item.feed_tags : item.discovery_tags) || [];

export const getDiscoveryItemCta = (item: DiscoveryTenant) =>
  item.feed_cta || (item.item_kind === "post" ? "Lihat postingan" : "Lihat bisnis");

export const isDiscoveryPost = (item: DiscoveryTenant) => item.item_kind === "post";

export const isDiscoveryBusiness = (item: DiscoveryTenant) => item.item_kind !== "post";

export const getDiscoverySurfaceLabel = (item: DiscoveryTenant) =>
  isDiscoveryPost(item) ? "Postingan" : "Profil Bisnis";

export const getDiscoveryByline = (item: DiscoveryTenant) =>
  isDiscoveryPost(item)
    ? `Dari ${item.name}`
    : getDiscoveryCategoryLabel(item);

export const isDiscoveryVideoPost = (item: DiscoveryTenant) =>
  item.item_kind === "post" && item.post_type === "video";

export const isDiscoveryPromoPost = (item: DiscoveryTenant) =>
  item.item_kind === "post" && item.post_type === "promo";

export const isDiscoveryPhotoPost = (item: DiscoveryTenant) =>
  item.item_kind === "post" && (item.post_type === "photo" || item.post_type === "update");

export const getDiscoveryCardKind = (item: DiscoveryTenant) => {
  if (isDiscoveryVideoPost(item)) return "video";
  if (isDiscoveryPromoPost(item)) return "promo";
  if (isDiscoveryPhotoPost(item)) return "photo";
  return "tenant";
};

export const formatDiscoveryDuration = (seconds?: number) => {
  if (!seconds || seconds <= 0) return "";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins <= 0) return `${secs} dtk`;
  return secs > 0 ? `${mins}:${String(secs).padStart(2, "0")}` : `${mins} mnt`;
};

export const getDiscoveryVideoPlaybackUrl = (item: DiscoveryTenant) =>
  item.post_stream_url_hls || item.post_cover_media_url || item.feed_image_url || "";

export const getDiscoveryMediaAccent = (item: DiscoveryTenant) => {
  if (isDiscoveryPromoPost(item)) return "amber";
  if (isDiscoveryVideoPost(item)) return "slate";
  if (isDiscoveryPhotoPost(item)) return "blue";
  return "blue";
};

export const isLikelyVideoUrl = (value?: string | null) => {
  if (!value) return false;
  const normalized = value.toLowerCase().split("?")[0];
  return (
    normalized.endsWith(".mp4") ||
    normalized.endsWith(".webm") ||
    normalized.endsWith(".mov") ||
    normalized.endsWith(".m3u8")
  );
};

export const getDiscoveryItemHref = (item: DiscoveryTenant) =>
  item.item_kind === "post" && item.post_id ? `/discovery/${item.post_id}` : null;

export const getDiscoveryTenantHrefFromPost = (item: DiscoveryTenant) => {
  const base = getTenantUrl(item.slug);
  if (item.item_kind !== "post" || !item.post_id) return base;
  const params = new URLSearchParams({
    source_post: item.post_id,
    source_tenant: item.tenant_id || item.id,
    source_surface: "discover-post",
  });
  return `${base}?${params.toString()}`;
};

export const getDiscoveryEventMetadata = (item: DiscoveryTenant) => {
  const metadata: Record<string, unknown> = {
    item_kind: item.item_kind || "tenant",
    item_id: item.id,
  };
  if (item.post_id) {
    metadata.post_id = item.post_id;
  }
  if (item.post_type) {
    metadata.post_type = item.post_type;
  }
  return metadata;
};

export const bookinajaDiscoveryTheme = {
  pageBg: "bg-slate-50",
  pageGlow:
    "bg-[radial-gradient(circle_at_top_left,_rgba(37,99,235,0.16),_transparent_30%),radial-gradient(circle_at_top_right,_rgba(96,165,250,0.24),_transparent_35%),linear-gradient(180deg,rgba(255,255,255,0.55),transparent)]",
  heroBg:
    "bg-[linear-gradient(135deg,#0f1f4a_0%,#1d4ed8_52%,#60a5fa_100%)]",
  heroBorder: "border-white/60",
  accentText: "text-blue-600",
  accentSoft: "bg-blue-50 text-blue-700",
  accentStrong: "bg-blue-600 text-white",
  cardBorder: "border-blue-100",
  cardBg: "bg-white",
  mutedText: "text-slate-500",
};

export const scoreDiscoveryTenant = (tenant: DiscoveryTenant, query = "") => {
  const q = query.trim().toLowerCase();
  const textPool = [
    tenant.name,
    tenant.feed_title,
    tenant.feed_summary,
    tenant.discovery_headline,
    tenant.discovery_subheadline,
    tenant.business_category,
    tenant.business_type,
    ...(tenant.feed_tags || []),
    ...(tenant.feed_badges || []),
    ...(tenant.discovery_tags || []),
    ...(tenant.discovery_badges || []),
  ]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());

  const queryBoost =
    q.length === 0
      ? 0
      : textPool.some((value) => value.includes(q))
        ? 20
        : -100;

  const editorialScore =
    (tenant.discovery_priority || 0) * 8 +
    (tenant.discovery_featured || tenant.is_featured ? 28 : 0) +
    (tenant.discovery_promoted || tenant.is_promoted ? 18 : 0);

  const momentumScore =
    Math.min(tenant.discovery_clicks_30d || 0, 20) * 3 +
    Math.min(Math.round(tenant.discovery_ctr_30d || 0), 12) * 2 +
    Math.min(Math.round((tenant.discovery_impressions_30d || 0) / 10), 8);

  const qualityScore =
    ((tenant.featured_image_url || tenant.banner_url) ? 10 : 0) +
    (tenant.logo_url ? 6 : 0) +
    (tenant.resource_count && tenant.resource_count >= 3 ? 8 : 0) +
    (tenant.resource_count && tenant.resource_count >= 6 ? 5 : 0) +
    ((tenant.discovery_tags || []).length >= 2 ? 4 : 0) +
    ((tenant.discovery_badges || []).length >= 1 ? 4 : 0);

  const freshnessScore = tenant.is_new ? 14 : 0;
  const postScore =
    tenant.item_kind === "post"
      ? 14 +
        (tenant.post_type === "video" ? 8 : tenant.post_type === "promo" ? 6 : 4) +
        (tenant.post_published_at ? 8 : 0)
      : 0;

  return editorialScore + momentumScore + qualityScore + freshnessScore + postScore + queryBoost;
};
