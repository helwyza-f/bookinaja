"use client";

import { useEffect, useRef, useState } from "react";
import { SearchX } from "lucide-react";
import { useParams } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import api from "@/lib/api";
import { LandingBuilderRenderer } from "@/components/tenant/public/landing/builder-renderer";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { clearTenantSession } from "@/lib/tenant-session";
import { useTenant } from "@/context/tenant-context";
import {
  appModeFromConfig,
  extractBuilderMenuPayload,
  extractBuilderResourcesPayload,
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
  const [tableLabel, setTableLabel] = useState<string>("");
  useEffect(() => {
    // Init sekali dari URL saat mount (window tak tersedia saat SSR). setState
    // sinkron di sini disengaja & aman - hanya jalan sekali, bukan cascade.
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditorPreview(params.get("preview") === "1");
    setTableToken((params.get("table") || "").trim());
    setFlagsResolved(true);
  }, []);

  // Resolve token meja → label, agar customer melihat "Meja X" sepanjang alur.
  // Bila label sudah dioper apex via ?t_label= (jalur QR), pakai itu & lewati
  // fetch - hemat 1 resolve per scan.
  useEffect(() => {
    if (!tableToken) return;
    let cancelled = false;
    (async () => {
      const preLabel = (new URLSearchParams(window.location.search).get("t_label") || "").trim();
      if (preLabel) {
        if (!cancelled) setTableLabel(preLabel);
        return;
      }
      try {
        const res = await api.get(`/public/customer/tables/${encodeURIComponent(tableToken)}`);
        if (!cancelled) setTableLabel(String(res.data?.table_label || "").trim());
      } catch {
        /* token tak resolve → banner tetap generik "meja kamu" */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tableToken]);

  // Menu-first: datang dari QR meja → auto-scroll ke #menu sekali saja. Efek
  // scroll-nya di bawah, dipicu SETELAH data menu siap (bukan polling buta),
  // agar tak scroll sebelum blok menu ter-render. Ref ini menjaga sekali jalan.
  const didScrollToMenu = useRef(false);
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
    resolvedProfile?.id ? "/public/resources" : null,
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
  const { data: menuData } = useSWR(
    menuTenantId && wantsMenu ? `/public/tenants/${menuTenantId}/menu` : null,
    fetcher,
    { dedupingInterval: 1000 },
  );
  const menuItems = extractBuilderMenuPayload(menuData);

  // Auto-scroll ke #menu untuk kedatangan dari QR meja. Dipicu setelah data
  // menu siap (menuItems terisi) → blok menu pasti sudah ter-render. rAF
  // memberi satu frame agar layout final. Sekali saja (didScrollToMenu).
  useEffect(() => {
    if (didScrollToMenu.current) return;
    if (!tableToken || !flagsResolved || !wantsMenu) return;
    if (menuItems.length === 0) return;
    const raf = requestAnimationFrame(() => {
      const el = document.getElementById("menu");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        didScrollToMenu.current = true;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [tableToken, flagsResolved, wantsMenu, menuItems.length]);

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
    // Flag URL belum terbaca → jangan pastikan "belum tayang" dulu (bisa jadi
    // ini pratinjau owner ?preview=1). Tampilkan skeleton, bukan layar blok,
    // agar tak kedip. Lihat flagsResolved.
    if (!flagsResolved) {
      return <FullPageSkeleton />;
    }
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
          // Non-aktif di pratinjau owner. Meja dari ?table=; kosong = takeaway.
          wantsMenu && fnbPublished && !editorPreview
            ? {
                enabled: true,
                tenantId: String(resolvedProfile.id),
                tenantSlug: typeof tenantSlug === "string" ? tenantSlug : undefined,
                tableToken: tableToken || undefined,
                tableLabel: tableLabel || undefined,
              }
            : null
        }
        // Tenant menerima order online? Bedakan landing pos mode katalog-saja
        // (etalase) dari mode bisa-order untuk banner ajakan yang tepat.
        acceptsOrders={fnbPublished}
        // Datang dari scan QR meja (?table=) → biar banner menu sadar-meja saat
        // order online OFF (bukan katalog generik). Label meja untuk teks banner.
        scannedFromTable={tableToken.trim().length > 0}
        tableLabel={tableLabel}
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
