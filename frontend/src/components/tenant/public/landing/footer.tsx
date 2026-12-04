"use client";
import { Button } from "@/components/ui/button";
import {
  ShieldCheck,
  MapPin,
  Clock,
  Smartphone,
  Phone,
  Globe,
  ArrowUpRight,
} from "lucide-react";
import { cn, resolveMapEmbedSrc, mapEmbedFromCoords, mapEmbedFromPlace, mapExternalFromPlace, mapExternalFromCoords, googleReviewUrl } from "@/lib/utils";
import Link from "next/link";
import type { BuilderProfile } from "@/lib/page-builder";
import { getCentralAdminAuthUrl } from "@/lib/tenant";
import { getLandingPresetTone } from "./theme-preset";

// Custom Brand Icons
const InstagramIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </svg>
);

const TikTokIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
  </svg>
);

// lucide-react versi ini membuang ikon brand → pakai SVG filled kustom.
const brandIcon = (path: string) =>
  function BrandIcon({ className }: { className?: string }) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d={path} />
      </svg>
    );
  };

const FacebookIcon = brandIcon(
  "M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z",
);
const YoutubeIcon = brandIcon(
  "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
);
const XIcon = brandIcon(
  "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z",
);
const LinkedinIcon = brandIcon(
  "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z",
);

type SocialIcon = React.ComponentType<{ className?: string }>;

// Registry platform "MEDIA SOSIAL LAIN" → ikon + pembentuk URL dari handle.
const SOCIAL_META: Record<
  string,
  { label: string; Icon: SocialIcon; base: (h: string) => string }
> = {
  instagram: { label: "Instagram", Icon: InstagramIcon, base: (h) => `https://instagram.com/${h}` },
  tiktok: { label: "TikTok", Icon: TikTokIcon, base: (h) => `https://tiktok.com/@${h}` },
  facebook: { label: "Facebook", Icon: FacebookIcon, base: (h) => `https://facebook.com/${h}` },
  x: { label: "X", Icon: XIcon, base: (h) => `https://x.com/${h}` },
  twitter: { label: "Twitter", Icon: XIcon, base: (h) => `https://x.com/${h}` },
  youtube: { label: "YouTube", Icon: YoutubeIcon, base: (h) => `https://youtube.com/@${h}` },
  linkedin: { label: "LinkedIn", Icon: LinkedinIcon, base: (h) => `https://linkedin.com/in/${h}` },
  website: { label: "Website", Icon: Globe as SocialIcon, base: (h) => `https://${h}` },
};

function socialMetaFor(platform: string) {
  return (
    SOCIAL_META[(platform || "").trim().toLowerCase()] || {
      label: platform || "Tautan",
      Icon: Globe as SocialIcon,
      base: (h: string) => `https://${h}`,
    }
  );
}

