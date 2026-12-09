"use client";

import { ManagerPinGate } from "@/components/pos/manager-pin-gate";
import { memo, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar } from "@/components/dashboard/sidebar";
import { MobileNav } from "@/components/dashboard/mobile-nav";
import { NotificationBell } from "@/components/dashboard/notification-bell";
import { NotificationToaster } from "@/components/dashboard/notification-toaster";
import { WebPushPrompt } from "@/components/dashboard/web-push-prompt";
import { AdminSessionProvider } from "@/components/dashboard/admin-session-context";
import { cn } from "@/lib/utils";
import { catalogLabels } from "@/lib/category-taxonomy";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getCentralAdminAuthUrl } from "@/lib/tenant";
import {
  canAccessAdminRoute,
  getAdminRouteGate,
  getFirstAccessibleAdminPath,
  normalizeAdminPath,
} from "@/lib/admin-access";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AdminShellAuthError,
  AdminShellLoadError,
} from "@/components/dashboard/admin-shell-state";
import { useAdminBootstrap } from "@/components/dashboard/use-admin-bootstrap";
import {
  operationalNavItems,
  settingsNavItems,
  workspaceUtilityNavItems,
} from "@/components/dashboard/admin-nav-config";
import { getGlobalAuthLoginUrl, getRootPortalUrl, getTenantSlugFromBrowser } from "@/lib/tenant";
import { clearTenantSession } from "@/lib/tenant-session";
import { resolveWorkspaceSwitchUrl } from "@/lib/workspace-routing";
import { getSettingsDefaultRoute } from "@/components/dashboard/workspace-shell-config";
import { UpgradePlanDialog } from "@/components/dashboard/upgrade-plan-dialog";
import { GraceBanner } from "@/components/dashboard/grace-banner";
import { ProRouteGate } from "@/components/dashboard/pro-route-gate";

const AdminMainContent = memo(function AdminMainContent({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen w-full">
      <div className="mx-auto mt-16 w-full max-w-[1520px] md:mt-5">{children}</div>
    </main>
  );
});

