"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Brush,
  Check,
  ChevronRight,
  Clock,
  Compass,
  Eye,
  EyeOff,
  IdCard,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  Maximize2,
  Palette,
  Scale,
  Send,
  Store,
  type LucideIcon,
} from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { BasicProfileSection } from "./sections/basic-profile-section";
import { BusinessInfoSection } from "./sections/business-info-section";
import { ThemeSection } from "./sections/theme-section";
import { LegalSection } from "./sections/legal-section";
import { ContactLocationSection } from "./sections/contact-location-section";
import { LandingContentSection } from "./sections/landing-content-section";
import { MediaSection } from "./sections/media-section";
import { OperationsSection } from "./sections/operations-section";
import { SeoSection } from "./sections/seo-section";
import {
  defaultTenantProfile,
  type TenantProfile,
} from "./sections/types";

type OnboardingStep = {
  id: string;
  label: string;
  description: string;
  href: string;
  complete: boolean;
  required: boolean;
};

type OnboardingSummaryResponse = {
  progress_percent?: number;
  steps?: OnboardingStep[];
  // Gerbang publikasi (mirror business_profile_hub mobile): is_published = tampil
  // ke pelanggan; can_publish = semua area wajib sudah terpenuhi.
  is_published?: boolean;
  can_publish?: boolean;
};

// Hub Profil Bisnis (mirror business_profile_hub mobile): tile per *intent*,
// urutan & label mengikuti mobile. Phase 1 — wire ke editor web yang sudah ada;
// Tema & Syarat/Privasi (preset/radius & legal) menyusul di Phase 2.
type Tile = {
  // sectionId = buka editor in-page (reuse komponen). href = navigasi route.
  // soon = Phase 2 (editor belum ada di web).
  sectionId?: string;
  href?: string;
  soon?: boolean;
  doneKey?: string;
  title: string;
  sub: string;
  icon: LucideIcon;
};

const TILES: Tile[] = [
  { sectionId: "business-info", doneKey: "business-info", title: "Informasi Usaha", sub: "Nama, bidang usaha, wilayah, lokasi & pemilik", icon: Store },
  { sectionId: "landing-header", doneKey: "landing-header", title: "Identitas dasar", sub: "Slogan, tentang, kontak, hero & keunggulan", icon: IdCard },
  { sectionId: "contact-location", doneKey: "contact-location", title: "Konten halaman", sub: "Tombol booking, media sosial, galeri & section", icon: LayoutGrid },
  { sectionId: "media-gallery", doneKey: "media-gallery", title: "Branding", sub: "Logo & banner", icon: Palette },
  { sectionId: "operations", doneKey: "operations", title: "Jam operasional", sub: "Jam buka/tutup atau buka 24 jam", icon: Clock },
  { sectionId: "theme", doneKey: "theme", title: "Tema", sub: "Preset, warna aksen, sudut tampilan", icon: Brush },
  { href: "/admin/page-builder", title: "Halaman landing", sub: "Susun & atur section booking site", icon: LayoutDashboard },
  { sectionId: "legal", title: "Syarat & Privasi", sub: "Opsional — kosong = ikut kebijakan Bookinaja", icon: Scale },
  { sectionId: "seo", doneKey: "seo", title: "Biar ditemukan", sub: "Judul & deskripsi biar ditemukan", icon: Compass },
];

