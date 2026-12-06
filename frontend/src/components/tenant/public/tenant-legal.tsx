import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  LegalPage,
  type LegalSection,
} from "@/components/platform/legal-page";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

export type LegalKind = "terms" | "privacy";

type SiteProfile = {
  name?: string;
  slug?: string;
  is_published?: boolean;
  fnb_published?: boolean;
  terms_content?: string;
  privacy_content?: string;
};

const LABEL: Record<LegalKind, { eyebrow: string; title: string }> = {
  terms: { eyebrow: "Syarat Layanan", title: "Syarat Layanan" },
  privacy: { eyebrow: "Kebijakan Privasi", title: "Kebijakan Privasi" },
};

async function getProfile(slug: string): Promise<SiteProfile | null> {
  try {
    const res = await fetch(`${API_BASE}/public/site`, {
      headers: { "X-Tenant-Slug": slug, Accept: "application/json" },
      // Konten legal jarang berubah - ISR 5 menit, konsisten dgn landing.
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    return (await res.json()) as SiteProfile;
  } catch {
    return null;
  }
}

function isLive(p: SiteProfile): boolean {
  return p.is_published === true || p.fnb_published === true;
}

/** Pecah teks bebas tenant jadi paragraf (baris non-kosong). */
function toParagraphs(text: string): string[] {
  return text
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Judul metadata untuk route (dipakai generateMetadata di tiap halaman). */
export async function legalMetadataTitle(
  slug: string,
  kind: LegalKind,
): Promise<string> {
  const p = await getProfile(slug);
  const name = p?.name?.trim() || "Bookinaja";
  return `${LABEL[kind].title} - ${name}`;
}

export async function TenantLegalPage({
  slug,
  kind,
}: {
  slug: string;
  kind: LegalKind;
}) {
  const profile = await getProfile(slug);
  if (!profile || !isLive(profile)) notFound();

  const name = profile.name?.trim() || "Bisnis ini";
  const content = (
    kind === "terms" ? profile.terms_content : profile.privacy_content
  )?.trim();

  // Punya konten sendiri → render apa adanya.
  if (content) {
    const sections: LegalSection[] = [
      { title: LABEL[kind].title, body: toParagraphs(content) },
    ];
    return (
      <LegalPage
        eyebrow={LABEL[kind].eyebrow}
        title={`${LABEL[kind].title} ${name}`}
        subtitle={`Ketentuan yang berlaku untuk layanan ${name}.`}
        effectiveDate="terakhir diperbarui oleh pemilik"
        introTitle={`Tentang ${LABEL[kind].title.toLowerCase()} ini`}
        introBody={`Dokumen ini disusun oleh ${name}. Pembayaran & operasional diproses melalui platform Bookinaja.`}
        sections={sections}
      />
    );
  }

  // Fallback: tenant belum menulis sendiri → mengikuti kebijakan platform Bookinaja.
  const platformHref = kind === "terms" ? "/terms" : "/privacy";
  return (
    <div className="relative min-h-screen bg-background">
      <div className="container mx-auto flex max-w-2xl flex-col items-center gap-6 px-6 py-32 text-center">
        <h1 className="text-3xl md:text-4xl font-black tracking-tighter">
          {LABEL[kind].title}
        </h1>
        <p className="text-base md:text-lg font-semibold text-muted-foreground leading-relaxed">
          {name} belum menetapkan {LABEL[kind].title.toLowerCase()} sendiri.
          Layanan ini mengikuti {LABEL[kind].title.toLowerCase()} platform
          Bookinaja.
        </p>
        <Button asChild className="rounded-full">
          <Link href={platformHref}>
            Baca {LABEL[kind].title} Bookinaja
          </Link>
        </Button>
      </div>
    </div>
  );
}
