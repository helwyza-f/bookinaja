"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  ExternalLink,
  EyeOff,
  Images,
  LayoutTemplate,
  MapPin,
  Search,
  Send,
  Store,
  type LucideIcon,
} from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { BasicProfileSection } from "./sections/basic-profile-section";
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

// Hub Profil Bisnis (mirror business_profile_hub mobile): tiap area = tile
// yang membuka layar fokus. Reuse komponen section apa adanya.
type SectionMeta = {
  id: string;
  saveKey: string;
  title: string;
  sub: string;
  icon: LucideIcon;
};

const SECTION_META: SectionMeta[] = [
  { id: "landing-header", saveKey: "content", title: "Konten halaman", sub: "Sorotan, section, & media sosial", icon: LayoutTemplate },
  { id: "media-gallery", saveKey: "media", title: "Branding & media", sub: "Logo, banner, & galeri", icon: Images },
  { id: "basic-profile", saveKey: "basic", title: "Identitas dasar", sub: "Nama, kategori, slogan, & tentang", icon: Store },
  { id: "contact-location", saveKey: "contact", title: "Kontak & lokasi", sub: "Alamat, WhatsApp, sosial, & peta", icon: MapPin },
  { id: "operations", saveKey: "operations", title: "Jam operasional", sub: "Jam buka/tutup, zona waktu, & warna", icon: Clock },
  { id: "seo", saveKey: "seo", title: "SEO & discovery", sub: "Judul & deskripsi biar ditemukan", icon: Search },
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
    }),
    [profile],
  );

  const completedCount = SECTION_META.filter((s) => doneById[s.id]).length;
  const onboardingProgress =
    summary?.progress_percent ??
    Math.round((completedCount / SECTION_META.length) * 100);
  const nextPendingStep = (summary?.steps || []).find((step) => !step.complete) || null;

  const renderSection = useCallback(
    (id: string): ReactNode => {
      const common = { profile } as const;
      switch (id) {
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
  const activeMeta = active ? SECTION_META.find((s) => s.id === active) : null;
  if (activeMeta) {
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
        {renderSection(activeMeta.id)}
      </div>
    );
  }

  // --- Hub (daftar tile) ---
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 pb-16">
      <Card className="rounded-2xl border-slate-200 bg-white px-4 py-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
              <span>Profil Bisnis</span>
              <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-600" />
              <span>{onboardingProgress}% siap</span>
              <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-600" />
              <span>{completedCount}/{SECTION_META.length} area</span>
              <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-600" />
              <span
                className={
                  isPublished
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }
              >
                {isPublished ? "Tayang" : "Belum tayang"}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
              Profil Bisnis
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Atur bagaimana bisnismu tampil & ditemukan pelanggan.
              {nextPendingStep?.label ? ` Fokus berikutnya: ${nextPendingStep.label}.` : ""}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 lg:justify-end">
            <Button asChild variant="outline" className="h-9 rounded-xl">
              <Link href="/admin/page-builder">
                Page Builder
                <LayoutTemplate className="ml-2 h-4 w-4" />
              </Link>
            </Button>
            {publicUrl ? (
              <Button asChild variant="outline" className="h-9 rounded-xl">
                <a href={publicUrl} target="_blank" rel="noreferrer">
                  Lihat Publik
                  <ExternalLink className="ml-2 h-4 w-4" />
                </a>
              </Button>
            ) : null}
            {isPublished ? (
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-xl"
                onClick={() => void togglePublish()}
                disabled={publishing}
              >
                {publishing ? "Memproses…" : "Sembunyikan"}
                <EyeOff className="ml-2 h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                className="h-9 rounded-xl"
                onClick={() => void togglePublish()}
                disabled={publishing || !canPublish}
                title={!canPublish ? "Lengkapi semua area wajib dulu" : undefined}
              >
                {publishing ? "Menerbitkan…" : "Terbitkan"}
                <Send className="ml-2 h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        <div className="mt-3 h-1.5 rounded-full bg-slate-100 dark:bg-white/10">
          <div
            className="h-full rounded-full bg-[var(--bookinaja-600)] transition-all"
            style={{ width: `${Math.max(onboardingProgress, 6)}%` }}
          />
        </div>
      </Card>

      <div className="grid gap-2.5">
        {SECTION_META.map((s) => {
          const done = doneById[s.id];
          const Icon = s.icon;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(s.id)}
              className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-left shadow-sm transition hover:border-[var(--bookinaja-300)] hover:shadow-md dark:border-slate-800 dark:bg-slate-950 dark:hover:border-[rgba(74,141,255,0.35)]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-950 dark:text-white">{s.title}</span>
                  {done ? (
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      <Check className="h-3 w-3" />
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{s.sub}</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600 dark:group-hover:text-slate-300" />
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
