"use client";

// Terlaris - mirror _TerlarisSection mobile: adaptif app_mode (kasir → Produk,
// booking → Layanan, hibrida → tab). Urut jumlah terjual, omzet pemecah seri.
import { useEffect, useState } from "react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { useReportPeriod } from "@/lib/report-period";
import { reportPeriodLabel } from "@/lib/report-export";
import { ReportPeriodBar } from "@/components/reports/report-period-bar";
import { ReportExportButtons } from "../report-export-buttons";
import { ReportCard, ReportHeader, ReportHero, ReportPage, ReportSection } from "../report-shell";

type Line = { name: string; qty: number; revenue: number; category: string };

const formatIDR = (v: number) => `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(v || 0))}`;
const parse = (res: unknown): Line[] => {
  const items = (res as { items?: unknown[] })?.items;
  return Array.isArray(items)
    ? items.map((e) => {
        const j = e as Record<string, unknown>;
        return { name: String(j.name ?? ""), qty: Number(j.qty || 0), revenue: Number(j.revenue || 0), category: String(j.category ?? "") };
      })
    : [];
};
// Pilihan opsi menu terlaris (Wadah: Cup vs Gelas) - paritas _OptionMix mobile.
type OptLine = { group: string; name: string; qty: number; extra: number };
const parseOpt = (res: unknown): OptLine[] => {
  const items = (res as { items?: unknown[] })?.items;
  return Array.isArray(items)
    ? items.map((e) => {
        const j = e as Record<string, unknown>;
        return { group: String(j.group ?? ""), name: String(j.name ?? ""), qty: Number(j.qty || 0), extra: Number(j.extra || 0) };
      })
    : [];
};
const rank = (l: Line[]) => [...l].sort((a, b) => (a.qty !== b.qty ? b.qty - a.qty : b.revenue - a.revenue)).slice(0, 50);

