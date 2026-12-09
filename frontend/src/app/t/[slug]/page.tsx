import { SiteBeacon } from "@/components/tenant/public/site-beacon";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingBuilderRenderer } from "@/components/tenant/public/landing/builder-renderer";
import {
  appModeFromConfig,
  extractBuilderMenuPayload,
  extractBuilderResourcesPayload,
  type BuilderProfile,
} from "@/lib/page-builder";

// Halaman tenant publik KANONIK untuk SEO: SSR di apex `bookinaja.com/t/<slug>`
// (subdomain `<slug>.bookinaja.com` tetap hidup sbg link cantik + rel=canonical
// ke sini). Konten di-render server-side (bukan CSR spt jalur subdomain) agar
// terindeks: metadata + JSON-LD + kanonik. Data dari backend publik via header
// X-Tenant-Slug.

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";
const SITE_ORIGIN = "https://bookinaja.com";

type SiteProfile = BuilderProfile & {
  id?: string;
  is_published?: boolean;
  fnb_published?: boolean;
  /** false = unlisted: tetap bisa dibuka lewat link, tapi tak diindeks. */
  discover_listed?: boolean;
};

async function publicGet(path: string, slug: string): Promise<unknown> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { "X-Tenant-Slug": slug, Accept: "application/json" },
      // ISR ringan - landing jarang berubah; revalidate 5 menit.
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function getSite(slug: string): Promise<SiteProfile | null> {
  const data = await publicGet("/public/site", slug);
  if (!data || typeof data !== "object") return null;
  return data as SiteProfile;
}

function isLive(p: SiteProfile): boolean {
  return p.is_published === true || p.fnb_published === true;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const p = await getSite(slug);
  if (!p || !isLive(p)) {
    return { title: { absolute: "Bookinaja" }, robots: { index: false, follow: false } };
  }
  const title = p.meta_title?.trim() || `${p.name} | Bookinaja`;
  const description =
    p.meta_description?.trim() ||
    p.tagline?.trim() ||
    p.slogan?.trim() ||
    p.description?.trim() ||
    `Booking & pesan online di ${p.name} lewat Bookinaja.`;
  const canonical = `${SITE_ORIGIN}/t/${slug}`;
  const image = p.banner_url || p.logo_url || undefined;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    // Logo tenant = favicon website-nya (bukan logo Bookinaja).
    ...(p.logo_url ? { icons: { icon: p.logo_url, apple: p.logo_url } } : {}),
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: "Bookinaja",
      type: "website",
      images: image ? [{ url: image }] : undefined,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      images: image ? [image] : undefined,
    },
    // Unlisted (tak tampil di Jelajah) → jangan diindeks mesin pencari juga.
    robots: p.discover_listed === false ? { index: false, follow: false } : { index: true, follow: true },
  };
}

// JSON-LD LocalBusiness - bantu Google tampilkan rich result (nama, alamat,
// jam, geo). Tipe menyesuaikan kategori F&B bila relevan.
function buildJsonLd(p: SiteProfile, slug: string) {
  const type =
    p.business_category === "cafe"
      ? "CafeOrCoffeeShop"
      : p.business_category === "restaurant" || p.business_category === "rumah_makan"
        ? "Restaurant"
        : "LocalBusiness";
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": type,
    name: p.name,
    url: `${SITE_ORIGIN}/t/${slug}`,
    description: p.meta_description || p.tagline || p.slogan || p.description,
  };
  const image = p.banner_url || p.logo_url;
  if (image) ld.image = image;
  if (p.phone || p.whatsapp_number) ld.telephone = p.phone || p.whatsapp_number;
  if (p.address) {
    ld.address = { "@type": "PostalAddress", streetAddress: p.address, addressCountry: "ID" };
  }
  if (typeof p.latitude === "number" && typeof p.longitude === "number") {
    ld.geo = { "@type": "GeoCoordinates", latitude: p.latitude, longitude: p.longitude };
  }
  if (p.open_time && p.close_time) {
    ld.openingHours = `Mo-Su ${p.open_time}-${p.close_time}`;
  }
  return ld;
}

export default async function TenantPublicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const profile = await getSite(slug);
  if (!profile || !isLive(profile)) notFound();

  const appMode = appModeFromConfig(
    (profile.booking_form_config as { app_mode?: unknown } | undefined) ?? null,
  );
  const wantsMenu = appMode === "pos_only" || appMode === "booking_pos";
  const fnbPublished = profile.fnb_published === true;

  const [resourceData, menuData] = await Promise.all([
    profile.id ? publicGet("/public/resources", slug) : Promise.resolve(null),
    wantsMenu && profile.id
      ? publicGet(`/public/tenants/${profile.id}/menu`, slug)
      : Promise.resolve(null),
  ]);
  const resources = extractBuilderResourcesPayload(resourceData);
  const menuItems = extractBuilderMenuPayload(menuData);

  return (
    <div className="min-h-screen bg-white font-plus-jakarta transition-colors duration-500 dark:bg-[#050505]">
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildJsonLd(profile, slug)) }}
      />
      <SiteBeacon slug={slug} />
      <LandingBuilderRenderer
        profile={profile}
        resources={resources}
        menuItems={menuItems}
        menuOrdering={
          wantsMenu && fnbPublished
            ? {
                enabled: true,
                tenantId: String(profile.id),
                tenantSlug: slug,
              }
            : null
        }
        acceptsOrders={fnbPublished}
        scannedFromTable={false}
        pageConfig={profile.landing_page_config}
        themeConfig={profile.landing_theme_config}
      />
    </div>
  );
}
