import type { Metadata } from "next";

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
  return { alternates: { canonical: `https://bookinaja.com/t/${slug}` } };
}

export default function TenantPublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
