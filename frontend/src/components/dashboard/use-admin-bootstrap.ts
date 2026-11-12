"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import api from "@/lib/api";
import { getTenantSlugFromBrowser } from "@/lib/tenant";
import {
  isTenantAuthError,
  setAdminAuthCookie,
  syncTenantCookies,
} from "@/lib/tenant-session";
import type { AdminSessionUser } from "@/lib/admin-access";
import type {
  TrialInfo,
  WorkspaceSummary,
} from "@/components/dashboard/admin-session-context";

type AdminBootstrapResponse = {
  session_token?: string;
  user?: {
    id?: string;
    name?: string;
    email?: string;
    role?: string;
    permission_keys?: string[];
    email_verified_at?: string | null;
    password_setup_required?: boolean;
    google_linked?: boolean;
  };
  tenant?: {
    id?: string;
    name?: string;
    slug?: string;
    logo_url?: string;
    business_category?: string;
    offers_self_order?: boolean;
    self_order_enabled?: boolean | null;
    plan?: string;
    status?: string;
    period_end?: string | null;
    lifetime_deal?: boolean;
    grace_active?: boolean;
    can_create?: boolean;
    grace_phase?: number;
    grace_days?: number;
    grace_friction_day?: number;
    grace_lock_day?: number;
    transactions_allowed?: boolean;
  };
  features?: {
    enable_discovery_posts?: boolean;
    plan_features?: string[];
    plan_feature_matrix?: Record<string, string[]>;
    fnb_mode?: "integrated" | "standalone" | "off";
    app_mode?: string;
    pos_standalone?: boolean;
  };
};

const ADMIN_SESSION_REFRESH_EVENT = "bookinaja:admin-session-refresh";

/** Minta layout admin memuat ulang bootstrap (plan, status langganan, dll.). */
export function refreshAdminSession() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ADMIN_SESSION_REFRESH_EVENT));
  }
}

// Mode aplikasi kanonik (selaras backend tenant.AppMode*). Menentukan konteks
// mana yang aktif untuk gating nav & section settings yang mode-aware.
export type AppMode = "booking_pos" | "booking_only" | "pos_only";

function normalizeAppMode(value?: string): AppMode {
  const raw = String(value || "").trim();
  if (raw === "booking_only" || raw === "pos_only" || raw === "booking_pos") {
    return raw;
  }
  return "booking_pos";
}

// Sisa hari trial dari period_end — floor ke hari penuh, clamp ≥0, hanya saat
// status "trial". Mirror mobile (periodEnd.difference(now).inDays, d<0?0:d).
function computeTrialDaysLeft(
  status?: string | null,
  periodEnd?: string | null,
): number | null {
  if (String(status || "").toLowerCase() !== "trial" || !periodEnd) return null;
  const end = new Date(periodEnd).getTime();
  if (Number.isNaN(end)) return null;
  const diffDays = Math.floor((end - Date.now()) / 86_400_000);
  return diffDays < 0 ? 0 : diffDays;
}

type AdminBootstrapState = {
  status: "loading" | "ready" | "error";
  errorType: "auth" | "unknown" | null;
  user: AdminSessionUser | null;
  tenantName: string;
  tenantCategory: string;
  // Kapabilitas self-order EFEKTIF (override tenant + default kategori, dihitung
  // backend). Gate nav & halaman self-order. Default true agar tak mengunci.
  offersSelfOrder: boolean;
  // Override self-order mentah (null = ikut default kategori) — nilai toggle.
  selfOrderEnabled: boolean | null;
  tenantSlug: string;
  growthVisible: boolean;
  fnbMode: "integrated" | "standalone" | "off";
  appMode: AppMode;
  // Kasir A (walk-in/customer) berdiri sendiri — selalu true di `pos_only`;
  // di `booking_pos` ikut toggle "Walk-in / customer" (mirror auth_controller
  // mobile `kasirEnabled`). Dipakai buat gating nav item Kasir.
  kasirEnabled: boolean;
  currentWorkspace: WorkspaceSummary | null;
  workspaces: WorkspaceSummary[];
  trialInfo: TrialInfo | null;
};

const initialState: AdminBootstrapState = {
  status: "loading",
  errorType: null,
  user: null,
  tenantName: "HUB",
  tenantCategory: "",
  offersSelfOrder: true,
  selfOrderEnabled: null,
  tenantSlug: "",
  growthVisible: false,
  fnbMode: "integrated",
  appMode: "booking_pos",
  kasirEnabled: true,
  currentWorkspace: null,
  workspaces: [],
  trialInfo: null,
};

