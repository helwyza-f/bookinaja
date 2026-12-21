import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, FileText, MessageCircle, ShieldCheck } from "lucide-react";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

export type LegalKind = "terms" | "privacy";

type SiteProfile = {
  name?: string;
  slug?: string;
  logo_url?: string;
  whatsapp_number?: string;
  primary_color?: string;
  is_published?: boolean;
  fnb_published?: boolean;
  terms_content?: string;
  privacy_content?: string;
};

const LABEL: Record<LegalKind, { title: string; short: string }> = {
  terms: { title: "Syarat & Ketentuan", short: "syarat & ketentuan" },
  privacy: { title: "Kebijakan Privasi", short: "kebijakan privasi" },
};

async function getProfile(slug: string): Promise<SiteProfile | null> {
  try {
    const res = await fetch(`${API_BASE}/public/site`, {
      headers: { "X-Tenant-Slug": slug, Accept: "application/json" },
      // Tanpa cache: isian yang baru disimpan pemilik harus langsung tampil
      // (dulu ISR 5 menit membuat halaman masih menampilkan fallback).
      cache: "no-store",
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

// ---- Teks bebas tenant → blok dokumen ----

type Block =
  | { type: "h"; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] };

const BULLET = /^\s*(?:[-–•*·]|\.(?=\S))\s*/;
const NUMBERED = /^\s*\d{1,2}[.)]\s+/;

/**
 * Pemilik menulis bebas di textarea. Kenali pola umum supaya rapi:
 * "# Judul" / baris pendek berakhiran ":" → subjudul, "- x" / "• x" / ".x" →
 * daftar, "1. x" → daftar bernomor, sisanya paragraf.
 */
function parseContent(text: string): Block[] {
  const blocks: Block[] = [];
  const push = (kind: "ul" | "ol", item: string) => {
    const last = blocks[blocks.length - 1];
    if (last && last.type === kind) last.items.push(item);
    else blocks.push({ type: kind, items: [item] });
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,6}\s+/.test(line)) {
      blocks.push({ type: "h", text: line.replace(/^#{1,6}\s+/, "") });
    } else if (NUMBERED.test(line)) {
      push("ol", line.replace(NUMBERED, ""));
    } else if (BULLET.test(line) && line.replace(BULLET, "").length > 0) {
      push("ul", line.replace(BULLET, ""));
    } else if (line.endsWith(":") && line.length <= 80) {
      blocks.push({ type: "h", text: line.slice(0, -1).trim() });
    } else {
      blocks.push({ type: "p", text: line });
    }
  }
  return blocks;
}

function waLink(num?: string): string | null {
  const d = (num || "").replace(/\D/g, "");
  if (d.length < 8) return null;
  return `https://wa.me/${d.startsWith("0") ? "62" + d.slice(1) : d}`;
}

/** Judul metadata untuk route (dipakai generateMetadata di tiap halaman). */
export async function legalMetadataTitle(slug: string, kind: LegalKind): Promise<string> {
  const p = await getProfile(slug);
  const name = p?.name?.trim() || "Bookinaja";
  return `${LABEL[kind].title}: ${name}`;
}

export async function TenantLegalPage({ slug, kind }: { slug: string; kind: LegalKind }) {
  const profile = await getProfile(slug);
  if (!profile || !isLive(profile)) notFound();

  const name = profile.name?.trim() || "Bisnis ini";
  const content = (kind === "terms" ? profile.terms_content : profile.privacy_content)?.trim();
  const other: LegalKind = kind === "terms" ? "privacy" : "terms";
  const wa = waLink(profile.whatsapp_number);
  const platformHref = kind === "terms" ? "/terms" : "/privacy";
  const blocks = content ? parseContent(content) : [];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="sticky top-0 z-10 border-b border-slate-200/70 bg-white/85 backdrop-blur dark:border-white/10 dark:bg-slate-950/85">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-3">
          <Link
            href={`/t/${slug}`}
            className="flex min-w-0 flex-1 items-center gap-3 text-sm font-semibold text-slate-900 dark:text-white"
          >
            <ArrowLeft className="h-4 w-4 shrink-0 text-slate-400" />
            {profile.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.logo_url} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
                {name.charAt(0).toUpperCase()}
              </span>
            )}
            <span className="truncate">{name}</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 pb-20 pt-10 md:pt-14">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600">
          {kind === "terms" ? <FileText className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          {LABEL[kind].title}
        </div>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl dark:text-white">
          {LABEL[kind].title} {name}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-slate-400">
          {content
            ? `Berlaku untuk setiap booking dan transaksi di ${name}. Mohon dibaca sebelum memesan.`
            : `${name} belum menuliskan ${LABEL[kind].short} khusus. Yang berlaku adalah ${LABEL[kind].short} umum platform Bookinaja, tempat ${name} menerima booking dan pembayaran.`}
        </p>

        {content ? (
          <article className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-10 dark:border-white/10 dark:bg-slate-900">
            <div className="space-y-4 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
              {blocks.map((b, i) =>
                b.type === "h" ? (
                  <h2 key={i} className="pt-3 text-lg font-bold text-slate-900 first:pt-0 dark:text-white">
                    {b.text}
                  </h2>
                ) : b.type === "p" ? (
                  <p key={i}>{b.text}</p>
                ) : b.type === "ul" ? (
                  <ul key={i} className="space-y-2">
                    {b.items.map((it, j) => (
                      <li key={j} className="flex gap-3">
                        <span className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                        <span>{it}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ol key={i} className="space-y-2">
                    {b.items.map((it, j) => (
                      <li key={j} className="flex gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-600 dark:bg-blue-500/15">
                          {j + 1}
                        </span>
                        <span className="pt-0.5">{it}</span>
                      </li>
                    ))}
                  </ol>
                ),
              )}
            </div>
          </article>
        ) : (
          <Link
            href={platformHref}
            className="mt-8 flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300 hover:shadow-md dark:border-white/10 dark:bg-slate-900"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15">
              {kind === "terms" ? <FileText className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-slate-900 dark:text-white">{LABEL[kind].title} Bookinaja</span>
              <span className="block text-sm text-slate-500">Aturan booking, pembayaran, pembatalan, dan data pribadi</span>
            </span>
            <ArrowUpRight className="h-5 w-5 shrink-0 text-slate-400" />
          </Link>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm transition hover:border-emerald-300 dark:border-white/10 dark:bg-slate-900"
            >
              <MessageCircle className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>
                <span className="block font-semibold text-slate-900 dark:text-white">Ada pertanyaan?</span>
                <span className="block text-slate-500">Chat {name} di WhatsApp</span>
              </span>
            </a>
          ) : null}
          <Link
            href={`/t/${slug}/${other}`}
            className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm transition hover:border-blue-300 dark:border-white/10 dark:bg-slate-900"
          >
            {other === "terms" ? <FileText className="h-5 w-5 shrink-0 text-blue-600" /> : <ShieldCheck className="h-5 w-5 shrink-0 text-blue-600" />}
            <span>
              <span className="block font-semibold text-slate-900 dark:text-white">{LABEL[other].title}</span>
              <span className="block text-slate-500">{name}</span>
            </span>
          </Link>
        </div>

        <p className="mt-10 text-center text-xs text-slate-400">
          Booking & pembayaran {name} diproses lewat{" "}
          <Link href="/" className="font-semibold text-slate-500 hover:text-blue-600">
            Bookinaja
          </Link>
        </p>
      </main>
    </div>
  );
}
