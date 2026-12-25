"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import useSWR from "swr";
import { ArrowRight, Check } from "lucide-react";
import api from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { packageGroupsOf, type PackageResource } from "@/lib/package-offers";
import { type BuilderResource } from "@/lib/page-builder";
import { unitWord } from "@/lib/price-units";
import { cn } from "@/lib/utils";

const rupiah = (value: number) => `Rp${value.toLocaleString("id-ID")}`;

/**
 * Katalog "paket dulu": pilih kategori, tipe ruang bila lebih dari satu, lalu
 * paketnya. Ruang yang dibooking ikut paket yang dipilih.
 */
export function CatalogPackages({
  resources,
  title,
  description,
  primaryColor,
  singleColumn,
  renderResources,
}: {
  resources: BuilderResource[];
  title: string;
  description?: string;
  primaryColor: string;
  singleColumn: boolean;
  /** Tampilan biasa: dipakai bila paket gagal dimuat, dan untuk ruang tanpa paket. */
  renderResources: (resources: BuilderResource[]) => ReactNode;
}) {
  const [pickedGroup, setPickedGroup] = useState("");
  const [pickedRoom, setPickedRoom] = useState("");
  const tabsRef = useRef<HTMLDivElement>(null);
  const { data, error } = useSWR(
    ["landing-packages", ...resources.map((r) => r.id)],
    ([, ...ids]) =>
      Promise.all(ids.map((id) => api.get<PackageResource>(`/public/resources/${id}`).then((res) => res.data))),
    { revalidateOnFocus: false },
  );
  const { groups, withoutPackages } = useMemo(() => packageGroupsOf(data ?? []), [data]);

  // Tautan …/#catalog dibuka sebelum daftar ini ada, jadi gulir setelah siap.
  const ready = Boolean(data);
  useEffect(() => {
    if (ready && window.location.hash === "#catalog") document.getElementById("catalog")?.scrollIntoView();
  }, [ready]);

  const failed = Boolean(error) || (ready && !groups.length);
  const group = groups.find((g) => g.name === pickedGroup) ?? groups[0];
  const room = group?.rooms.find((r) => r.id === pickedRoom) ?? group?.rooms[0];
  // Foto kategori milik ruang ini, lalu dari ruang lain, lalu foto ruangnya.
  const ownPhoto = (id?: string) => (group ? data?.find((r) => r.id === id)?.metadata?.group_images?.[group.key] : undefined);
  const photo =
    ownPhoto(room?.id) ||
    group?.rooms.map((r) => ownPhoto(r.id)).find(Boolean) ||
    resources.find((r) => r.id === room?.id)?.image_url;
  // Dengan foto di samping, paket jadi daftar; tanpa foto jadi kisi kartu.
  const asGrid = !singleColumn && !photo;
  const leftover = resources.filter((r) => withoutPackages.includes(r.id));
  // Digelapkan supaya teks putih tetap terbaca di warna brand yang muda.
  const strong = `color-mix(in srgb, ${primaryColor} 68%, black)`;

  const pickGroup = (name: string, tab: HTMLElement) => {
    setPickedGroup(name);
    const row = tabsRef.current;
    row?.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.clientWidth) / 2, behavior: "smooth" });
  };

  return (
    <div className="w-full text-slate-900 dark:text-white">
      <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h2>
      {description ? <p className="mt-2 max-w-2xl text-base text-slate-600 dark:text-slate-300">{description}</p> : null}

      {failed ? <div className="mt-8">{renderResources(resources)}</div> : null}
      {!failed && !ready ? (
        <div className={cn("mt-8 grid gap-4", !singleColumn && "sm:grid-cols-2 lg:grid-cols-3")}>
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-2xl sm:h-52" />)}
        </div>
      ) : null}

      {!failed && group && room ? (
        <>
          {groups.length > 1 ? (
            <div
              ref={tabsRef}
              role="group"
              aria-label="Jenis paket"
              className="relative -mx-6 mt-3 flex gap-2 overflow-x-auto px-6 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden"
            >
              {groups.map((g) => {
                const on = g === group;
                return (
                  <button
                    key={g.name}
                    type="button"
                    aria-pressed={on}
                    onClick={(e) => pickGroup(g.name, e.currentTarget)}
                    className={cn(
                      "h-11 shrink-0 whitespace-nowrap rounded-full px-5 text-[15px] md:h-10 md:px-4 font-medium transition-colors",
                      on
                        ? "text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15",
                    )}
                    style={on ? { backgroundColor: strong } : undefined}
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className={cn("mt-4", photo && !singleColumn && "md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-8 lg:gap-10")}>
            {photo ? (
              <div className={cn(
                "relative mb-4 aspect-[5/2] overflow-hidden rounded-2xl bg-slate-100 dark:bg-white/10",
                !singleColumn && "md:mb-0 md:aspect-auto md:min-h-[440px]",
              )}>
                <Image key={photo} src={photo} alt={`Contoh foto ${group.name}`} fill unoptimized sizes="(min-width: 768px) 440px, 100vw" className="object-cover" />
              </div>
            ) : null}
            <div className="min-w-0">
              {group.rooms.length > 1 ? (
                <div role="group" aria-label="Tipe ruang" className="grid auto-cols-fr grid-flow-col border-b border-slate-200 sm:inline-grid sm:auto-cols-max sm:gap-8 dark:border-white/15">
                  {group.rooms.map((r) => {
                    const on = r === room;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPickedRoom(r.id)}
                        className={cn("-mb-px border-b-[3px] pb-2 pt-0.5 text-left transition-colors", !on && "border-transparent")}
                        style={on ? { borderColor: strong } : undefined}
                      >
                        <span className={cn("block text-base font-semibold", !on && "text-slate-500 dark:text-slate-400")}>{r.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : room.name !== group.name ? (
                <p className="text-[15px] text-slate-600 dark:text-slate-300">{room.name}</p>
              ) : null}

              <ul className={cn("mt-4 grid gap-3 first:mt-0", asGrid && "sm:grid-cols-2 lg:grid-cols-3")}>
                {room.packages.map((pack) => {
                  const unit = unitWord(pack.priceUnit);
                  return (
                    <li key={pack.id}>
                      <Link
                        href={`/bookings/${room.id}?paket=${pack.id}`}
                        className={cn(
                          "group flex h-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-[0_10px_30px_rgba(15,23,42,0.10)] dark:border-white/15 dark:bg-white/5",
                          asGrid && "sm:flex-col sm:items-stretch sm:gap-6 sm:p-6",
                        )}
                      >
                        <span className={cn("min-w-0 flex-1", !asGrid && !singleColumn && "sm:flex sm:items-center sm:justify-between sm:gap-4")}>
                          <span className="block min-w-0">
                          <span className="block text-lg font-semibold leading-snug sm:text-xl">{pack.name}</span>
                          {pack.detail ? <span className="block text-sm text-slate-500 dark:text-slate-400">{pack.detail}</span> : null}
                            {pack.points.length ? (
                              <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-slate-700 dark:text-slate-300">
                                {pack.points.map((point) => (
                                  <span key={point} className="inline-flex items-center gap-1 whitespace-nowrap">
                                    <Check size={14} aria-hidden className="shrink-0" style={{ color: strong }} />
                                    {point}
                                  </span>
                                ))}
                              </span>
                            ) : null}
                          </span>
                          <span className={cn("mt-1.5 block shrink-0 text-xl font-bold tabular-nums", asGrid ? "sm:mt-4 sm:text-3xl" : !singleColumn && "sm:mt-0")}>
                            {rupiah(pack.price)}
                            {unit !== "sesi" ? <span className="text-sm font-medium text-slate-500 dark:text-slate-400">/{unit}</span> : null}
                          </span>
                        </span>
                        <span
                          className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold text-white"
                          style={{ backgroundColor: strong }}
                        >
                          Pilih
                          <ArrowRight size={17} aria-hidden className={cn("hidden transition-transform group-hover:translate-x-0.5", asGrid && "sm:block")} />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          {leftover.length ? <div className="mt-10">{renderResources(leftover)}</div> : null}
        </>
      ) : null}
    </div>
  );
}
