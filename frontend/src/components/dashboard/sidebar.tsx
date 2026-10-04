"use client";

import { type ReactNode, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, MoreHorizontal, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "next-themes";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type WorkspaceSummary,
  useAdminSession,
} from "@/components/dashboard/admin-session-context";
import { WorkspaceSwitcher } from "@/components/dashboard/workspace-switcher";
import { NotificationBell } from "@/components/dashboard/notification-bell";
import {
  type AdminNavItem,
  type WorkspaceUtilityNavItem,
  isAdminNavItemActive,
  MAIN_NAV_GROUP_ORDER,
  operationalNavItems,
  simpleOwnerOperationalNavHrefs,
  simpleOwnerUtilityNavKeys,
  workspaceUtilityNavItems,
} from "@/components/dashboard/admin-nav-config";
import { canAccessAdminRoute } from "@/lib/admin-access";

interface SidebarProps {
  isCollapsed: boolean;
  setIsCollapsed: (v: boolean) => void;
  onOpenSettings: () => void;
  onOpenUpgrade: () => void;
  onCreateWorkspace: () => void;
  onSwitchWorkspace: (workspace: WorkspaceSummary) => void;
  onSignOut: () => void;
}

type SidebarUser = {
  name?: string;
  email?: string;
  role?: string;
  permission_keys?: string[];
};