export default function BusinessSettingsPage() {
  const [profile, setProfile] = useState<TenantProfile>(defaultTenantProfile);
  const [summary, setSummary] = useState<OnboardingSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  // null = tampilkan hub; id section = layar fokus.
  const [active, setActive] = useState<string | null>(null);

  const fetchData = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    if (mode === "refresh") {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [profileRes, summaryRes] = await Promise.all([
        api.get<TenantProfile>("/admin/profile"),
        api.get<OnboardingSummaryResponse>("/admin/tenant/onboarding-summary"),
      ]);
      setProfile({
        ...defaultTenantProfile,
        ...(profileRes.data || {}),
      });
      setSummary(summaryRes.data || null);
    } catch {
      toast.error("Gagal memuat setup bisnis tenant");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const saveSection = useCallback(
    async (sectionKey: string, patch: Partial<TenantProfile>) => {
      setSavingKey(sectionKey);
      try {
        const nextProfile = { ...profile, ...patch };
        const res = await api.put("/admin/profile", nextProfile);
        setProfile({
          ...defaultTenantProfile,
          ...(res.data?.data || nextProfile),
        });
        toast.success("Perubahan bisnis berhasil disimpan");
        const summaryRes = await api.get<OnboardingSummaryResponse>(
          "/admin/tenant/onboarding-summary",
        );
        setSummary(summaryRes.data || null);
      } catch {
        toast.error("Gagal menyimpan perubahan bisnis");
      } finally {
        setSavingKey(null);
      }
    },
    [profile],
  );

  const publicUrl = useMemo(() => {
    if (!profile.slug) return "";
    return `https://${profile.slug}.bookinaja.com`;
  }, [profile.slug]);

  // Tampil di Jelajah Bookinaja (unlisted bila mati): halaman tetap bisa dibuka
  // lewat link (IG/WA), tapi tak muncul di Jelajah & tak diindeks Google.
  const discoverListed = profile.discover_listed !== false;
  const [listingBusy, setListingBusy] = useState(false);
  const toggleDiscoverListed = useCallback(async (value: boolean) => {
    setListingBusy(true);
    setProfile((p) => ({ ...p, discover_listed: value }));
    try {
      await api.post("/admin/tenant/discover-listed", { listed: value });
      toast.success(value ? "Bisnis tampil di Jelajah Bookinaja" : "Bisnis disembunyikan dari Jelajah — link tetap aktif");
    } catch {
      setProfile((p) => ({ ...p, discover_listed: !value }));
      toast.error("Gagal menyimpan");
    } finally {
      setListingBusy(false);
    }
  }, []);

  const isPublished = Boolean(summary?.is_published);
  const canPublish = Boolean(summary?.can_publish);

  // Terbitkan / sembunyikan bisnis ke pelanggan (parity tombol di mobile).
  const togglePublish = useCallback(async () => {
    const next = !isPublished;
    if (next && !canPublish) {
      toast.error("Lengkapi dulu semua area wajib sebelum menerbitkan.");
      return;
    }
    setPublishing(true);
    try {
      await api.post(next ? "/admin/tenant/publish" : "/admin/tenant/unpublish");
      toast.success(
        next ? "Bisnis berhasil diterbitkan" : "Bisnis disembunyikan dari pelanggan",
      );
      const summaryRes = await api.get<OnboardingSummaryResponse>(
        "/admin/tenant/onboarding-summary",
      );
      setSummary(summaryRes.data || null);
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data
        ?.message;
      toast.error(msg || (next ? "Gagal menerbitkan bisnis" : "Gagal menyembunyikan bisnis"));
    } finally {
      setPublishing(false);
    }
  }, [isPublished, canPublish]);

  const doneById = useMemo<Record<string, boolean>>(
    () => ({
      "business-info": Boolean(
        profile.name && profile.province && profile.city && profile.district,
      ),
      "landing-header": Boolean(
        profile.slogan && profile.tagline && profile.about_us && profile.features?.length,
      ),
      "media-gallery": Boolean(profile.logo_url && profile.banner_url),
      "basic-profile": Boolean(
        profile.name && profile.slug && profile.business_category && profile.business_type,
      ),
      "contact-location": Boolean(
        profile.address &&
          profile.whatsapp_number &&
          (profile.instagram_url || profile.tiktok_url || profile.map_iframe_url),
      ),
      operations: Boolean(
        profile.open_time && profile.close_time && profile.timezone && profile.primary_color,
      ),
      seo: Boolean(profile.meta_title && profile.meta_description),
      theme: Boolean(profile.theme?.accent_color || profile.theme?.preset),
    }),
    [profile],
  );

  const renderSection = useCallback(
    (id: string): ReactNode => {
      const common = { profile } as const;
      switch (id) {
        case "business-info":
          return <BusinessInfoSection {...common} saving={savingKey === "info"} onSave={(patch) => void saveSection("info", patch)} />;
        case "landing-header":
          return <LandingContentSection {...common} saving={savingKey === "content"} onSave={(patch) => void saveSection("content", patch)} />;
        case "media-gallery":
          return <MediaSection {...common} saving={savingKey === "media"} onSave={(patch) => void saveSection("media", patch)} />;
        case "basic-profile":
          return <BasicProfileSection {...common} saving={savingKey === "basic"} onSave={(patch) => void saveSection("basic", patch)} />;
        case "contact-location":
          return <ContactLocationSection {...common} saving={savingKey === "contact"} onSave={(patch) => void saveSection("contact", patch)} />;
        case "operations":
          return <OperationsSection {...common} saving={savingKey === "operations"} onSave={(patch) => void saveSection("operations", patch)} />;
        case "seo":
          return <SeoSection {...common} saving={savingKey === "seo"} onSave={(patch) => void saveSection("seo", patch)} />;
        case "theme":
          return <ThemeSection {...common} saving={savingKey === "theme"} onSave={(patch) => void saveSection("theme", patch)} />;
        case "legal":
          return <LegalSection {...common} saving={false} onSave={() => {}} />;
        default:
          return null;
      }
    },
    [profile, savingKey, saveSection],
  );

  if (loading) {
    return <BusinessSettingsSkeleton />;
  }

  // --- Layar fokus (detail satu area) ---
  const activeMeta = active ? TILES.find((t) => t.sectionId === active) : null;
  if (activeMeta && active) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 pb-16">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setActive(null)}
            className="h-9 w-9 shrink-0 rounded-xl"
            aria-label="Kembali ke Profil Bisnis"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
              {activeMeta.title}
            </h1>
            <p className="truncate text-sm text-slate-500 dark:text-slate-400">{activeMeta.sub}</p>
          </div>
        </div>
        {renderSection(active)}
      </div>
    );
  }

  // --- Hub (daftar tile) — mirror business_profile_hub mobile ---
  // Pratinjau aktif (gradient, bisa diklik) hanya bila profil wajib lengkap
  // (can_publish). Sebelum itu grey & tak bisa dibuka.
  const canPreview = canPublish;

  // Publikasi kecil (tak ada di hub mobile tapi penting di web) + Page Builder
  // dipindah ke tile "Halaman landing".
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 pb-16">
      {/* Header ringkas (mirror mobile): judul + subtitle. */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Profil Bisnis
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            Atur bagaimana bisnismu tampil & ditemukan pelanggan.
          </p>
        </div>
        {/* Terbitkan/Sembunyikan — kontrol ringkas (fungsi web, dipertahankan). */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 shrink-0 rounded-xl"
          onClick={() => void togglePublish()}
          disabled={publishing || (!isPublished && !canPublish)}
          title={!isPublished && !canPublish ? "Lengkapi semua area wajib dulu" : undefined}
        >
          {publishing ? "Memproses…" : isPublished ? "Sembunyikan" : "Terbitkan"}
          {isPublished ? <EyeOff className="ml-1.5 h-4 w-4" /> : <Send className="ml-1.5 h-4 w-4" />}
        </Button>
      </div>

      {isPublished && (
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Tampil di Jelajah Bookinaja</div>
            <div className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {discoverListed
                ? "Bisnismu bisa ditemukan pelanggan baru di Jelajah Bookinaja & Google."
                : "Disembunyikan dari Jelajah & Google. Pelanggan tetap bisa booking lewat link yang kamu bagikan (IG, WA)."}
            </div>
          </div>
          <Switch checked={discoverListed} disabled={listingBusy} onCheckedChange={(v) => void toggleDiscoverListed(v)} />
        </div>
      )}

      {/* Kartu Pratinjau halaman — gradient saat siap, grey saat belum. */}
      {canPreview && publicUrl ? (
        <a
          href={`${publicUrl}?preview=1`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-3.5 rounded-2xl bg-gradient-to-br from-[var(--bookinaja-600)] to-[#6E93FF] p-4 text-white shadow-[0_8px_18px_-6px_rgba(47,107,255,0.45)] transition active:scale-[0.99]"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
            <Eye className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">Pratinjau halaman</div>
            <div className="mt-0.5 text-xs text-white/85">
              Lihat tampilan halaman publik seperti yang dilihat pelanggan.
            </div>
          </div>
          <Maximize2 className="h-5 w-5 shrink-0" />
        </a>
      ) : (
        <div className="flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.03]">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-slate-400 dark:bg-slate-900">
            <Lock className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-slate-500 dark:text-slate-300">Pratinjau halaman</div>
            <div className="mt-0.5 text-xs text-slate-400">
              Lengkapi Identitas & Branding dulu untuk bisa melihat pratinjau.
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-2.5">
        {TILES.map((t) => {
          const Icon = t.icon;
          const done = t.doneKey ? doneById[t.doneKey] : false;
          const inner = (
            <>
              <div
                className={cn(
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                  t.soon
                    ? "bg-slate-100 text-slate-400 dark:bg-white/5 dark:text-slate-500"
                    : "bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]",
                )}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-950 dark:text-white">{t.title}</span>
                  {done ? (
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      <Check className="h-3 w-3" />
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{t.sub}</p>
              </div>
              {t.soon ? (
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-white/5 dark:text-slate-400">
                  Segera
                </span>
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600 dark:group-hover:text-slate-300" />
              )}
            </>
          );
          const cls =
            "group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-left shadow-sm transition dark:border-slate-800 dark:bg-slate-950";
          const hover = "hover:border-[var(--bookinaja-300)] hover:shadow-md dark:hover:border-[rgba(74,141,255,0.35)]";

          if (t.href) {
            return (
              <Link key={t.title} href={t.href} className={cn(cls, hover)}>
                {inner}
              </Link>
            );
          }
          if (t.soon) {
            return (
              <div key={t.title} className={cn(cls, "cursor-default opacity-70")} aria-disabled>
                {inner}
              </div>
            );
          }
          return (
            <button key={t.title} type="button" onClick={() => setActive(t.sectionId!)} className={cn(cls, hover)}>
              {inner}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BusinessSettingsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 pb-16">
      <Skeleton className="h-32 rounded-2xl" />
      <div className="grid gap-2.5">
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
      </div>
    </div>
  );
}
