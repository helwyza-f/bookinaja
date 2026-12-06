"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getAccountMe } from "@/lib/auth-client";
import { clearTenantSession } from "@/lib/tenant-session";

export default function AccountAppPage() {
  const router = useRouter();
  const [message, setMessage] = useState("Membuka daftar workspace...");

  useEffect(() => {
    let alive = true;

    async function load() {
      try {
        const me = await getAccountMe();
        if (!alive) return;
        if (!me.workspaces.length) {
          router.replace("/signup");
          return;
        }
        router.replace("/app/workspaces");
      } catch {
        if (!alive) return;
        setMessage("Sesi habis. Mengalihkan ke login...");
        // Hard redirect: router.replace App Router bisa ketelan setelah
        // session di-clear oleh interceptor 401 → user stuck di pesan ini.
        // window.location.replace dijamin pindah (pola sama dgn api.ts).
        // Bersihkan sesi dulu: kalau cookie basi tetap ada, proxy mengembalikan
        // /login → /app lagi (loop).
        clearTenantSession();
        window.location.replace("/login?next=/app/workspaces");
      }
    }

    void load();
    return () => {
      alive = false;
    };
  }, [router]);

  return (
    <main className="flex min-h-screen items-center justify-center px-5">
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 shadow-sm">
        {message}
      </div>
    </main>
  );
}
