"use client";

// Jelajah berbasis lokasi (pintu "peta" dari Jelajah). Feed discover tidak
// menyertakan koordinat, jadi surface ini menampilkan tempat yang dikelompokkan
// per kota/area + pencarian — padanan web yang jujur untuk explore_map mobile.
// Sumber: GET /user/me/discover/feed.

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import api from "@/lib/api";
import { getTenantUrl } from "@/lib/tenant";
import {
  type DiscoveryFeedResponse,
  type DiscoveryTenant,
  getDiscoveryItemHref,
  scoreDiscoveryTenant,
  tenantLocationLabel,
} from "@/lib/discovery";
import { DiscoveryTenantCard } from "@/components/discovery/discovery-tenant-card";
import { EmptyState } from "@/components/customer/customer-kit";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export default function ExplorePage() {
  const [feed, setFeed] = useState<DiscoveryFeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get("/user/me/discover/feed");
        if (alive) setFeed(res.data || null);
      } catch {
        if (alive) setFeed(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const tenants = useMemo(() => {
    const map = new Map<string, DiscoveryTenant>();
    [...(feed?.featured || []), ...((feed?.sections || []).flatMap((s) => s.items))].forEach((t) =>
      map.set(t.id, t),
    );
    return Array.from(map.values());
  }, [feed]);

  const groups = useMemo(() => {
    const filtered = tenants
      .filter((t) => scoreDiscoveryTenant(t, query) > -100)
      .sort((a, b) => scoreDiscoveryTenant(b, query) - scoreDiscoveryTenant(a, query));
    const byArea = new Map<string, DiscoveryTenant[]>();
    filtered.forEach((t) => {
      const area = tenantLocationLabel(t) || "Lainnya";
      if (!byArea.has(area)) byArea.set(area, []);
      byArea.get(area)!.push(t);
    });
    return Array.from(byArea.entries());
  }, [tenants, query]);

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari tempat atau area"
          className="h-12 rounded-2xl border-slate-200 bg-white pl-11 text-sm dark:border-white/10 dark:bg-[#10141f]"
        />
      </div>

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-64 w-full rounded-2xl" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <EmptyState title="Tidak ada tempat yang cocok. Coba kata kunci lain." />
      ) : (
        groups.map(([area, list]) => (
          <section key={area} className="space-y-3">
            <h3 className="text-sm font-bold text-slate-600 dark:text-slate-300">{area}</h3>
            <div className="grid gap-3 md:grid-cols-2">
              {list.map((tenant) => (
                <DiscoveryTenantCard
                  key={tenant.id}
                  tenant={tenant}
                  href={getDiscoveryItemHref(tenant) || getTenantUrl(tenant.slug)}
                  showFavorite
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
