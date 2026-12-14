"use client";

import { useEffect, useState } from "react";
import { SearchX } from "lucide-react";
import { useParams } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import api from "@/lib/api";
import { selfOrderSpotCap } from "@/lib/category-taxonomy";
import { formatTableLabel } from "@/lib/table-label";
import { LandingBuilderRenderer, getThemeVisuals } from "@/components/tenant/public/landing/builder-renderer";
import { MenuOrderProvider } from "@/components/tenant/public/landing/menu-order";
import { MenuSectionBody } from "@/components/tenant/public/landing/menu-section";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { clearTenantSession } from "@/lib/tenant-session";
import { useTenant } from "@/context/tenant-context";
import {
  appModeFromConfig,
  extractBuilderMenuPayload,
  extractBuilderResourcesPayload,
  normalizeThemeConfig,
} from "@/lib/page-builder";

const fetcher = (url: string) => api.get(url).then((res) => res.data);

export default function TenantPublicLanding() {
  const { tenant: tenantSlug } = useParams();
  // Mode pratinjau owner (dibuka dari app via ?preview=1). Hanya di mode ini
  // slot ditandai label lokasi - TIDAK bocor ke customer. Dibaca dari
  // window (bukan useSearchParams) agar tak memicu CSR-bailout saat prerender.
  const [editorPreview, setEditorPreview] = useState(false);
  // Flag URL (preview/table) dibaca di useEffect → belum diketahui saat render
  // pertama. Tanpa penanda ini, gerbang "belum tayang" sempat KEDIP sebelum
  // ?preview=1 terbaca. Tunda keputusan gerbang sampai flag selesai dibaca.
  const [flagsResolved, setFlagsResolved] = useState(false);
  // Token meja dari QR (?table=<qr_token>) → order dine-in terikat meja (Fase 2).
  const [tableToken, setTableToken] = useState<string>("");
  // Label meja hasil resolve (mis. "Meja 1") → tampil sebagai konteks dine-in.
  const [table, setTable] = useState<{
    tenant_id: string;
    table_label: string;
    allows_dinein: boolean;
  } | null>(null);
  const [tableResolved, setTableResolved] = useState(false);
  useEffect(() => {
    // Init sekali dari URL saat mount (window tak tersedia saat SSR). setState
    // sinkron di sini disengaja & aman - hanya jalan sekali, bukan cascade.
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditorPreview(params.get("preview") === "1");
    setTableToken((params.get("table") || "").trim());
    setFlagsResolved(true);
  }, []);

  useEffect(() => {
    if (!tableToken) return;
    let cancelled = false;
    api.get(`/public/customer/tables/${encodeURIComponent(tableToken)}`)
      .then(({ data }) => { if (!cancelled) setTable(data); })
      .catch(() => { if (!cancelled) setTable(null); })
      .finally(() => { if (!cancelled) setTableResolved(true); });
    return () => { cancelled = true; };
  }, [tableToken]);

  const { mutate } = useSWRConfig();
  const { profile: initialProfile } = useTenant();

  // 1. FETCH PROFILE (Guard logic)
  const {
    data: freshProfile,
    error: profileError,
    isLoading: loadingProfile,
  } = useSWR(tenantSlug ? "/public/site" : null, fetcher, {
    fallbackData: initialProfile ?? undefined,
    revalidateOnFocus: true,
    revalidateOnMount: !initialProfile,
    dedupingInterval: 1000,
  });

  const resolvedProfile = freshProfile ?? initialProfile ?? null;

  // 2. FETCH RESOURCES
  const { data: resourceData, isLoading: loadingResources } = useSWR(
    resolvedProfile?.id && flagsResolved && !tableToken ? "/public/resources" : null,
    fetcher,
    { dedupingInterval: 1000 },
  );

  const resources = extractBuilderResourcesPayload(resourceData);

  // app_mode & status tayang F&B menentukan blok commerce + gate landing pos_only.
  const appMode = appModeFromConfig(
    (resolvedProfile?.booking_form_config as { app_mode?: unknown } | undefined) ?? null,
  );
  const fnbPublished = resolvedProfile?.fnb_published === true;
  // Menu hanya relevan untuk tenant F&B (pos_only / booking_pos).
  const wantsMenu = appMode === "pos_only" || appMode === "booking_pos";

  // 3. FETCH MENU (F&B) - hanya bila landing memuat blok menu.
  const menuTenantId = resolvedProfile?.id;
  const { data: menuData, error: menuError } = useSWR(
    menuTenantId && wantsMenu ? `/public/tenants/${menuTenantId}/menu` : null,
    fetcher,
    { dedupingInterval: 1000 },
  );
  const menuItems = extractBuilderMenuPayload(menuData);

  // Re-sync saat tab kembali aktif
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        mutate("/public/site");
        mutate("/public/resources");
      }
    };
    window.addEventListener("visibilitychange", handleVisibilityChange);
    return () =>
      window.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [mutate]);

  // --- RENDERING CONDITIONS ---

  // Loading State: Tampilkan Skeleton agar UX mulus
  if (loadingProfile && !resolvedProfile) {
    return <FullPageSkeleton />;
  }

  // Error State: Data 404 atau Error Koneksi
  if (profileError || !resolvedProfile) {
    return <NotFoundUI />;
  }

  if (!flagsResolved) return <FullPageSkeleton />;

  // QR opens the ordering surface directly, independently of landing blocks.
  if (tableToken && !editorPreview) {
    if (!tableResolved) return <FullPageSkeleton />;
    const matchedTable = table?.tenant_id === String(resolvedProfile.id) ? table : null;
    const tableLabel = formatTableLabel(matchedTable?.table_label || "", selfOrderSpotCap(resolvedProfile.business_category));
    const canOrder = Boolean(matchedTable?.allows_dinein && fnbPublished && wantsMenu);
    const theme = normalizeThemeConfig(resolvedProfile.landing_theme_config, resolvedProfile.primary_color);
    const visuals = getThemeVisuals(theme);
    return (
      <main className="min-h-dvh bg-white px-4 pb-28 pt-6 font-plus-jakarta dark:bg-[#050505]">
        <div className="mx-auto max-w-4xl">
          <h1 className="mb-4 text-2xl font-bold text-slate-900 dark:text-white">{resolvedProfile.name}</h1>
          {!matchedTable || menuError ? (
            <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
              {menuError
                ? "Menu belum bisa dimuat. Coba muat ulang halaman atau hubungi staf."
                : "Meja tidak dapat diverifikasi. Scan ulang QR meja atau hubungi staf."}
            </p>
          ) : !canOrder ? (
            <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
              {tableLabel ? `${tableLabel}. ` : ""}
              Pesan lewat QR sedang tidak tersedia. Hubungi staf untuk memesan.
            </p>
          ) : menuData === undefined ? (
            <Skeleton className="h-36 w-full rounded-xl" />
          ) : (
            <MenuOrderProvider
              primaryColor={theme.primary_color}
              config={{
                enabled: true,
                tenantId: String(resolvedProfile.id),
                tenantSlug: typeof tenantSlug === "string" ? tenantSlug : undefined,
                tableToken,
                tableLabel,
                paymentTiming: resolvedProfile.self_order_payment_timing,
              }}
            >
              <MenuSectionBody
                items={menuItems}
                variant="grouped"
                showUnavailable
                showPrices
                orderHint="none"
                primaryColor={theme.primary_color}
                preset={theme.preset}
                radiusStyle={theme.radius_style}
                previewMode="desktop"
                themeVisuals={visuals}
              />
            </MenuOrderProvider>
          )}
        </div>
      </main>
    );
  }

  // Gate landing terpadu: tayang bila LIVE di salah satu kanal -
  //   • is_published → halaman publik tenant. Untuk booking = etalase booking,
  //     untuk pos_only = ETALASE KATALOG (menu) tanpa order online.
  //   • fnb_published → "Makan di tempat" (self-order QR/app). Ini juga
  //     otomatis menayangkan halaman + mengaktifkan order di landing.
  // Tenant yang belum tayang di kanal apa pun diblok (bukan placeholder) agar
  // tak ter-indeks; owner preview (?preview=1) tetap bisa melihat. Lihat
  // landing-menu-section-spec §6.
  const isPublished = resolvedProfile.is_published === true;
  const landingLive = isPublished || fnbPublished;
  if (!landingLive && !editorPreview) {
    return <NotPublishedUI />;
  }

  // Success State: Data Siap
  return (
    <div className="min-h-screen bg-white font-plus-jakarta transition-colors duration-500 dark:bg-[#050505]">
      <LandingBuilderRenderer
        profile={resolvedProfile}
        resources={loadingResources ? [] : resources}
        menuItems={menuItems}
        menuOrdering={
          // Order web aktif untuk tenant F&B yang tayang dine-in (fnb_published).
          // Landing umum menerima pesanan bawa pulang.
          wantsMenu && fnbPublished && !editorPreview
            ? {
                enabled: true,
                tenantId: String(resolvedProfile.id),
                tenantSlug: typeof tenantSlug === "string" ? tenantSlug : undefined,
                paymentTiming: resolvedProfile.self_order_payment_timing,
              }
            : null
        }
        // Tenant menerima order online? Bedakan landing pos mode katalog-saja
        // (etalase) dari mode bisa-order untuk banner ajakan yang tepat.
        acceptsOrders={fnbPublished}
        pageConfig={resolvedProfile?.landing_page_config}
        themeConfig={resolvedProfile?.landing_theme_config}
        bookingFormConfig={resolvedProfile?.booking_form_config}
        showFieldHints={editorPreview}
        embedded
      />
    </div>
  );
}

