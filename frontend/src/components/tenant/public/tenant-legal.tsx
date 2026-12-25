import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

export type LegalKind = "terms" | "privacy";

type SiteProfile = {
  name?: string;
  slug?: string;
  logo_url?: string;
  whatsapp_number?: string;
  is_published?: boolean;
  fnb_published?: boolean;
  terms_content?: string;
  privacy_content?: string;
};

const LABEL: Record<LegalKind, { title: string }> = {
  terms: { title: "Syarat & Ketentuan" },
  privacy: { title: "Kebijakan Privasi" },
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

type ListItem = { text: string; sub: string[] };

type Block =
  | { type: "h"; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: ListItem[] }
  | { type: "ol"; items: ListItem[] };

const BULLET = /^\s*(?:[-–•*·]|\.(?=\S))\s*/;
const NUMBERED = /^\s*\d{1,2}[.)]\s+/;

/**
 * Pemilik menulis bebas di textarea. Kenali pola umum supaya rapi:
 * "# Judul" / baris pendek berakhiran ":" → subjudul, "- x" / "• x" / ".x" →
 * daftar, "1. x" → daftar bernomor, sisanya paragraf. Poin berakhiran ":"
 * menampung poin ".x" sesudahnya sebagai anak daftar.
 */
function parseContent(text: string): Block[] {
  const blocks: Block[] = [];
  const push = (kind: "ul" | "ol", item: string) => {
    const last = blocks[blocks.length - 1];
    if (last && last.type === kind) last.items.push({ text: item, sub: [] });
    else blocks.push({ type: kind, items: [{ text: item, sub: [] }] });
  };
  for (const raw of text.split(/\r?\n/)) {
    // "Batas waktu :" → "Batas waktu:"
    const line = raw.trim().replace(/\s+:$/, ":");
    if (!line || /^[-–•*·]$/.test(line)) continue;
    if (/^#{1,6}\s+/.test(line)) {
      blocks.push({ type: "h", text: line.replace(/^#{1,6}\s+/, "") });
    } else if (NUMBERED.test(line)) {
      push("ol", line.replace(NUMBERED, ""));
    } else if (BULLET.test(line)) {
      const item = line.replace(BULLET, "");
      const last = blocks[blocks.length - 1];
      const parent = last && "items" in last ? last.items[last.items.length - 1] : undefined;
      if (line.startsWith(".") && parent?.text.endsWith(":")) parent.sub.push(item);
      else push("ul", item);
    } else if (line.endsWith(":") && line.length <= 80) {
      blocks.push({ type: "h", text: line.slice(0, -1).trim() });
    } else {
      blocks.push({ type: "p", text: line });
    }
  }
  return blocks;
}

function LegalList({ block }: { block: Extract<Block, { items: ListItem[] }> }) {
  const Tag = block.type;
  return (
    <Tag className={cn("space-y-2.5 pl-5 marker:text-slate-400", Tag === "ol" ? "list-decimal" : "list-disc")}>
      {block.items.map((item, i) => (
        <li key={i} className="pl-1.5">
          {item.text}
          {item.sub.length ? (
            <ul className="mt-2 list-[circle] space-y-1.5 pl-5 marker:text-slate-400">
              {item.sub.map((sub, j) => (
                <li key={j} className="pl-1">{sub}</li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </Tag>
  );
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
  const wa = waLink(profile.whatsapp_number);
  const link = "font-medium text-blue-600 underline underline-offset-4 dark:text-blue-400";

  // Teks dulu, tanpa kartu dan hiasan: selaras dengan halaman kebijakan Bookinaja.
  return (
    <div className="min-h-screen bg-white dark:bg-slate-950">
      <header className="border-b border-slate-200 dark:border-white/10">
        <div className="mx-auto max-w-2xl px-5">
          <Link
            href={`/t/${slug}`}
            className="flex min-h-14 items-center gap-2.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            <ArrowLeft aria-hidden className="h-4 w-4 shrink-0" />
            <span className="truncate">{name}</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-5 pb-20 pt-10 md:pt-14">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 md:text-4xl dark:text-white">{LABEL[kind].title}</h1>
        <p className="mt-3 text-base leading-7 text-slate-600 dark:text-slate-400">
          Berlaku untuk booking di {name}.
        </p>

        <nav aria-label="Halaman kebijakan" className="mt-8 flex gap-6 border-b border-slate-200 dark:border-white/10">
          {(["terms", "privacy"] as const).map((k) => (
            <Link
              key={k}
              href={`/t/${slug}/${k}`}
              aria-current={k === kind ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 pb-3 text-sm font-medium transition-colors",
                k === kind
                  ? "border-slate-900 text-slate-900 dark:border-white dark:text-white"
                  : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white",
              )}
            >
              {LABEL[k].title}
            </Link>
          ))}
        </nav>

        <article className="mt-8 space-y-4 break-words text-base leading-7 text-slate-700 dark:text-slate-300">
          {content ? (
            parseContent(content).map((b, i) =>
              b.type === "h" ? (
                <h2 key={i} className="pt-4 text-lg font-semibold text-slate-900 first:pt-0 dark:text-white">
                  {b.text}
                </h2>
              ) : b.type === "p" ? (
                <p key={i}>{b.text}</p>
              ) : (
                <LegalList key={i} block={b} />
              ),
            )
          ) : (
            <p>
              {name} mengikuti{" "}
              <Link href={kind === "terms" ? "/terms" : "/privacy"} className={link}>
                {LABEL[kind].title} Bookinaja
              </Link>
              , platform yang dipakai untuk menerima booking dan pembayaran.
            </p>
          )}
        </article>

        {wa ? (
          <p className="mt-12 border-t border-slate-200 pt-6 text-sm leading-6 text-slate-600 dark:border-white/10 dark:text-slate-400">
            Ada yang belum jelas?{" "}
            <a href={wa} target="_blank" rel="noreferrer" className={link}>
              Tanya {name} lewat WhatsApp
            </a>
          </p>
        ) : null}
      </main>
    </div>
  );
}
