"use client";

// Papan Pesanan dikonsolidasikan ke /admin/pos (satu papan: Aktif + Riwayat,
// mode-aware). Rute lama ini dipertahankan sbg redirect agar bookmark/tautan
// lama tetap mendarat di papan kanonik. Detail order tetap di
// /admin/kasir/pesanan/[id] (dipakai deep-link notifikasi).
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function KasirPesananRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/admin/pos");
  }, [router]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
    </div>
  );
}
