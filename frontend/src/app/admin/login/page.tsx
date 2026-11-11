"use client";

import { useEffect } from "react";
import { getGlobalAuthLoginUrl } from "@/lib/tenant";

// Pintu lama login admin tenant → login akun global. `tenant` & `next` WAJIB
// diteruskan supaya setelah login owner langsung masuk ke admin tenant itu
// (bukan mendarat di daftar workspace).
export default function AdminLoginPage() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextUrl = params.get("next") || "";
    const tenant = (params.get("tenant") || "").trim().toLowerCase();
    window.location.replace(
      getGlobalAuthLoginUrl({
        next: nextUrl || undefined,
        tenant: tenant || undefined,
      }),
    );
  }, []);

  return <div className="min-h-screen bg-slate-50" />;
}
