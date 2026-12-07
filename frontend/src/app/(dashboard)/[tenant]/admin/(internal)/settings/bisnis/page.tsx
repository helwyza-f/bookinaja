"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  BarChart3,
  Brush,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Eye,
  EyeOff,
  IdCard,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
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
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { BasicProfileSection } from "./sections/basic-profile-section";
import { BusinessInfoSection } from "./sections/business-info-section";
import { ThemeSection } from "./sections/theme-section";
import { LegalSection } from "./sections/legal-section";
import { ContactLocationSection } from "./sections/contact-location-section";
import { GooglePlaceCard } from "./sections/google-place-card";
import { LandingContentSection } from "./sections/landing-content-section";
import { MediaSection } from "./sections/media-section";
import { OperationsSection } from "./sections/operations-section";
import { SeoSection } from "./sections/seo-section";
import { AnalyticsSection } from "./sections/analytics-section";
import PageBuilderPage from "../page-builder/page";
import BookingQuestionsPage from "../booking-questions/page";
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
// urutan & label mengikuti mobile. Phase 1 - wire ke editor web yang sudah ada;
// Tema & Syarat/Privasi (preset/radius & legal) menyusul di Phase 2.
type Tile = {
  // sectionId = buka editor in-page (reuse komponen). href = navigasi route.
  // soon = Phase 2 (editor belum ada di web).
  sectionId?: string;
  href?: string;
  soon?: boolean;
  // Hanya untuk usaha yang menerima booking (bukan mode kasir saja).
  bookingOnly?: boolean;
  doneKey?: string;
  title: string;
  sub: string;
  icon: LucideIcon;
};

const TILES: Tile[] = [
  { sectionId: "analytics", title: "Analitik", sub: "Pengunjung, asal pengunjung & booking dari website", icon: BarChart3 },
  { sectionId: "business-info", doneKey: "business-info", title: "Info usaha", sub: "Nama, bidang usaha, wilayah & titik lokasi", icon: Store },
  { sectionId: "theme", doneKey: "theme", title: "Warna & tema", sub: "Preset tampilan, warna aksen & sudut", icon: Brush },
  { sectionId: "media-gallery", doneKey: "media-gallery", title: "Logo & foto", sub: "Logo, foto banner & galeri", icon: Palette },
  { sectionId: "landing-header", doneKey: "landing-header", title: "Hero & tentang", sub: "Slogan, headline, cerita usaha & keunggulan", icon: IdCard },
  { sectionId: "builder", title: "Susun halaman", sub: "Urutan section, layout tiap section & pratinjau", icon: LayoutDashboard },
  { sectionId: "booking-form", bookingOnly: true, title: "Form booking", sub: "Pertanyaan yang diisi pelanggan saat booking", icon: ListChecks },
  { sectionId: "contact-location", doneKey: "contact-location", title: "Kontak & sosial", sub: "Alamat, WhatsApp, Instagram, TikTok & peta", icon: LayoutGrid },
  { sectionId: "operations", doneKey: "operations", title: "Jam buka", sub: "Jam buka/tutup atau buka 24 jam", icon: Clock },
  { sectionId: "seo", doneKey: "seo", title: "Tampil di Google", sub: "Judul & deskripsi di hasil Google dan saat link dibagikan", icon: Compass },
  { sectionId: "legal", title: "Syarat & privasi", sub: "Opsional: kosong = ikut kebijakan Bookinaja", icon: Scale },
];