export default function DashboardInternalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(true);
  // Modal Upgrade paket berisi link ke checkout → hanya terbuka di halaman
  // tempat ia dibuka; pindah halaman = tertutup (tak menutupi layar QRIS).
  const [upgradeOpenPath, setUpgradeOpenPath] = useState<string | null>(null);
  const upgradeOpen = upgradeOpenPath !== null && upgradeOpenPath === pathname;
  const setUpgradeOpen = (open: boolean) => setUpgradeOpenPath(open ? pathname : null);
  const {
    status,
    errorType,
    user,
    tenantName,
    tenantCategory,
    offersSelfOrder,
    selfOrderEnabled,
    tenantSlug,
    growthVisible,
    fnbMode,
    appMode,
    kasirEnabled,
    currentWorkspace,
    workspaces,
    trialInfo,
    reload,
  } = useAdminBootstrap();
  const normalizedPath = normalizeAdminPath(pathname);

  // Judul tab per halaman ("Kasir · Admin | Bookinaja") - juga memisahkan
  // halaman admin di laporan Google Analytics (dulu semua berjudul sama).
  useEffect(() => {
    const items: { label: string; href?: string }[] = [
      ...operationalNavItems,
      ...settingsNavItems,
      ...workspaceUtilityNavItems,
    ];
    let label = "";
    let best = 0;
    for (const it of items) {
      if (!it.href) continue;
      if ((normalizedPath === it.href || normalizedPath.startsWith(`${it.href}/`)) && it.href.length > best) {
        best = it.href.length;
        label = it.label;
      }
    }
    if (!label) {
      const seg = normalizedPath.replace(/^\/admin\/?/, "").split("/")[0] || "dashboard";
      label = seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, " ");
    }
    document.title = `${label} · Admin | Bookinaja`;
  }, [normalizedPath]);

  const handleOpenSettings = () => {
    router.push(getSettingsDefaultRoute());
  };

  const handleOpenUpgrade = () => {
    setUpgradeOpen(true);
  };

  const handleCreateWorkspace = () => {
    window.location.href = getRootPortalUrl("/app/workspaces/new");
  };

  const handleSignOut = () => {
    const isOwner = user?.role === "owner";
    clearTenantSession({ keepTenantSlug: !isOwner });
    window.location.href = isOwner
      ? getGlobalAuthLoginUrl({ signed_out: 1 })
      : getCentralAdminAuthUrl({
          tenantSlug: getTenantSlugFromBrowser(),
          next: "/admin/dashboard",
        });
  };

  useEffect(() => {
    if (status !== "ready" || !user) return;
    if (!canAccessAdminRoute(pathname, user)) {
      router.replace(
        normalizedPath === "/admin/dashboard"
          ? getFirstAccessibleAdminPath(user)
          : "/admin/forbidden",
      );
    }
  }, [normalizedPath, pathname, router, status, user]);

  const sessionValue = useMemo(
    () => ({
      user,
      tenantName,
      tenantSlug,
      tenantCategory,
      offersSelfOrder,
      selfOrderEnabled,
      growthVisible,
      fnbMode,
      appMode,
      kasirEnabled,
      planFeatures: user?.plan_features || [],
      planFeatureMatrix: user?.plan_feature_matrix || {},
      currentWorkspace,
      workspaces,
      trialInfo,
    }),
    [appMode, kasirEnabled, currentWorkspace, fnbMode, growthVisible, offersSelfOrder, selfOrderEnabled, tenantCategory, tenantName, tenantSlug, trialInfo, user, workspaces],
  );

  if (status === "loading") {
    return <DashboardLayoutSkeleton isCollapsed={isCollapsed} />;
  }

  if (errorType === "auth") {
    return (
      <AdminShellAuthError
        onLogin={() => {
          window.location.replace(
            getCentralAdminAuthUrl({
              tenantSlug,
              next: pathname,
              reason: "tenant-mismatch",
            }),
          );
        }}
        onRetry={reload}
      />
    );
  }

  if (errorType === "unknown") {
    return <AdminShellLoadError onRetry={reload} />;
  }

  if (!user || !canAccessAdminRoute(pathname, user)) {
    return <DashboardLayoutSkeleton isCollapsed={isCollapsed} />;
  }

  const pageTitle = resolveAdminPageTitle(normalizedPath, tenantCategory);

  return (
    <AdminSessionProvider value={sessionValue}>
      <NotificationToaster />
      <WebPushPrompt />
      <TooltipProvider delayDuration={0} skipDelayDuration={0}>
        <div className="tenant-admin-shell relative flex min-h-screen overflow-x-hidden bg-[var(--admin-page)] selection:bg-[var(--bookinaja-200)] dark:bg-[var(--admin-page)]">
          <aside
            className={cn(
              "hidden md:flex fixed inset-y-0 z-50 flex-col border-r border-[var(--admin-line)] bg-[var(--admin-surface)] transition-[width] duration-150 ease-out motion-reduce:transition-none will-change-[width]",
              isCollapsed ? "w-20" : "w-72",
            )}
          >
            <Sidebar
              isCollapsed={isCollapsed}
              setIsCollapsed={setIsCollapsed}
              onOpenSettings={handleOpenSettings}
              onOpenUpgrade={handleOpenUpgrade}
              onCreateWorkspace={handleCreateWorkspace}
              onSwitchWorkspace={(workspace) => {
                window.location.href = resolveWorkspaceSwitchUrl(
                  workspace.slug,
                  normalizedPath,
                  window.location.search,
                );
              }}
              onSignOut={handleSignOut}
            />
          </aside>

          <div
            className={cn(
              "tenant-admin-content relative flex min-w-0 flex-1 flex-col pb-16 md:pb-0 transition-[padding-left] duration-150 ease-out motion-reduce:transition-none will-change-[padding-left]",
              isCollapsed ? "md:pl-20" : "md:pl-72",
            )}
          >
            <div className="fixed inset-x-0 top-0 z-40 border-b border-[var(--admin-line)] bg-[var(--admin-surface)]/95 backdrop-blur md:hidden">
              <div className="flex h-16 items-center justify-between gap-3 px-4">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                    Admin
                  </div>
                  <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                    {pageTitle}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <NotificationBell />
                  <MobileNav
                    mode="operational"
                    onOpenSettings={handleOpenSettings}
                    onOpenUpgrade={handleOpenUpgrade}
                    onCreateWorkspace={handleCreateWorkspace}
                    onSwitchWorkspace={(workspace) => {
                      window.location.href = resolveWorkspaceSwitchUrl(
                        workspace.slug,
                        normalizedPath,
                        window.location.search,
                      );
                    }}
                    onSignOut={handleSignOut}
                    triggerClassName="relative left-auto bottom-auto z-auto h-10 w-10 rounded-xl border border-[var(--admin-line)] bg-white text-slate-700 shadow-sm hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900"
                  />
                </div>
              </div>
            </div>

            <AdminMainContent>
              <GraceBanner onUpgrade={handleOpenUpgrade} />
              {/* Halaman fitur Pro yg terkunci plan → satu layar gate seragam. */}
              {getAdminRouteGate(pathname, user).lockedByPlan ? (
                <ProRouteGate pathname={pathname} user={user} />
              ) : (
                children
              )}
            </AdminMainContent>
          </div>

          <UpgradePlanDialog open={upgradeOpen} onOpenChange={setUpgradeOpen} />
          <ManagerPinGate />
        </div>
      </TooltipProvider>
    </AdminSessionProvider>
  );
}