/** Buang protokol & trailing slash agar teks handle rapi. */
function readableHandle(raw: string) {
  return raw.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

function looksLikeUrl(raw: string) {
  const t = raw.trim();
  return /^https?:\/\//i.test(t) || /\.[a-z]{2,}(\/|$)/i.test(t);
}

/** Href final: URL apa adanya, atau bangun dari handle per platform. */
function socialHref(platform: string, raw: string) {
  const t = raw.trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (looksLikeUrl(t)) return `https://${t}`;
  return socialMetaFor(platform).base(t.replace(/^@/, ""));
}

/** Teks tampilan: handle @username utk IG/TikTok, apa adanya (rapi) utk lain. */
function socialDisplay(platform: string, raw: string) {
  const t = raw.trim();
  if (looksLikeUrl(t)) return readableHandle(t);
  const p = (platform || "").toLowerCase();
  const bare = t.replace(/^@/, "");
  return p === "instagram" || p === "tiktok" ? `@${bare}` : (t.startsWith("@") ? t : bare);
}

/** Slot kosong bertanda data-field untuk pratinjau owner — dashed, redup,
 *  jadi "Lihat di halaman" tetap punya target walau field belum diisi. */
function FieldPlaceholder({
  field,
  label,
  radiusClass,
  children,
}: {
  field: string;
  label: string;
  radiusClass: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-field={field}
      title={`${label} akan muncul di sini`}
      className={cn(
        "flex h-14 items-center gap-2 border-2 border-dashed border-slate-300 px-3 text-slate-400 dark:border-white/20 dark:text-white/40",
        radiusClass,
      )}
    >
      {children}
      <span className="text-[11px] font-semibold whitespace-nowrap">{label} kosong</span>
    </div>
  );
}

type TenantFooterProps = {
  profile: BuilderProfile;
  primaryColor?: string;
  accentColor?: string;
  preset?: string;
  radiusStyle?: string;
  /** Pratinjau owner: label lokasi (Tentang, Kontak, Jam diatur di app). */
  showFieldHints?: boolean;
};

export function TenantFooter({
  profile,
  primaryColor = "#3b82f6",
  accentColor,
  preset = "bookinaja-classic",
  radiusStyle = "rounded",
  showFieldHints = false,
}: TenantFooterProps) {
  const tone = getLandingPresetTone(preset);
  // Prioritas koordinat map picker → embed OSM; fallback ke map_iframe_url lama.
  // Profil Google Bisnis tersambung (place_id) didahulukan → nama & rating tampil.
  const mapSrc =
    mapEmbedFromPlace(profile.google_place_id, profile.google_place_name, profile.address) ||
    mapEmbedFromCoords(profile.latitude, profile.longitude) ||
    resolveMapEmbedSrc(profile.map_iframe_url);
  const mapOpenHref =
    mapExternalFromPlace(profile.google_place_id, profile.google_place_name) ||
    mapExternalFromCoords(profile.latitude, profile.longitude) ||
    mapSrc;
  const reviewHref = googleReviewUrl(profile.google_place_id);
  // Daftar kontak terpadu (ikon + info): nomor & handle akun, bukan ikon telanjang.
  // Urut: WhatsApp, Telepon, Instagram, TikTok, lalu MEDIA SOSIAL LAIN (profile.socials).
  const digits = (v: string) => v.replace(/[^\d+]/g, "");
  const contactItems: {
    key: string;
    label: string;
    Icon: SocialIcon;
    display: string;
    href: string;
  }[] = [];
  if (profile.whatsapp_number?.trim()) {
    contactItems.push({
      key: "whatsapp",
      label: "WhatsApp",
      Icon: Smartphone,
      display: profile.whatsapp_number.trim(),
      href: `https://wa.me/${digits(profile.whatsapp_number)}`,
    });
  }
  if (profile.phone?.trim() && profile.phone.trim() !== profile.whatsapp_number?.trim()) {
    contactItems.push({
      key: "phone",
      label: "Telepon",
      Icon: Phone,
      display: profile.phone.trim(),
      href: `tel:${digits(profile.phone)}`,
    });
  }
  if (profile.instagram_url?.trim()) {
    contactItems.push({
      key: "instagram",
      label: "Instagram",
      Icon: InstagramIcon,
      display: socialDisplay("instagram", profile.instagram_url),
      href: socialHref("instagram", profile.instagram_url),
    });
  }
  if (profile.tiktok_url?.trim()) {
    contactItems.push({
      key: "tiktok",
      label: "TikTok",
      Icon: TikTokIcon,
      display: socialDisplay("tiktok", profile.tiktok_url),
      href: socialHref("tiktok", profile.tiktok_url),
    });
  }
  (Array.isArray(profile.socials) ? profile.socials : []).forEach((s, i) => {
    const handle = (s?.handle || "").trim();
    const platform = (s?.platform || "").trim();
    if (!handle) return;
    const meta = socialMetaFor(platform);
    contactItems.push({
      key: `social-${i}`,
      label: meta.label,
      Icon: meta.Icon,
      display: socialDisplay(platform, handle),
      href: socialHref(platform, handle),
    });
  });

  const panelRadiusClass =
    radiusStyle === "square" ? "rounded-[1rem]" : radiusStyle === "soft" ? "rounded-[1.4rem]" : "rounded-2xl";
  const sectionBackgroundClass = tone.section;
  const iconPanelClass = tone.iconPanel;
  const subtleTextClass = tone.eyebrow;
  const bodyTextClass = tone.body;
  const socialButtonClass = tone.social;
  const lowContrastTextClass = tone.lowContrast;
  const footerCardClass = cn("border", panelRadiusClass, tone.panel);
  const footerIconChipClass = cn("mt-1 p-3 border", panelRadiusClass, tone.panel);
  const footerDividerClass =
    preset === "playful" || preset === "sunset-glow"
      ? "border-white/10 dark:border-white/12"
      : "border-slate-200 dark:border-white/10";

  return (
    <footer className={cn("pt-32 pb-12 border-t px-6 overflow-hidden relative", sectionBackgroundClass)}>
      {/* Background Decor */}
      <div
        className="absolute bottom-0 right-0 h-96 w-96 opacity-[0.03] blur-[100px] pointer-events-none rounded-full"
        style={{ backgroundColor: accentColor || primaryColor }}
      />

      <div className="container mx-auto max-w-7xl relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 lg:gap-12">
          {/* --- BRAND COLUMN --- */}
          <div className="lg:col-span-5 space-y-10">
            <div className="flex items-center gap-5">
              <div
                className={cn("h-14 w-14 flex items-center justify-center text-white shadow-2xl rotate-3 transition-transform hover:rotate-0 duration-500", panelRadiusClass)}
                style={{ backgroundColor: primaryColor, boxShadow: `0 16px 32px ${accentColor || primaryColor}33` }}
              >
                <ShieldCheck size={30} strokeWidth={2.5} />
              </div>
              <div className="flex flex-col">
                <h3 className={cn("text-3xl md:text-4xl font-[1000] italic uppercase tracking-tighter leading-none", tone.title)}>
                  {profile.name}
                </h3>
                <div className="flex items-center gap-2 mt-1">
                  <div
                    className="h-1 w-3 rounded-full"
                    style={{ backgroundColor: primaryColor }}
                  />
                  <span className={cn("text-[10px] font-black uppercase tracking-[0.3em]", lowContrastTextClass)}>
                    Verified Business Hub
                  </span>
                </div>
              </div>
            </div>

            <p data-field="about_us" className={cn("max-w-md font-medium italic leading-relaxed text-sm md:text-lg", tone.subtle)}>
              &quot;
              {profile.about_us ||
                profile.description ||
                `Membangun ekosistem ${profile.business_type} terbaik dengan standar kualitas tinggi untuk kepuasan pelanggan.`}
              &quot;
            </p>

            <div className="flex flex-wrap gap-3">
              {/* Chip kontak: ikon + info (nomor / handle akun), bukan ikon telanjang.
                  Termasuk MEDIA SOSIAL LAIN (profile.socials). */}
              {contactItems.map((c) => (
                <a
                  key={c.key}
                  data-field={c.key === "whatsapp" || c.key === "instagram" || c.key === "tiktok" ? c.key : undefined}
                  href={c.href}
                  target={c.href.startsWith("http") ? "_blank" : undefined}
                  rel={c.href.startsWith("http") ? "noopener noreferrer" : undefined}
                  title={c.label}
                  className="group/social"
                >
                  <Button
                    variant="outline"
                    className={cn(
                      "h-auto gap-2.5 border-2 bg-transparent px-3.5 py-2.5 transition-all group-hover/social:scale-[1.03] active:scale-95",
                      panelRadiusClass,
                      socialButtonClass,
                    )}
                  >
                    <c.Icon className="h-5 w-5 shrink-0" />
                    <span className="max-w-[180px] truncate text-sm font-semibold">{c.display}</span>
                  </Button>
                </a>
              ))}

              {/* Placeholder hantu (hanya pratinjau owner): beri target highlight
                  untuk field kontak yang masih kosong, supaya "Lihat di halaman"
                  tetap bisa menunjukkan lokasinya. Tak pernah tampil ke customer. */}
              {showFieldHints && !profile.whatsapp_number ? (
                <FieldPlaceholder field="whatsapp" label="WhatsApp" radiusClass={panelRadiusClass}>
                  <Smartphone className="h-6 w-6" />
                </FieldPlaceholder>
              ) : null}
              {showFieldHints && !profile.instagram_url ? (
                <FieldPlaceholder field="instagram" label="Instagram" radiusClass={panelRadiusClass}>
                  <InstagramIcon className="h-6 w-6" />
                </FieldPlaceholder>
              ) : null}
              {showFieldHints && !profile.tiktok_url ? (
                <FieldPlaceholder field="tiktok" label="TikTok" radiusClass={panelRadiusClass}>
                  <TikTokIcon className="h-6 w-6" />
                </FieldPlaceholder>
              ) : null}
            </div>
          </div>

          {/* --- INFO COLUMN --- */}
          <div className="lg:col-span-7 space-y-10">
            <p className={cn("text-[10px] font-black uppercase tracking-[0.5em] italic", subtleTextClass)}>
              Info singkat
            </p>
            <div className="grid gap-5 md:grid-cols-2">
              <div data-field="address" className={cn("p-5", footerCardClass, iconPanelClass)}>
                <div className="flex items-start gap-4">
                <div className={footerIconChipClass}>
                    <MapPin size={18} style={{ color: primaryColor }} />
                  </div>
                  <div className="space-y-2">
                    <p className={cn("text-[10px] font-black uppercase tracking-[0.24em]", subtleTextClass)}>
                      Lokasi
                    </p>
                    <p className={cn("text-sm font-semibold leading-relaxed", bodyTextClass)}>
                      {profile.address || "Alamat akan tampil di sini saat bisnis sudah melengkapinya."}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {mapOpenHref ? (
                        <a
                          href={mapOpenHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.18em] text-blue-500 hover:underline"
                        >
                          Buka di Google Maps <ArrowUpRight size={10} />
                        </a>
                      ) : null}
                      {reviewHref ? (
                        <a
                          href={reviewHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.18em] text-amber-500 hover:underline"
                        >
                          ★ Beri ulasan <ArrowUpRight size={10} />
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              <div data-field="hours" className={cn("p-5", footerCardClass, iconPanelClass)}>
                <div className="flex items-start gap-4">
                <div className={footerIconChipClass}>
                    <Clock size={18} style={{ color: primaryColor }} />
                  </div>
                  <div className="space-y-2">
                    <p className={cn("text-[10px] font-black uppercase tracking-[0.24em]", subtleTextClass)}>
                      Jam operasional
                    </p>
                    <p className={cn("text-sm font-semibold leading-relaxed", bodyTextClass)}>
                      {profile.open_time && profile.close_time
                        ? `${profile.open_time} — ${profile.close_time}`
                        : "Jam buka akan tampil di sini."}
                    </p>
                    <p className={cn("text-xs", lowContrastTextClass)}>
                      Customer bisa lanjut booking atau hubungi bisnis lewat Bookinaja.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {mapSrc ? (
              <div className="overflow-hidden rounded-2xl border border-black/5 dark:border-white/10">
                <iframe
                  src={mapSrc}
                  className="h-64 w-full"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  title="Lokasi"
                />
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3">
              <a
                href="#catalog"
                onClick={(e) => {
                  const el = document.getElementById("catalog");
                  if (el) {
                    e.preventDefault();
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                    window.history.replaceState(null, "", "#catalog");
                  }
                }}
              >
                <Button
                  className="border-none text-white"
                  style={{ backgroundColor: primaryColor }}
                >
                  Lihat katalog
                </Button>
              </a>
              {profile.whatsapp_number ? (
                <a href={`https://wa.me/${profile.whatsapp_number}`} target="_blank" rel="noreferrer">
                  <Button variant="outline" className={cn("border-2 bg-transparent", socialButtonClass)}>Hubungi via WhatsApp</Button>
                </a>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <a
                href={`https://bookinaja.com/?utm_source=tenant_page&utm_medium=footer_link&utm_campaign=${encodeURIComponent(profile.slug || "tenant")}`}
                target="_blank"
                rel="noreferrer"
                className={cn("inline-flex items-center gap-2 text-sm font-semibold hover:underline", bodyTextClass)}
              >
                Buka bookinaja.com
                <ArrowUpRight size={14} />
              </a>
              {/* Email owner TIDAK ditampilkan ke publik (privasi). Login owner jadi
                  link kecil, bukan tombol utama. */}
              <Link
                href={getCentralAdminAuthUrl({
                  tenantSlug: profile.slug,
                  next: "/admin/dashboard",
                })}
                className={cn("block text-xs hover:underline", lowContrastTextClass)}
              >
                Masuk sebagai pemilik
              </Link>
            </div>
          </div>
        </div>

        {/* --- DYNAMIC BOTTOM BAR --- */}
        <div className={cn("mt-20 flex flex-col items-start justify-between gap-4 border-t pt-8 md:flex-row md:items-center", footerDividerClass)}>
          {/* Badge referral: tiap halaman tenant jadi saluran akuisisi
              (UTM per tenant supaya sumber lead terlacak). */}
          <a
            href={`https://bookinaja.com/?utm_source=tenant_page&utm_medium=footer_badge&utm_campaign=${encodeURIComponent(profile.slug || "tenant")}`}
            target="_blank"
            rel="noopener"
            className={cn("group flex flex-wrap items-center gap-x-2 gap-y-1 text-xs", lowContrastTextClass)}
          >
            <span className="flex items-center gap-2 font-bold uppercase tracking-[0.18em] text-[10px]">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: primaryColor }} />
              Booking via Bookinaja
            </span>
            <span className="font-semibold underline-offset-2 group-hover:underline">
              · Punya usaha? Buat halaman booking gratis →
            </span>
          </a>

          <div className={cn("flex items-center gap-5 text-[10px] font-bold uppercase tracking-[0.18em]", lowContrastTextClass)}>
            {/* Legal milik tenant (fallback ke kebijakan platform bila belum diisi).
                Pakai route tenant /t/<slug>/* agar tak 404 di konteks tenant. */}
            <Link href={profile.slug ? `/t/${profile.slug}/privacy` : "/privacy"}>Privacy</Link>
            <Link href={profile.slug ? `/t/${profile.slug}/terms` : "/terms"}>Terms</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