export function useAdminBootstrap() {
  const params = useParams<{ tenant?: string }>();
  const tenantParam = String(params?.tenant || "").trim();
  const [state, setState] = useState<AdminBootstrapState>(initialState);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const tenantSlug =
      getTenantSlugFromBrowser() || tenantParam;

    // silent: segarkan data tanpa layar loading (halaman tetap ter-mount).
    if (!opts?.silent) {
      setState((current) => ({
        ...current,
        status: "loading",
        errorType: null,
        tenantSlug,
      }));
    }

    try {
      const res = await api.get<AdminBootstrapResponse>("/admin/me/bootstrap");
      const bootstrap = res.data || {};

      if (bootstrap.session_token) {
        setAdminAuthCookie(bootstrap.session_token);
      }

      const resolvedTenantSlug =
        bootstrap.tenant?.slug || tenantSlug || tenantParam;
      const user: AdminSessionUser = {
        ...(bootstrap.user || {}),
        tenant_id: bootstrap.tenant?.id,
        logo_url: bootstrap.tenant?.logo_url || "",
        plan: bootstrap.tenant?.plan,
        subscription_status: bootstrap.tenant?.status,
        plan_features: bootstrap.features?.plan_features || [],
        plan_feature_matrix: bootstrap.features?.plan_feature_matrix || {},
      };

      syncTenantCookies(resolvedTenantSlug);
      if (typeof window !== "undefined" && resolvedTenantSlug) {
        window.localStorage.setItem("bookinaja:last_workspace_slug", resolvedTenantSlug);
      }

      setState({
        status: "ready",
        errorType: null,
        user,
        tenantName: bootstrap.tenant?.name || tenantParam || "HUB",
        tenantCategory: bootstrap.tenant?.business_category || "",
        offersSelfOrder: bootstrap.tenant?.offers_self_order !== false,
        selfOrderEnabled:
          typeof bootstrap.tenant?.self_order_enabled === "boolean"
            ? bootstrap.tenant.self_order_enabled
            : null,
        tenantSlug: resolvedTenantSlug,
        growthVisible: Boolean(bootstrap.features?.enable_discovery_posts),
        fnbMode:
          bootstrap.features?.fnb_mode === "standalone" ||
          bootstrap.features?.fnb_mode === "off"
            ? bootstrap.features.fnb_mode
            : "integrated",
        appMode: normalizeAppMode(bootstrap.features?.app_mode),
        kasirEnabled:
          normalizeAppMode(bootstrap.features?.app_mode) === "pos_only" ||
          bootstrap.features?.pos_standalone !== false,
        currentWorkspace: {
          id: bootstrap.tenant?.id || "",
          name: bootstrap.tenant?.name || tenantParam || "HUB",
          slug: resolvedTenantSlug,
          role: bootstrap.user?.role || "owner",
          logo_url: bootstrap.tenant?.logo_url || "",
        },
        workspaces: bootstrap.tenant?.id
          ? [
              {
                id: bootstrap.tenant.id,
                name: bootstrap.tenant?.name || tenantParam || "HUB",
                slug: resolvedTenantSlug,
                role: bootstrap.user?.role || "owner",
                logo_url: bootstrap.tenant?.logo_url || "",
              },
            ]
          : [],
        trialInfo: {
          plan: bootstrap.tenant?.plan || "",
          status: bootstrap.tenant?.status || "",
          lifetime:
            String(bootstrap.tenant?.status || "").toLowerCase() === "active" &&
            (!bootstrap.tenant?.period_end ||
              (bootstrap.tenant?.lifetime_deal === true &&
                new Date(bootstrap.tenant.period_end).getTime() > Date.now())),
          lifetimeDue:
            bootstrap.tenant?.lifetime_deal === true ? bootstrap.tenant?.period_end || null : null,
          // Sisa hari trial dari period_end (floor, ≥0), hanya saat status trial —
          // mirror perhitungan mobile (periodEnd.difference(now).inDays).
          daysLeft: computeTrialDaysLeft(
            bootstrap.tenant?.status,
            bootstrap.tenant?.period_end,
          ),
          // Grace: langganan non-aktif → tak boleh buat item baru (selaras
          // middleware backend RequireActiveSubscription). Default aman:
          // canCreate true bila backend lama tak mengirim field.
          graceActive: bootstrap.tenant?.grace_active === true,
          canCreate: bootstrap.tenant?.can_create !== false,
          gracePhase:
            typeof bootstrap.tenant?.grace_phase === "number"
              ? bootstrap.tenant.grace_phase
              : bootstrap.tenant?.grace_active === true
                ? 1
                : 0,
          graceDays: bootstrap.tenant?.grace_days ?? 0,
          frictionDay: bootstrap.tenant?.grace_friction_day ?? 8,
          lockDay: bootstrap.tenant?.grace_lock_day ?? 15,
          // Default aman: backend lama tanpa field → anggap transaksi boleh.
          transactionsAllowed: bootstrap.tenant?.transactions_allowed !== false,
        },
      });
    } catch (error) {
      // Refresh senyap gagal → pertahankan data lama, jangan tampilkan error.
      if (opts?.silent) return;
      setState((current) => ({
        ...current,
        status: "error",
        errorType: isTenantAuthError(error) ? "auth" : "unknown",
      }));
    }
  }, [tenantParam]);

  useEffect(() => {
    void load();
  }, [load]);

  // Muat ulang sesi saat ada perubahan di luar alur normal (mis. langganan
  // baru lunas via webhook) — dipicu refreshAdminSession().
  useEffect(() => {
    const onRefresh = () => void load({ silent: true });
    window.addEventListener(ADMIN_SESSION_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(ADMIN_SESSION_REFRESH_EVENT, onRefresh);
  }, [load]);

  return {
    ...state,
    reload: () => load(),
  };
}
