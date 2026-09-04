"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

/// Fallback web QR "Pesan di Meja": `<slug>.bookinaja.com/table/<token>`.
/// Bila app terpasang, App/Universal Link membuka app; jika tidak, browser
/// mendarat di sini lalu diarahkan ke landing dengan konteks meja (?table=)
/// yang mengaktifkan self-order (Fase 2). Menghindari jalan buntu bagi customer
/// tanpa app.
export default function TableQrLanding() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();

  useEffect(() => {
    const t = String(token || "").trim();
    router.replace(t ? `/?table=${encodeURIComponent(t)}` : "/");
  }, [token, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-white p-6 text-slate-500 dark:bg-[#050505] dark:text-slate-400">
      <div className="flex items-center gap-3 text-sm">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-500" />
        Membuka menu…
      </div>
    </div>
  );
}
