"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronRight } from "lucide-react";
import api from "@/lib/api";
import { PackageGroupTabs } from "@/components/booking/package-group-tabs";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { packageOffers, type PackageResource } from "@/lib/package-offers";
import { type BuilderResource } from "@/lib/page-builder";
import { unitWord } from "@/lib/price-units";
import { cn } from "@/lib/utils";

type Visuals = { cardClass: string; titleClass: string; mutedClass: string };

const rupiah = (value: number) => `Rp${value.toLocaleString("id-ID")}`;

/**
 * Katalog "paket dulu": customer memilih paket, ruangnya ikut paket itu.
 * Paket yang ada di beberapa ruang tampil sekali dengan pilihan ruang & harganya.
 */
export function CatalogPackages({
  resources,
  primaryColor,
  themeVisuals,
  singleColumn,
  renderResources,
}: {
  resources: BuilderResource[];
  primaryColor: string;
  themeVisuals: Visuals;
  singleColumn: boolean;
  /** Tampilan biasa: dipakai bila paket gagal dimuat, dan untuk ruang tanpa paket. */
  renderResources: (resources: BuilderResource[]) => ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [pickedGroup, setPickedGroup] = useState("");
  const { data, error } = useSWR(
    ["landing-packages", ...resources.map((r) => r.id)],
    ([, ...ids]) =>
      Promise.all(ids.map((id) => api.get<PackageResource>(`/public/resources/${id}`).then((res) => res.data))),
    { revalidateOnFocus: false },
  );
  const { groups, withoutPackages } = useMemo(() => packageOffers(data ?? []), [data]);

  // Tautan …/#catalog dibuka sebelum daftar ini ada, jadi gulir setelah siap.
  const ready = Boolean(data);
  useEffect(() => {
    if (ready && window.location.hash === "#catalog") rootRef.current?.closest("section")?.scrollIntoView();
  }, [ready]);

  if (error || (data && !groups.length)) return <>{renderResources(resources)}</>;
  if (!data) {
    return (
      <div className={cn("grid gap-4", !singleColumn && "sm:grid-cols-2 xl:grid-cols-3")}>
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
      </div>
    );
  }

  const active = groups.find((g) => g.name === pickedGroup) ?? groups[0];
  const leftover = resources.filter((r) => withoutPackages.includes(r.id));

  return (
    <div ref={rootRef} className="w-full">
      {groups.length > 1 ? (
        <div className="mb-6">
          <PackageGroupTabs
            groups={groups.map((g) => g.name)}
            active={active.name}
            onChange={setPickedGroup}
            primaryColor={primaryColor}
            textClass={themeVisuals.titleClass}
          />
        </div>
      ) : null}
      <div className={cn("grid items-stretch gap-4", !singleColumn && "sm:grid-cols-2 xl:grid-cols-3")}>
        {active.packages.map((pack) => (
          <Card key={pack.name} className={cn(themeVisuals.cardClass, "flex h-full flex-col gap-0 p-5")}>
            <h3 className={cn("text-lg font-bold leading-snug", themeVisuals.titleClass)}>{pack.name}</h3>
            <p className={cn("mt-1 text-sm", themeVisuals.mutedClass)}>
              {pack.offers.length > 1 ? `Tersedia di ${pack.offers.length} ruang` : pack.offers[0].resourceName}
            </p>
            <div className="mt-auto space-y-2 pt-5">
              {pack.offers.map((offer) => {
                const unit = unitWord(offer.priceUnit);
                return (
                  <Link
                    key={offer.itemId}
                    href={`/bookings/${offer.resourceId}?paket=${offer.itemId}`}
                    className="flex min-h-14 items-center justify-between gap-3 rounded-xl border-2 px-4 py-2 transition-opacity hover:opacity-80"
                    style={{
                      borderColor: primaryColor,
                      backgroundColor: `color-mix(in srgb, ${primaryColor} 8%, transparent)`,
                    }}
                  >
                    <span className="min-w-0">
                      {pack.offers.length > 1 ? (
                        <span className={cn("block text-xs font-semibold", themeVisuals.mutedClass)}>{offer.resourceName}</span>
                      ) : null}
                      <span className={cn("block text-lg font-bold", themeVisuals.titleClass)}>
                        {rupiah(offer.price)}
                        {unit !== "sesi" ? <span className="text-sm font-medium">/{unit}</span> : null}
                      </span>
                    </span>
                    <span className={cn("flex shrink-0 items-center gap-1 text-sm font-semibold", themeVisuals.titleClass)}>
                      Pilih jadwal <ChevronRight size={16} aria-hidden />
                    </span>
                  </Link>
                );
              })}
            </div>
          </Card>
        ))}
      </div>
      {leftover.length ? <div className="mt-10">{renderResources(leftover)}</div> : null}
    </div>
  );
}