// Landing tenant yang belum tayang di kanal mana pun (booking is_published /
// F&B fnb_published). Sengaja sederhana & noindex-friendly - tidak membocorkan
// katalog/menu/detail bisnis.
function NotPublishedUI() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-white p-6 text-slate-900 dark:bg-[#050505] dark:text-white">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-2xl dark:bg-white/5">
          🏪
        </div>
        <div className="space-y-3">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Halaman belum tayang</h1>
          <p className="mx-auto max-w-sm text-sm leading-6 text-slate-500 dark:text-slate-400">
            Bisnis ini belum menayangkan halamannya. Coba lagi nanti.
          </p>
        </div>
        <Button asChild className="h-12 w-full max-w-xs rounded-xl">
          <Link href="/">Kembali ke beranda</Link>
        </Button>
      </div>
    </div>
  );
}

// --- INTERNAL HELPERS ---

function FullPageSkeleton() {
  return (
    <div className="min-h-screen bg-white dark:bg-[#050505] space-y-0">
      <div className="h-20 w-full px-6 flex items-center justify-between border-b dark:border-white/5">
        <Skeleton className="h-10 w-32 rounded-xl bg-slate-100 dark:bg-white/5" />
        <div className="flex gap-4">
          <Skeleton className="h-10 w-24 rounded-full bg-slate-100 dark:bg-white/5" />
          <Skeleton className="h-10 w-10 rounded-full bg-slate-100 dark:bg-white/5" />
        </div>
      </div>
      <div className="h-[70vh] w-full p-6 md:p-12 flex flex-col justify-end space-y-6">
        <Skeleton className="h-4 w-40 bg-slate-100 dark:bg-white/5" />
        <Skeleton className="h-24 md:h-48 w-full md:w-3/4 bg-slate-100 dark:bg-white/5" />
        <Skeleton className="h-16 w-64 rounded-full bg-slate-100 dark:bg-white/5" />
      </div>
    </div>
  );
}