export default function TerlarisReportPage() {
  const { appMode } = useAdminSession();
  const showProduk = appMode !== "booking_only";
  const showLayanan = appMode !== "pos_only";
  const both = showProduk && showLayanan;
  const [tab, setTab] = useState<0 | 1>(showProduk ? 0 : 1);
  const period = useReportPeriod();
  const { from, to } = period.range;
  const [produk, setProduk] = useState<Line[]>([]);
  const [layanan, setLayanan] = useState<Line[]>([]);
  const [opsi, setOpsi] = useState<OptLine[]>([]);
  // Muat = data untuk periode ini belum tiba (diturunkan, bukan setState di effect).
  const [loadedKey, setLoadedKey] = useState("");
  const loading = loadedKey !== `${from}|${to}`;

  useEffect(() => {
    let alive = true;
    void Promise.allSettled([
      showProduk ? api.get("/reports/sales-insight", { params: { from, to, bucket: "day" } }) : Promise.resolve(null),
      showLayanan ? api.get("/reports/resource-mix", { params: { from, to } }) : Promise.resolve(null),
    ]).then(([p, l]) => {
      if (!alive) return;
      setProduk(p.status === "fulfilled" && p.value ? rank(parse(p.value.data?.product_mix)) : []);
      setOpsi(p.status === "fulfilled" && p.value ? parseOpt(p.value.data?.option_mix) : []);
      setLayanan(l.status === "fulfilled" && l.value ? rank(parse(l.value.data)) : []);
      setLoadedKey(`${from}|${to}`);
    });
    return () => {
      alive = false;
    };
  }, [from, to, showProduk, showLayanan]);

  const active = both ? tab : showProduk ? 0 : 1;
  const list = active === 0 ? produk : layanan;
  const unit = active === 0 ? "pcs" : "booking";
  const totalItems = produk.reduce((t, p) => t + p.qty, 0) + layanan.reduce((t, p) => t + p.qty, 0);

  return (
    <ReportPage>
      <ReportHeader
        title="Terlaris"
        actions={
          <ReportExportButtons
            disabled={loading}
            buildDoc={() => ({
              sectionLabel: "Terlaris",
              periodLabel: reportPeriodLabel(from, to),
              tables: [
                ...(showProduk
                  ? [{ title: "Produk Terlaris", columns: [{ label: "Produk" }, { label: "Terjual", numeric: true }, { label: "Omzet", numeric: true, money: true }], rows: produk.map((p) => [p.name, p.qty, p.revenue]) }]
                  : []),
                ...(showProduk && opsi.length
                  ? [{ title: "Pilihan Opsi", columns: [{ label: "Opsi" }, { label: "Porsi", numeric: true }, { label: "Tambahan", numeric: true, money: true }], rows: opsi.map((o) => [`${o.group} · ${o.name}`, o.qty, o.extra]) }]
                  : []),
                ...(showLayanan
                  ? [{ title: "Layanan Terlaris", columns: [{ label: "Layanan" }, { label: "Booking", numeric: true }, { label: "Omzet", numeric: true, money: true }], rows: layanan.map((p) => [p.name, p.qty, p.revenue]) }]
                  : []),
              ],
            })}
          />
        }
      />
      <ReportPeriodBar period={period} />
      <ReportHero caption="Item terjual" value={`${totalItems} item`} sub="Produk & layanan terlaris periode ini" loading={loading} />

      {both ? (
        <div className="flex rounded-xl bg-slate-100 p-[3px] dark:bg-white/5">
          {(["Produk", "Layanan"] as const).map((l, i) => (
            <button
              key={l}
              type="button"
              onClick={() => setTab(i as 0 | 1)}
              className={cn(
                "flex-1 rounded-[10px] py-2 text-sm font-extrabold transition",
                tab === i ? "bg-white text-slate-950 shadow-sm dark:bg-white/15 dark:text-white" : "text-slate-400",
              )}
            >
              {l}
            </button>
          ))}
        </div>
      ) : null}

      <ReportSection label={active === 0 ? "Produk terlaris" : "Layanan terlaris"} count={list.length}>
        <p className="px-1 text-xs text-slate-500">Jumlah terjual &amp; omzet (sebelum diskon)</p>
        {loading ? (
          <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        ) : list.length === 0 ? (
          <ReportCard className="py-8 text-center text-sm text-slate-500">
            {active === 0 ? "Belum ada produk terjual pada periode ini." : "Belum ada booking layanan pada periode ini."}
          </ReportCard>
        ) : (
          <ReportCard className="divide-y divide-slate-100 px-3.5 py-1 dark:divide-white/5">
            {list.map((p, i) => (
              <div key={`${p.name}-${i}`} className="flex items-center gap-3 py-2.5">
                <span className="w-6 text-sm font-extrabold text-slate-400">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-950 dark:text-white">{p.name}</span>
                  {p.category && !["lainnya", "layanan"].includes(p.category) ? (
                    <span className="block text-xs text-slate-500">{p.category}</span>
                  ) : null}
                </span>
                <span className="text-right">
                  <span className="block text-sm font-extrabold text-slate-950 dark:text-white">
                    {p.qty} <span className="text-xs font-medium text-slate-500">{unit}</span>
                  </span>
                  <span className="block text-xs font-semibold text-slate-500">{formatIDR(p.revenue)}</span>
                </span>
              </div>
            ))}
          </ReportCard>
        )}
      </ReportSection>

      {active === 0 && !loading && opsi.length > 0 ? (
        <ReportSection label="Pilihan opsi" count={opsi.length}>
          <p className="px-1 text-xs text-slate-500">Porsi per pilihan &amp; total tambahan harga</p>
          <ReportCard className="divide-y divide-slate-100 px-3.5 py-1 dark:divide-white/5">
            {opsi.map((o, i) => (
              <div key={`${o.group}-${o.name}-${i}`} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-950 dark:text-white">{o.name}</span>
                  <span className="block text-xs text-slate-500">{o.group}</span>
                </span>
                <span className="text-right">
                  <span className="block text-sm font-extrabold text-slate-950 dark:text-white">
                    {o.qty} <span className="text-xs font-medium text-slate-500">porsi</span>
                  </span>
                  {o.extra > 0 ? <span className="block text-xs font-semibold text-slate-500">+{formatIDR(o.extra)}</span> : null}
                </span>
              </div>
            ))}
          </ReportCard>
        </ReportSection>
      ) : null}
    </ReportPage>
  );
}