export function Sidebar({
  isCollapsed,
  setIsCollapsed,
  onOpenSettings,
  onOpenUpgrade,
  onCreateWorkspace,
  onSwitchWorkspace,
  onSignOut,
}: SidebarProps) {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const {
    user,
    tenantName,
    currentWorkspace,
    trialInfo,
    appMode,
    kasirEnabled,
  } = useAdminSession();
  const userData = (user as SidebarUser | null) ?? null;
  const simpleOwnerMode = userData?.role === "owner";

  const hasAccess = (href: string) => canAccessAdminRoute(href, userData);
  const visibleOperationalItems = operationalNavItems.filter((item) => {
    // Mode-aware: sembunyikan item yang tak relevan dgn app_mode tenant.
    if (item.modes && !item.modes.includes(appMode)) return false;
    // Kasir A (walk-in/customer): ikut toggle "Walk-in / customer" di Mode
    // Aplikasi saat booking_pos, mirror auth_controller mobile `kasirEnabled`.
    if (item.requiresKasir && !kasirEnabled) return false;
    if (simpleOwnerMode && !simpleOwnerOperationalNavHrefs.includes(item.href)) return false;
    return hasAccess(item.href);
  });
  const operationalHrefs = visibleOperationalItems.map((item) => item.href);
  const visibleUtilityItems = workspaceUtilityNavItems.filter((item) => {
    if (!simpleOwnerMode) return true;
    return simpleOwnerUtilityNavKeys.includes(item.key);
  });

  // Nav utama (harian) vs "Lainnya" (collapsible) — mirror mobile bottom-nav +
  // MoreHub. Hanya berlaku saat sidebar terbuka; mode ikon tetap tampilkan semua.
  const primaryItems = visibleOperationalItems.filter((i) => !i.secondary);
  const secondaryItems = visibleOperationalItems.filter((i) => i.secondary);
  const lainnyaUtilityItems = visibleUtilityItems.filter((i) => i.lainnya);
  const pinnedUtilityItems = visibleUtilityItems.filter((i) => !i.lainnya);
  const hasLainnya = secondaryItems.length > 0 || lainnyaUtilityItems.length > 0;
  // Buka otomatis bila rute aktif berada di dalam "Lainnya" (akses direct-link).
  const lainnyaActiveOnLoad = useMemo(
    () =>
      secondaryItems.some((i) => isAdminNavItemActive(pathname, i.href, operationalHrefs)) ||
      lainnyaUtilityItems.some(
        (i) => i.href && (pathname === i.href || pathname.startsWith(`${i.href}/`)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [lainnyaOpen, setLainnyaOpen] = useState(lainnyaActiveOnLoad);

  const itemBase = isCollapsed
    ? "mx-auto flex h-10 w-10 items-center justify-center rounded-xl"
    : "flex w-full items-center gap-3 rounded-xl px-3 py-2.5";

  const itemActive =
    "border border-[var(--bookinaja-200)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] shadow-sm dark:border-[rgba(74,141,255,0.25)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]";

  const itemIdle =
    "text-slate-600 hover:bg-slate-100/80 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white";

  const fallbackWorkspace =
    currentWorkspace || {
      name: tenantName,
      slug: "",
      role: userData?.role || "owner",
    };

  const groupLabel = new Map(MAIN_NAV_GROUP_ORDER.map((g) => [g.key, g.label] as const));
  const iconSize = isCollapsed ? "h-4.5 w-4.5" : "h-4 w-4";
  const groupHeader = (text: string, key?: string) => (
    <div
      key={key ?? `grp-${text}`}
      className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500"
    >
      {text}
    </div>
  );

  // Satu baris nav operasional (Dashboard / Kalender / Laporan / dst).
  const renderOpItem = (route: AdminNavItem) => {
    const isActive = isAdminNavItemActive(pathname, route.href, operationalHrefs);
    return (
      <Tooltip key={route.href}>
        <TooltipTrigger asChild>
          <Link
            href={route.href}
            prefetch={false}
            data-tour={route.href}
            className={cn(itemBase, "transition-colors", isActive ? itemActive : itemIdle)}
          >
            <route.icon className={cn("shrink-0", iconSize)} />
            {!isCollapsed ? <span className="truncate text-sm font-semibold">{route.label}</span> : null}
          </Link>
        </TooltipTrigger>
        {isCollapsed ? (
          <TooltipContent side="right" className="ml-2 border-none bg-[var(--bookinaja-900)] px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
            {route.label}
          </TooltipContent>
        ) : null}
      </Tooltip>
    );
  };

  // Satu baris utility (Profil bisnis / Page Builder / Bantuan / Settings / dst).
  const renderUtilItem = (item: WorkspaceUtilityNavItem) => {
    const active = item.href && (pathname === item.href || pathname.startsWith(`${item.href}/`));
    const Icon = item.icon;
    const commonClass = cn(
      itemBase,
      "transition-colors",
      active ? itemActive : itemIdle,
      item.key === "upgrade" &&
        "border border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/15",
    );
    const content = (
      <>
        <Icon className={cn("shrink-0", iconSize)} />
        {!isCollapsed ? <span className="truncate text-sm font-semibold">{item.label}</span> : null}
      </>
    );
    const node =
      item.kind === "upgrade" ? (
        <button type="button" onClick={onOpenUpgrade} className={commonClass}>{content}</button>
      ) : item.kind === "settings" ? (
        <button type="button" onClick={onOpenSettings} className={commonClass}>{content}</button>
      ) : item.kind === "external" && item.href ? (
        <a href={item.href} target="_blank" rel="noreferrer" className={commonClass}>{content}</a>
      ) : item.href ? (
        <Link href={item.href} prefetch={false} className={commonClass}>{content}</Link>
      ) : null;
    if (!node) return null;
    return (
      <Tooltip key={item.key}>
        <TooltipTrigger asChild>{node}</TooltipTrigger>
        {isCollapsed ? (
          <TooltipContent side="right" className="ml-2 border-none bg-[var(--bookinaja-900)] px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
            {item.label}
          </TooltipContent>
        ) : null}
      </Tooltip>
    );
  };

  // Isi seksi "Lainnya" (expanded): item sekunder dikelompokkan + utility lainnya.
  const renderLainnyaContent = () => {
    const rows: ReactNode[] = [];
    let prevGroup: string | undefined;
    for (const route of secondaryItems) {
      if (route.group && route.group !== prevGroup) {
        rows.push(groupHeader(groupLabel.get(route.group) ?? "", `lgrp-${route.group}`));
      }
      prevGroup = route.group;
      rows.push(renderOpItem(route));
    }
    if (lainnyaUtilityItems.length) {
      rows.push(groupHeader("Tampilan & lainnya", "lgrp-util"));
      for (const item of lainnyaUtilityItems) rows.push(renderUtilItem(item));
    }
    return rows;
  };

  return (
    <div className="relative flex h-full flex-col bg-[var(--admin-surface)] font-sans text-slate-900 dark:text-white">
      <div className={cn("px-3 py-3", isCollapsed ? "px-2 pb-2" : "pb-3")}>
        {isCollapsed ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setIsCollapsed(false)}
              className="group relative flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-white outline-none ring-1 ring-[var(--admin-line)] transition duration-200 hover:ring-slate-300 dark:bg-slate-950 dark:hover:ring-slate-700"
              aria-label="Expand sidebar"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-xs font-semibold uppercase text-white transition duration-200 group-hover:scale-[0.96] group-hover:opacity-15">
                {fallbackWorkspace.name?.trim()?.charAt(0) || "W"}
              </div>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-white/92 opacity-0 transition duration-200 group-hover:opacity-100 dark:bg-slate-950/92">
                <ChevronRight className="h-4 w-4 text-slate-500 dark:text-slate-300" />
              </div>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <WorkspaceSwitcher
                currentWorkspace={fallbackWorkspace}
                trialInfo={trialInfo}
                onSwitchWorkspace={onSwitchWorkspace}
                onCreateWorkspace={onCreateWorkspace}
                onOpenUpgrade={onOpenUpgrade}
                onOpenSettings={onOpenSettings}
                onSignOut={onSignOut}
              />
            </div>
            <NotificationBell />
            <button
              type="button"
              onClick={() => setIsCollapsed(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--admin-line)] bg-white text-slate-500 transition duration-200 hover:border-[var(--bookinaja-300)] hover:text-[var(--bookinaja-600)] dark:bg-slate-950 dark:text-slate-300 dark:hover:border-[rgba(74,141,255,0.35)] dark:hover:text-[var(--bookinaja-200)]"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <nav
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden",
          isCollapsed ? "gap-2 p-2 pt-3" : "gap-1 px-3 pb-3 pt-1",
        )}
      >
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-hide">
          <div className="flex flex-col gap-1">
            {isCollapsed ? (
              // Mode ikon: tampilkan semua destinasi (primary + Lainnya) sbg ikon.
              visibleOperationalItems.map(renderOpItem)
            ) : (
              <>
                {primaryItems.map(renderOpItem)}
                {hasLainnya ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setLainnyaOpen((o) => !o)}
                      aria-expanded={lainnyaOpen}
                      className={cn(itemBase, "mt-1 transition-colors", itemIdle)}
                    >
                      <MoreHorizontal className="h-4 w-4 shrink-0" />
                      <span className="flex-1 truncate text-left text-sm font-semibold">Lainnya</span>
                      <ChevronDown
                        className={cn("h-4 w-4 shrink-0 transition-transform", lainnyaOpen && "rotate-180")}
                      />
                    </button>
                    {lainnyaOpen ? (
                      <div className="flex flex-col gap-1">{renderLainnyaContent()}</div>
                    ) : null}
                  </>
                ) : null}
              </>
            )}
          </div>
        </div>

        {userData?.role === "owner" ? (
          <div
            className={cn(
              "mt-auto shrink-0",
              isCollapsed ? "border-t border-[var(--admin-line)] pt-2" : "border-t border-[var(--admin-line)] pt-3",
            )}
          >
            <div className={cn("flex flex-col gap-1", isCollapsed ? "items-center" : "")}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                    className={cn(itemBase, "transition-colors", itemIdle)}
                    aria-label="Toggle dark mode"
                  >
                    {resolvedTheme === "dark" ? (
                      <Sun className={cn("shrink-0", isCollapsed ? "h-4.5 w-4.5" : "h-4 w-4")} />
                    ) : (
                      <Moon className={cn("shrink-0", isCollapsed ? "h-4.5 w-4.5" : "h-4 w-4")} />
                    )}
                    {!isCollapsed ? (
                      <span className="truncate text-sm font-semibold">
                        {resolvedTheme === "dark" ? "Mode terang" : "Mode gelap"}
                      </span>
                    ) : null}
                  </button>
                </TooltipTrigger>
                {isCollapsed ? (
                  <TooltipContent side="right" className="ml-2 border-none bg-[var(--bookinaja-900)] px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
                    {resolvedTheme === "dark" ? "Mode terang" : "Mode gelap"}
                  </TooltipContent>
                ) : null}
              </Tooltip>
              {/* Collapsed: semua utility jadi ikon. Expanded: hanya pinned
                  (Bantuan/Settings/Upgrade); sisanya di dalam "Lainnya". */}
              {(isCollapsed ? visibleUtilityItems : pinnedUtilityItems).map(renderUtilItem)}
            </div>
          </div>
        ) : null}
      </nav>
    </div>
  );
}
