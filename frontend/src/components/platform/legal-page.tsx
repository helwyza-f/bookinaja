import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type LegalSection = {
  id?: string;
  title: string;
  body: string[];
  bullets?: string[];
};

const LEGAL_PAGES = [
  { href: "/terms", label: "Syarat & Ketentuan" },
  { href: "/privacy", label: "Kebijakan Privasi" },
  { href: "/terms/bookinaja-pay", label: "Syarat Bookinaja Pay" },
  { href: "/hapus-akun", label: "Hapus Akun" },
] as const;

type LegalPageProps = {
  path: (typeof LEGAL_PAGES)[number]["href"];
  title: string;
  subtitle: string;
  effectiveDate: string;
  sections: LegalSection[];
};

const SUPPORT_EMAIL = "support@bookinaja.com";

function sectionId(section: LegalSection) {
  return (
    section.id ??
    section.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

/** Alamat email di dalam kalimat dibuat bisa diklik. */
function RichText({ text }: { text: string }) {
  const parts = text.split(SUPPORT_EMAIL);
  return parts.map((part, index) => (
    <span key={index}>
      {part}
      {index < parts.length - 1 ? (
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="text-blue-600 underline underline-offset-4 dark:text-blue-400"
        >
          {SUPPORT_EMAIL}
        </a>
      ) : null}
    </span>
  ));
}

function TableOfContents({ sections }: { sections: LegalSection[] }) {
  return (
    <ol className="space-y-2.5 text-sm leading-snug">
      {sections.map((section, index) => (
        <li key={section.title} className="flex gap-2 text-muted-foreground">
          <span className="w-5 shrink-0 tabular-nums">{index + 1}.</span>
          <a
            href={`#${sectionId(section)}`}
            className="transition-colors hover:text-foreground"
          >
            {section.title}
          </a>
        </li>
      ))}
    </ol>
  );
}

/** Halaman kebijakan: teks dulu, tanpa kartu dan hiasan. */
export function LegalPage({
  path,
  title,
  subtitle,
  effectiveDate,
  sections,
}: LegalPageProps) {
  return (
    <div className="blog-scope page-top bg-background pb-20">
      <div className="mx-auto w-full max-w-5xl px-6">
        <header className="max-w-2xl">
          <h1 className="text-foreground [--fs:2rem] md:[--fs:2.5rem]">
            {title}
          </h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground">
            {subtitle}
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            Berlaku sejak {effectiveDate}
          </p>
        </header>

        <nav
          aria-label="Halaman kebijakan"
          className="mt-8 flex gap-6 overflow-x-auto border-b border-border [scrollbar-width:none]"
        >
          {LEGAL_PAGES.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              aria-current={page.href === path ? "page" : undefined}
              className={cn(
                "-mb-px shrink-0 border-b-2 pb-3 text-sm font-medium transition-colors",
                page.href === path
                  ? "border-blue-600 text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {page.label}
            </Link>
          ))}
        </nav>

        <div className="mt-8 grid gap-10 lg:mt-12 lg:grid-cols-[14rem_minmax(0,42rem)] lg:gap-16">
          <aside>
            <details className="group rounded-xl border border-border px-4 lg:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
                Daftar isi
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <div className="pb-4">
                <TableOfContents sections={sections} />
              </div>
            </details>
            <nav
              aria-label="Daftar isi"
              className="sticky top-32 hidden max-h-[calc(100vh-10rem)] overflow-y-auto lg:block"
            >
              <p className="mb-3 text-sm font-medium text-foreground">
                Daftar isi
              </p>
              <TableOfContents sections={sections} />
            </nav>
          </aside>

          <article className="space-y-10">
            {sections.map((section, index) => (
              <section key={section.title} id={sectionId(section)}>
                <h2 className="text-foreground [--fs:1.25rem]">
                  {index + 1}. {section.title}
                </h2>
                <div className="mt-3 space-y-3 text-base leading-7 text-foreground/80">
                  {section.body.map((paragraph) => (
                    <p key={paragraph}>
                      <RichText text={paragraph} />
                    </p>
                  ))}
                  {section.bullets?.length ? (
                    <ul className="list-disc space-y-2 pl-5 marker:text-muted-foreground">
                      {section.bullets.map((bullet) => (
                        <li key={bullet}>
                          <RichText text={bullet} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>
            ))}
          </article>
        </div>
      </div>
    </div>
  );
}

export type { LegalSection };
