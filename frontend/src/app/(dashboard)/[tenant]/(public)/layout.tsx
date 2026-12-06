import type { Metadata } from "next";
import { SiteBeacon } from "@/components/tenant/public/site-beacon";

// Fase 1b SEO: halaman publik tenant di subdomain (`<slug>.bookinaja.com`) tetap
// hidup sebagai link cantik, TAPI menunjuk kanonik ke apex (`bookinaja.com/t/<slug>`)
// yang di-SSR & di-index. Authority numpuk di apex, link cantik tak mati.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenant: string }>;
}): Promise<Metadata> {
  const { tenant } = await params;
  const slug = String(tenant || "").trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(slug)) return {};
  const canonical: Metadata = { alternates: { canonical: `https://bookinaja.com/t/${slug}` } };
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/public/site?slug=${slug}`,
      { cache: "no-store" },
    );
    const p = res.ok ? await res.json() : null;
    // Belum tayang / tak tampil di Jelajah → jangan diindeks (selaras /t/<slug>).
    // Logo tenant = favicon website-nya.
    if (p?.logo_url) canonical.icons = { icon: p.logo_url, apple: p.logo_url };
    const live = p && (p.is_published === true || p.fnb_published === true);
    if (!live || p.discover_listed === false) {
      // Tanpa kanonik: /t/<slug> utk tenant ini noindex/404, jangan diarahkan ke sana.
      return { robots: { index: false, follow: false }, icons: canonical.icons };
    }
  } catch {
    // gagal fetch → biarkan kanonik saja
  }
  return canonical;
}

export default function TenantPublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <SiteBeacon />
      {children}
    </>
  );
}
