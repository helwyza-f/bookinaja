// Landing /admin = kerja nyata per mode (webapp-ia-redesign F1). Mirror
// bottom-nav mobile: tenant tak lagi selalu mendarat di dashboard analitik
// kosong. pos_only → POS/Kasir, booking_only → Bookings, booking_pos →
// Dashboard ringkas. Tetap hormati izin staff (fallback ke rute pertama yang
// bisa diakses). `/admin` ada di luar grup (internal) jadi tak dapat
// AdminSessionProvider — kita bootstrap langsung di sini lalu replace.
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAdminBootstrap, type AppMode } from "@/components/dashboard/use-admin-bootstrap";
import {
  canAccessAdminRoute,
  getFirstAccessibleAdminPath,
} from "@/lib/admin-access";
import type { AdminSessionUser } from "@/lib/admin-access";
import { getCentralAdminAuthUrl } from "@/lib/tenant";
import { Skeleton } from "@/components/ui/skeleton";

// Rute kerja utama per mode (mirror slot 2/3 bottom-nav mobile).
function modeLandingPath(appMode: AppMode): string {
  switch (appMode) {
    case "pos_only":
      return "/admin/pos";
    case "booking_only":
      return "/admin/bookings";
    default:
      return "/admin/dashboard";
  }
}

// Pilih landing per mode, tapi jatuh ke rute pertama yang diakses user bila
// mode-home tak diizinkan untuk staff (mis. staf tanpa akses POS).
function resolveLanding(appMode: AppMode, user: AdminSessionUser | null): string {
  const target = modeLandingPath(appMode);
  if (canAccessAdminRoute(target, user)) return target;
  return getFirstAccessibleAdminPath(user);
}

export default function AdminPage() {
  const router = useRouter();
  const { status, errorType, appMode, user, tenantSlug } = useAdminBootstrap();

  useEffect(() => {
    if (status === "ready") {
      router.replace(resolveLanding(appMode, user));
    }
  }, [status, appMode, user, router]);

  useEffect(() => {
    if (status === "error" && errorType === "auth") {
      window.location.replace(
        getCentralAdminAuthUrl({ tenantSlug, next: "/admin/dashboard" }),
      );
    }
  }, [status, errorType, tenantSlug]);

  return (
    <div className="flex min-h-screen w-full items-center justify-center p-6">
      <div className="w-full max-w-md space-y-3" aria-busy="true" aria-label="Memuat">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    </div>
  );
}
