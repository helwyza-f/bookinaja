"use client";

// Daftar tenant favorit customer (MIRROR customer_favorites_screen.dart).
// Kartu: logo, nama, pill kategori, alamat, tombol hati "hapus" (optimistic +
// rollback). Ketuk → halaman tenant publik. Sumber: GET /user/me/favorites.

import { useCallback, useEffect, useState } from "react";
import { Heart, MapPin, Store } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { getTenantUrl } from "@/lib/tenant";
import { dropFavoriteFromCache } from "@/lib/favorites";
import { categoryShortLabel } from "@/lib/category-taxonomy";
import { EmptyState } from "@/components/customer/customer-kit";
import { Skeleton } from "@/components/ui/skeleton";

type FavoriteTenant = {
  tenant_id: string;
  name: string;
  slug: string;
  business_category?: string;
  logo_url?: string;
  address?: string;
};

export default function FavoritesPage() {
  const [items, setItems] = useState<FavoriteTenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await api.get("/user/me/favorites");
      setItems(res.data?.items || []);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = useCallback(async (t: FavoriteTenant) => {
    setItems((prev) => prev.filter((e) => e.tenant_id !== t.tenant_id));
    dropFavoriteFromCache(t.tenant_id);
    try {
      await api.delete(`/user/me/favorites/${t.tenant_id}`);
      toast.info("Dihapus dari favorit");
    } catch {
      toast.error("Gagal menghapus favorit");
      void load();
    }
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <EmptyState
        title="Gagal memuat favorit. Coba lagi sebentar."
        action={
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-xl bg-[#2F6BFF] px-4 py-2 text-sm font-semibold text-white"
          >
            Coba lagi
          </button>
        }
      />
    );
  }

  if (items.length === 0) {
    return (
      <EmptyState title="Belum ada favorit. Tekan ikon hati ♡ di halaman tenant untuk menyimpannya di sini." />
    );
  }

  return (
    <div className="space-y-2.5">
      {items.map((t) => (
        <div
          key={t.tenant_id}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/[0.02]"
        >
          <a href={getTenantUrl(t.slug)} className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-white/5">
              {t.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logo_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <Store className="h-6 w-6 text-slate-400" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-bold text-slate-950 dark:text-white">
                {t.name}
              </span>
              {t.business_category && (
                <span className="mt-1.5 inline-block rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  {categoryShortLabel(t.business_category)}
                </span>
              )}
              {t.address && (
                <span className="mt-1.5 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.address}</span>
                </span>
              )}
            </span>
          </a>
          <button
            type="button"
            onClick={() => void remove(t)}
            aria-label="Hapus dari favorit"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-500/10 text-rose-500 transition hover:bg-rose-500/20"
          >
            <Heart className="h-5 w-5 fill-current" />
          </button>
        </div>
      ))}
    </div>
  );
}
