"use client";

// Tab "Tempat" = library bisnis customer: Langganan (pernah transaksi, termasuk
// yang tak tampil di Jelajah) · Favorit · Jelajahi (marketplace, sekunder).

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/customer/customer-kit";
import { Skeleton } from "@/components/ui/skeleton";
import { MyPlaceCard, type MyPlace, type PlaceLoyalty } from "@/components/customer/my-place-card";
import FavoritesPage from "../favorites/page";
import ExplorePage from "../explore/page";

const TABS = [
  { id: "mine", label: "Langganan" },
  { id: "favorites", label: "Favorit" },
  { id: "explore", label: "Jelajahi" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function PlacesPage() {
  return (
    <Suspense fallback={null}>
      <PlacesInner />
    </Suspense>
  );
}

function PlacesInner() {
  const params = useSearchParams();
  const router = useRouter();
  const raw = params.get("tab");
  const tab: TabId = raw === "favorites" || raw === "explore" ? raw : "mine";

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-2xl bg-slate-200/60 p-1 dark:bg-white/[0.06]">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => router.replace(t.id === "mine" ? "/user/me/places" : `/user/me/places?tab=${t.id}`)}
            className={cn(
              "flex-1 rounded-xl py-2 text-sm font-semibold transition",
              tab === t.id
                ? "bg-white text-slate-950 shadow-sm dark:bg-white/10 dark:text-white"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "mine" ? <MinePlaces /> : tab === "favorites" ? <FavoritesPage /> : <ExplorePage />}
    </div>
  );
}

function MinePlaces() {
  const [places, setPlaces] = useState<MyPlace[] | null>(null);
  const [loyalty, setLoyalty] = useState<PlaceLoyalty[]>([]);
  useEffect(() => {
    let alive = true;
    api.get("/user/me/places").then((r) => alive && setPlaces(r.data?.items || [])).catch(() => alive && setPlaces([]));
    api.get("/user/me/loyalty/cards").then((r) => alive && setLoyalty(r.data?.items || [])).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!places) {
    return (
      <div className="grid gap-3 md:grid-cols-2">
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }
  if (!places.length) {
    return <EmptyState title="Belum ada tempat langganan. Bisnis yang pernah kamu booking atau pesan akan muncul di sini." />;
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {places.map((p, i) => (
        <MyPlaceCard key={p.tenant_id} place={p} loyalty={loyalty.find((c) => c.tenant_id === p.tenant_id)} priority={i < 2} />
      ))}
    </div>
  );
}
