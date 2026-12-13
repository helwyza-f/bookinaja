"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import api from "@/lib/api";
import { getGlobalAuthLoginUrl } from "@/lib/tenant";
import { getTenantAdminEntryUrl } from "@/lib/workspace-entry";
import { setAdminAuthCookie, syncTenantCookies } from "@/lib/tenant-session";

function safeNext(value: string) {
  const v = value.trim();
  return v.startsWith("/") && !v.startsWith("//") ? v : "/admin/dashboard";
}

// Pintu lama login admin tenant → login akun global. `tenant` & `next` WAJIB
// diteruskan supaya setelah login owner langsung masuk ke admin tenant itu
// (bukan mendarat di daftar workspace).
// Pengecualian: ?demo=1 (tombol "Masuk sebagai owner demo" di /demos) → login
// tanpa password ke tenant is_demo. Server menolak bila slug bukan tenant demo.
export default function AdminLoginPage() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextUrl = params.get("next") || "";
    const tenant = (params.get("tenant") || "").trim().toLowerCase();
    const toGlobalLogin = () =>
      window.location.replace(
        getGlobalAuthLoginUrl({
          next: nextUrl || undefined,
          tenant: tenant || undefined,
        }),
      );

    if (params.get("demo") !== "1" || !tenant) {
      toGlobalLogin();
      return;
    }

    api
      .post<{ token: string }>("/demo-login", { tenant_slug: tenant })
      .then((res) => {
        setAdminAuthCookie(res.data.token);
        syncTenantCookies(tenant);
        window.location.assign(getTenantAdminEntryUrl(tenant, safeNext(nextUrl)));
      })
      .catch(() => {
        toast.error("Demo tidak tersedia.");
        toGlobalLogin();
      });
  }, []);

  return <div className="min-h-screen bg-slate-50" />;
}