function resolveAdminPageTitle(pathname: string, tenantCategory?: string) {
  const routeUtilities = workspaceUtilityNavItems
    .filter((item) => item.kind === "route" && item.href?.startsWith("/admin"))
    .map((item) => ({ href: item.href || "", label: item.label }));
  const matched = [...settingsNavItems, ...routeUtilities, ...operationalNavItems]
    .sort((a, b) => b.href.length - a.href.length)
    .find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));

  if (matched) {
    // Katalog (/admin/fnb) → label adaptif jenis bisnis (Menu vs Katalog).
    return matched.href === "/admin/fnb"
      ? catalogLabels(tenantCategory).title
      : matched.label;
  }

  if (pathname === "/admin/settings" || pathname.startsWith("/admin/settings/")) {
    return "Settings";
  }

  if (pathname === "/admin" || pathname === "/admin/dashboard") {
    return "Dashboard";
  }

  const cleanPath = pathname.replace(/^\/admin\/?/, "");
  const first = cleanPath.split("/")[0] || "dashboard";
  return first.charAt(0).toUpperCase() + first.slice(1);
}

// --- LOADING SKELETON COMPONENT ---
function DashboardLayoutSkeleton({ isCollapsed }: { isCollapsed: boolean }) {
  return (
    <div className="tenant-admin-shell flex min-h-screen overflow-x-hidden bg-slate-50 dark:bg-slate-950">
      {/* Sidebar Shadow Skeleton */}
      <div
        className={cn(
          "hidden md:flex flex-col border-r border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950 transition-[width] duration-150 motion-reduce:transition-none",
          isCollapsed ? "w-20" : "w-72",
        )}
      >
        <Skeleton className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-white/5" />
        <div className="mt-12 space-y-6">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-6 w-6 rounded bg-slate-100 dark:bg-white/5" />
              {!isCollapsed && (
                <Skeleton className="h-4 w-32 bg-slate-100 dark:bg-white/5" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Content Skeleton */}
      <div className="flex-1 space-y-8 px-4 pt-4 md:p-10">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-4 w-32 bg-slate-100 dark:bg-white/5" />
            <Skeleton className="h-10 w-64 bg-slate-100 dark:bg-white/5" />
          </div>
          <Skeleton className="h-10 w-10 rounded-full bg-slate-100 dark:bg-white/5" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Skeleton className="h-32 rounded-3xl bg-slate-100 dark:bg-white/5 shadow-sm" />
          <Skeleton className="h-32 rounded-3xl bg-slate-100 dark:bg-white/5 shadow-sm" />
          <Skeleton className="h-32 rounded-3xl bg-slate-100 dark:bg-white/5 shadow-sm" />
        </div>
        <Skeleton className="h-[400px] w-full rounded-3xl bg-slate-100 dark:bg-white/5" />
      </div>
    </div>
  );
}
