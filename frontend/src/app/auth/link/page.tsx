"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import api from "@/lib/api";
import { BookinajaAuthLogo } from "@/components/auth/bookinaja-auth-logo";
import { Button } from "@/components/ui/button";
import {
  clearTenantSession,
  setAccountAuthCookie,
  setAccountRefreshCookie,
  setAdminAuthCookie,
} from "@/lib/tenant-session";
import { getTenantAdminEntryUrl } from "@/lib/workspace-entry";

type LinkResponse = {
  token: string;
  refresh_token?: string;
  tenant_slug: string;
  next_path: string;
};

// Link sekali pakai dari email (mis. pengingat langganan): tukar token →
// sesi akun → langsung ke halaman admin tujuan (default /admin/billing).
export default function LoginLinkPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-slate-50" />}>
      <LoginLink />
    </Suspense>
  );
}

function LoginLink() {
  const searchParams = useSearchParams();
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = (searchParams.get("token") || "").trim();
    (async () => {
      try {
        const res = await api.post<LinkResponse>("/auth/link", { token });
        clearTenantSession();
        setAccountAuthCookie(res.data.token);
        setAdminAuthCookie(res.data.token);
        setAccountRefreshCookie(res.data.refresh_token);
        const path = res.data.next_path?.startsWith("/admin/") ? res.data.next_path : "/admin/billing";
        window.location.assign(getTenantAdminEntryUrl(res.data.tenant_slug, path));
      } catch (e) {
        const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setError(msg || "Link tidak valid. Silakan masuk seperti biasa.");
      }
    })();
  }, [searchParams]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="mb-5 flex justify-center">
          <BookinajaAuthLogo priority />
        </div>
        {error ? (
          <>
            <p className="text-sm text-slate-600">{error}</p>
            <Button asChild className="mt-5 w-full">
              <Link href="/login">Masuk</Link>
            </Button>
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Membuka akunmu…
          </div>
        )}
      </div>
    </main>
  );
}