function NotFoundUI() {
  const { cache, mutate } = useSWRConfig();

  // Quiet recovery: reset any stale tenant/session state, then reload. Framed to
  // the customer as a plain "try again" - no cache/session internals surfaced.
  const handleRetry = () => {
    clearTenantSession();
    mutate("/public/site", undefined, { revalidate: false });
    mutate("/public/resources", undefined, { revalidate: false });
    if (cache instanceof Map) cache.clear();
    window.location.reload();
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white p-6 text-slate-900 dark:bg-[#050505] dark:text-white">
      <div className="w-full max-w-md space-y-8 text-center animate-in fade-in duration-500">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 dark:bg-white/5">
          <SearchX className="h-8 w-8 text-slate-400 dark:text-slate-500" />
        </div>
        <div className="space-y-3">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
            Halaman ini tidak tersedia
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-6 text-slate-500 dark:text-slate-400">
            Halaman booking yang kamu tuju mungkin sudah ditutup, dipindahkan, atau tautannya kurang lengkap. Coba periksa kembali tautannya.
          </p>
        </div>
        <div className="flex flex-col items-center gap-3">
          <Button asChild className="h-12 w-full max-w-xs rounded-xl">
            <Link href="/">Kembali ke beranda</Link>
          </Button>
          <button
            onClick={handleRetry}
            className="text-sm font-medium text-slate-500 underline-offset-4 transition-colors hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-white"
          >
            Muat ulang halaman
          </button>
        </div>
      </div>
    </div>
  );
}