export default function BusinessSettingsPage() {
  const [profile, setProfile] = useState<TenantProfile>(defaultTenantProfile);
  const [summary, setSummary] = useState<OnboardingSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  // null = tampilkan hub; id section = layar fokus.
  // Tab/section terbuka. Awalnya dari ?section= (id tab ATAU id langkah
  // onboarding, mis. dari kartu "Siapkan usahamu" di dashboard).
  const [rawActive, setActive] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("section"),
  );
  const isDesktop = useIsDesktop();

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
      // Tema sumbernya page-builder (bukan /admin/profile).
      const pbTheme = await api
        .get("/admin/page-builder")
        .then((r) => r.data?.theme)
        .catch(() => undefined);
      setProfile({
        ...defaultTenantProfile,
        ...(profileRes.data || {}),
        ...(pbTheme ? { theme: pbTheme } : {}),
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
        // Tema disimpan di page-builder (PUT /admin/profile mengabaikan
        // "theme") - paritas business_theme_screen mobile.
        if (sectionKey === "theme" && patch.theme) {
          const pb = (await api.get("/admin/page-builder")).data || {};
          const theme = { ...(pb.theme || {}), ...patch.theme };
          await api.put("/admin/page-builder", {
            page: pb.page,
            theme,
            booking_form: pb.booking_form || {},
          });
          setProfile((p) => ({ ...p, theme }));
          toast.success("Tema berhasil disimpan");
          return;
        }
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
          // Lokasi ada di Informasi Usaha → kartu profil Google Bisnis di bawahnya.
          return (
            <div className="space-y-4">
              <BusinessInfoSection {...common} saving={savingKey === "info"} onSave={(patch) => void saveSection("info", patch)} />
              <GooglePlaceCard key={`${profile.latitude ?? ""},${profile.longitude ?? ""}`} hasPin={profile.latitude != null && profile.longitude != null} onLocationChanged={() => void fetchData("refresh")} />
            </div>
          );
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
        case "analytics":
          return <AnalyticsSection />;
        case "booking-form":
          return <BookingQuestionsPage />;
        case "builder":
          return <PageBuilderPage />;
        case "legal":
          return <LegalSection {...common} saving={false} onSave={() => {}} />;
        default:
          return null;
      }
    },
    [profile, savingKey, saveSection, fetchData],
  );

  const tiles = TILES.filter(
    (t) => !t.bookingOnly || profile.booking_form_config?.app_mode !== "pos_only",
  );

  // Progress langkah wajib (dari onboarding-summary) - strip tipis di atas.
  const requiredSteps = (summary?.steps || []).filter((s) => s.required);
  const doneSteps = requiredSteps.filter((s) => s.complete).length;
  const nextStep = requiredSteps.find((s) => !s.complete);
  // Id langkah onboarding (backend) → tab. "identity" = deskripsi + kontak WA:
  // buka Kontak dulu bila kontak belum lengkap, selain itu Hero & tentang.
  const tileForStep = (id?: string | null): string | undefined => {
    if (!id) return undefined;
    const mapped =
      id === "business_info"
        ? "business-info"
        : id === "visual"
          ? "media-gallery"
          : id === "identity"
            ? doneById["contact-location"]
              ? "landing-header"
              : "contact-location"
            : id;
    return tiles.find((t) => t.sectionId === mapped || t.doneKey === mapped)?.sectionId;
  };
  const active = rawActive ? (tileForStep(rawActive) ?? null) : null;
  const progress =
    requiredSteps.length > 0 && !(isPublished && doneSteps === requiredSteps.length) ? (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            {doneSteps}/{requiredSteps.length} langkah wajib
            {nextStep ? (
              <>
                {" · Berikutnya: "}
                {tileForStep(nextStep.id) ? (
                  <button
                    type="button"
                    onClick={() => setActive(tileForStep(nextStep.id)!)}
                    className="font-medium text-[var(--bookinaja-700)] hover:underline dark:text-[var(--bookinaja-200)]"
                  >
                    {nextStep.label}
                  </button>
                ) : (
                  <Link href={nextStep.href} className="font-medium text-[var(--bookinaja-700)] hover:underline dark:text-[var(--bookinaja-200)]">
                    {nextStep.label}
                  </Link>
                )}
              </>
            ) : canPublish && !isPublished ? (
              " · Siap diterbitkan"
            ) : null}
          </span>
          <span className="tabular-nums text-slate-400">
            {Math.round((doneSteps / requiredSteps.length) * 100)}%
          </span>
        </div>
        <div
          className="h-1 overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={requiredSteps.length}
          aria-valuenow={doneSteps}
          aria-label="Progress langkah wajib"
        >
          <div
            className="h-full rounded-full bg-[var(--bookinaja-500)] transition-[width]"
            style={{ width: `${(doneSteps / requiredSteps.length) * 100}%` }}
          />
        </div>
      </div>
    ) : null;

  if (loading) {
    return <BusinessSettingsSkeleton />;
  }

  // --- Desktop (≥1024px): tab satu baris (geser + panah) + konten ---
  if (isDesktop) {
    // Belum tayang → buka langkah wajib pertama yang belum lengkap, bukan Analitik.
    const firstIncomplete = tiles.find((t) => t.doneKey && !doneById[t.doneKey])?.sectionId;
    const current = active ?? (isPublished ? "analytics" : firstIncomplete || "analytics");
    const meta = tiles.find((t) => t.sectionId === current);
    return (
      <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pb-16 pt-2 lg:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">Website</h1>
            <p className="mt-1 truncate text-sm text-slate-500 dark:text-slate-400">
              {publicUrl ? publicUrl.replace("https://", "") : "Atur bagaimana bisnismu tampil & ditemukan pelanggan."}
              {" · "}
              {isPublished ? "Tayang" : "Belum tayang"}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            {canPublish && publicUrl ? (
              <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
                <a href={`${publicUrl}?preview=1`} target="_blank" rel="noreferrer">
                  Pratinjau <Eye className="ml-1.5 h-4 w-4" />
                </a>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={isPublished ? "outline" : "default"}
              className="h-9 rounded-xl"
              onClick={() => void togglePublish()}
              disabled={publishing || (!isPublished && !canPublish)}
              title={!isPublished && !canPublish ? "Lengkapi semua area wajib dulu" : undefined}
            >
              {publishing ? "Memproses…" : isPublished ? "Sembunyikan" : "Terbitkan"}
              {isPublished ? <EyeOff className="ml-1.5 h-4 w-4" /> : <Send className="ml-1.5 h-4 w-4" />}
            </Button>
          </div>
        </div>
        {progress}
        <ScrollTabs activeKey={current}>
          {tiles.filter((t) => t.sectionId).map((t) => {
            const selected = t.sectionId === current;
            const done = t.doneKey ? doneById[t.doneKey] : false;
            const todo = Boolean(t.doneKey) && !done;
            return (
              <button
                key={t.sectionId}
                type="button"
                role="tab"
                data-tab-key={t.sectionId}
                aria-selected={selected}
                onClick={() => setActive(t.sectionId!)}
                className={cn(
                  "-mb-px inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm transition",
                  selected
                    ? "border-[var(--bookinaja-600)] font-semibold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]"
                    : "border-transparent text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white",
                )}
              >
                {t.title}
                {done ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="lengkap" /> : null}
                {todo ? <span className="h-1.5 w-1.5 rounded-full bg-orange-400" aria-label="belum lengkap" /> : null}
              </button>
            );
          })}
        </ScrollTabs>
        {meta ? <p className="text-sm text-slate-500 dark:text-slate-400">{meta.sub}</p> : null}
        <div role="tabpanel" className={current === "builder" ? "" : "max-w-3xl"}>
          {renderSection(current)}
        </div>
      </div>
    );
  }

  // --- Layar fokus (detail satu area) ---
  const activeMeta = active ? tiles.find((t) => t.sectionId === active) : null;
  if (activeMeta && active) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 px-3 pb-16 pt-2 md:px-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setActive(null)}
            className="h-9 w-9 shrink-0 rounded-xl"
            aria-label="Kembali ke Website"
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

  // --- Hub (daftar tile) - mirror business_profile_hub mobile ---
  // Pratinjau aktif (gradient, bisa diklik) hanya bila profil wajib lengkap
  // (can_publish). Sebelum itu grey & tak bisa dibuka.
  const canPreview = canPublish;

  // Publikasi kecil (tak ada di hub mobile tapi penting di web) + Page Builder
  // dipindah ke tile "Halaman landing".
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-3 pb-16 pt-2 md:px-4">
      {/* Header ringkas (mirror mobile): judul + subtitle. */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Website
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            Atur bagaimana bisnismu tampil & ditemukan pelanggan.
          </p>
        </div>
        {/* Terbitkan/Sembunyikan - kontrol ringkas (fungsi web, dipertahankan). */}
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

      {progress}

      {/* Kartu Pratinjau halaman - gradient saat siap, grey saat belum. */}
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
        {tiles.map((t) => {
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
    <div className="mx-auto w-full max-w-2xl space-y-4 px-3 pb-16 pt-2 md:px-4">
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

// true di layar ≥1024px → tampilan tab; di bawahnya hub daftar → layar fokus.
function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return desktop;
}

// Tab satu baris yang bisa digeser (seperti BookPhoto), plus panah ‹ › dan
// efek pudar di tepi supaya jelas masih ada tab lain. Tab aktif digeser ke
// area terlihat otomatis.
function ScrollTabs({ activeKey, children }: { activeKey: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [update]);

  useEffect(() => {
    const tab = ref.current?.querySelector<HTMLElement>(`[data-tab-key="${activeKey}"]`);
    tab?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [activeKey]);

  const nudge = (dir: 1 | -1) =>
    ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.6, behavior: "smooth" });

  const arrow =
    "absolute top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm hover:text-slate-950 dark:border-white/10 dark:bg-slate-950 dark:text-slate-300";

  return (
    <div className="relative border-b border-slate-200 dark:border-white/10">
      {edges.left ? (
        <>
          <div className="pointer-events-none absolute inset-y-0 left-0 z-[5] w-16 bg-gradient-to-r from-[var(--admin-page)] to-transparent" />
          <button type="button" aria-label="Tab sebelumnya" onClick={() => nudge(-1)} className={cn(arrow, "left-0")}>
            <ChevronLeft className="h-4 w-4" />
          </button>
        </>
      ) : null}
      <div ref={ref} role="tablist" aria-label="Bagian website" className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
      {edges.right ? (
        <>
          <div className="pointer-events-none absolute inset-y-0 right-0 z-[5] w-16 bg-gradient-to-l from-[var(--admin-page)] to-transparent" />
          <button type="button" aria-label="Tab berikutnya" onClick={() => nudge(1)} className={cn(arrow, "right-0")}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </>
      ) : null}
    </div>
  );
}
