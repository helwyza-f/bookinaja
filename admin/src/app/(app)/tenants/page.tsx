"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import Link from "next/link";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import {
  DORMANT_DAYS,
  getPlatformTenants,
  tenantFlags,
  unarchivePlatformTenant,
  type PlatformTenant,
} from "@/lib/platform-admin";
import { formatIDR, formatNumber } from "@/lib/format";
import { appModeLabel, APP_MODES } from "@/lib/app-mode";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const STATUSES = ["all", "active", "trial", "suspended", "inactive", "dormant", "archived"];
const STATUS_LABEL: Record<string, string> = {
  all: "Semua",
  active: "Berbayar",
  trial: "Trial",
  suspended: "Suspend",
  inactive: "Habis",
  dormant: "Tidak aktif",
  archived: "Diarsipkan",
};

const PERIODS = [
  { value: "all", label: "Semua waktu" },
  { value: "7", label: "Daftar 7 hari" },
  { value: "30", label: "Daftar 30 hari" },
  { value: "90", label: "Daftar 90 hari" },
];

type SortKey = "created" | "activity" | "usage" | "customers" | "revenue" | "period_end" | "name";
const SORTS: { key: SortKey; label: string }[] = [
  { key: "created", label: "Tanggal daftar" },
  { key: "activity", label: "Aktivitas terakhir" },
  { key: "usage", label: "Pemakaian 30 hari" },
  { key: "customers", label: "Pelanggan" },
  { key: "revenue", label: "Dibayar ke Bookinaja" },
  { key: "period_end", label: "Masa aktif berakhir" },
  { key: "name", label: "Nama" },
];

const DAY = 86_400_000;
const n = (v?: number | null) => Number(v ?? 0);
const ts = (v?: string | null) => (v ? new Date(v).getTime() : 0);

function daysFromNow(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.round((t - Date.now()) / DAY);
}

function ago(iso?: string | null): string {
  const d = daysFromNow(iso);
  if (d === null) return "-";
  const a = -d;
  if (a <= 0) return "hari ini";
  if (a === 1) return "kemarin";
  if (a < 30) return `${a} hari lalu`;
  if (a < 365) return `${Math.floor(a / 30)} bln lalu`;
  return `${Math.floor(a / 365)} thn lalu`;
}

function fmtDate(iso?: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

// Tahap onboarding sederhana dari data yg ada: unit → publish → transaksi.
function setupStage(t: PlatformTenant): { label: string; tone: string } {
  const used = n(t.bookings_count) + n(t.sales_count) > 0;
  if (used && n(t.bookings_30d) + n(t.sales_30d) > 0) return { label: "Aktif dipakai", tone: "text-emerald-600" };
  if (used) return { label: "Pernah dipakai", tone: "text-amber-600" };
  if (t.is_published) return { label: "Publish, belum transaksi", tone: "text-sky-600" };
  if (n(t.resources_count) > 0) return { label: "Isi unit, belum publish", tone: "text-muted-foreground" };
  return { label: "Baru daftar", tone: "text-muted-foreground" };
}

export default function TenantsPage() {
  const { data, isLoading, mutate } = useSWR("platform-tenants", getPlatformTenants);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [mode, setMode] = useState("all");
  const [period, setPeriod] = useState("all");
  const [sort, setSort] = useState<SortKey>("created");
  const [desc, setDesc] = useState(true);

  async function restore(id: string) {
    setRestoring(id);
    try {
      await unarchivePlatformTenant(id);
      toast.success("Workspace dipulihkan");
      await mutate();
    } catch {
      toast.error("Gagal memulihkan workspace");
    } finally {
      setRestoring(null);
    }
  }

  const all = useMemo(() => (Array.isArray(data) ? (data as PlatformTenant[]) : []), [data]);

  // Ringkasan pertumbuhan (tanpa workspace arsip & demo).
  const summary = useMemo(() => {
    const live = all.filter((t) => !tenantFlags(t).archived && !(t as { is_demo?: boolean }).is_demo);
    const since = (d: number) => live.filter((t) => ts(t.created_at) >= Date.now() - d * DAY).length;
    const trialEnding = live.filter((t) => {
      const d = daysFromNow(t.subscription_current_period_end);
      return t.status === "trial" && d !== null && d >= 0 && d <= 7;
    }).length;
    const activeUse = live.filter((t) => n(t.bookings_30d) + n(t.sales_30d) > 0).length;
    // Pendaftaran per minggu, 12 minggu terakhir.
    const weeks: { label: string; count: number }[] = [];
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    for (let i = 11; i >= 0; i--) {
      const start = monday.getTime() - i * 7 * DAY;
      const end = start + 7 * DAY;
      weeks.push({
        label: new Date(start).toLocaleDateString("id-ID", { day: "numeric", month: "short" }),
        count: live.filter((t) => ts(t.created_at) >= start && ts(t.created_at) < end).length,
      });
    }
    return {
      total: live.length,
      new7: since(7),
      new30: since(30),
      paid: live.filter((t) => t.status === "active").length,
      trial: live.filter((t) => t.status === "trial").length,
      trialEnding,
      activeUse,
      weeks,
    };
  }, [all]);

  const rows = useMemo(() => {
    const list = all.filter((t) => {
      const matchQ =
        !q ||
        t.name?.toLowerCase().includes(q.toLowerCase()) ||
        t.slug?.toLowerCase().includes(q.toLowerCase()) ||
        t.owner_email?.toLowerCase().includes(q.toLowerCase()) ||
        t.business_category?.toLowerCase().includes(q.toLowerCase());
      const f = tenantFlags(t);
      if (f.archived && status !== "archived") return false;
      const matchStatus =
        status === "all" ||
        (status === "dormant" ? f.dormant : status === "archived" ? f.archived : t.status === status);
      const matchMode = mode === "all" || t.app_mode === mode;
      const matchPeriod = period === "all" || ts(t.created_at) >= Date.now() - Number(period) * DAY;
      return matchQ && matchStatus && matchMode && matchPeriod;
    });
    const val = (t: PlatformTenant): number | string => {
      switch (sort) {
        case "created":
          return ts(t.created_at);
        case "activity":
          return ts(t.last_activity_at);
        case "usage":
          return n(t.bookings_30d) + n(t.sales_30d);
        case "customers":
          return n(t.customers_count);
        case "revenue":
          return n(t.revenue);
        case "period_end":
          return ts(t.subscription_current_period_end) || (desc ? 0 : Number.MAX_SAFE_INTEGER);
        case "name":
          return (t.name || "").toLowerCase();
      }
    };
    return [...list].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      const c = typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number);
      return desc ? -c : c;
    });
  }, [all, q, status, mode, period, sort, desc]);

  const maxWeek = Math.max(1, ...summary.weeks.map((w) => w.count));

  return (
    <div className="flex flex-col gap-4">
      {/* Ringkasan pertumbuhan */}
      <div className="grid gap-3 lg:grid-cols-[1fr_minmax(280px,380px)]">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile label="Total tenant" value={summary.total} />
          <Tile label="Baru 7 hari" value={summary.new7} hint={`${summary.new30} dlm 30 hari`} onClick={() => setPeriod("7")} />
          <Tile label="Berbayar aktif" value={summary.paid} onClick={() => setStatus("active")} />
          <Tile label="Trial aktif" value={summary.trial} onClick={() => setStatus("trial")} />
          <Tile
            label="Trial habis ≤7 hari"
            value={summary.trialEnding}
            tone="warn"
            hint="Waktunya follow-up"
            onClick={() => {
              setStatus("trial");
              setSort("period_end");
              setDesc(false);
            }}
          />
          <Tile
            label="Aktif dipakai 30 hari"
            value={summary.activeUse}
            hint="Ada booking / transaksi kasir"
            onClick={() => {
              setSort("usage");
              setDesc(true);
            }}
          />
          <Tile
            label="Konversi trial→bayar"
            value={summary.paid + summary.trial > 0 ? Math.round((summary.paid / (summary.paid + summary.trial)) * 100) : 0}
            suffix="%"
            hint="Berbayar / (berbayar + trial)"
          />
          <Tile label="Tidak aktif" value={all.filter((t) => tenantFlags(t).dormant).length} onClick={() => setStatus("dormant")} />
        </div>
        <Card>
          <CardContent className="p-3">
            <div className="mb-2 flex items-baseline justify-between">
              <div className="text-sm font-medium">Pendaftaran per minggu</div>
              <div className="text-xs text-muted-foreground">12 minggu</div>
            </div>
            <div className="flex h-24 items-end gap-1">
              {summary.weeks.map((w) => (
                <div key={w.label} className="flex flex-1 flex-col items-center gap-1" title={`Minggu ${w.label}: ${w.count} tenant`}>
                  <div className="text-[10px] tabular-nums text-muted-foreground">{w.count || ""}</div>
                  <div className="w-full rounded-sm bg-primary/80" style={{ height: `${(w.count / maxWeek) * 64}px`, minHeight: w.count ? 3 : 1 }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
              <span>{summary.weeks[0]?.label}</span>
              <span>minggu ini</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter & urutan */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto sm:min-w-[220px] sm:flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Cari nama, slug, kategori, atau email owner…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIODS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={mode} onValueChange={setMode}>
            <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {APP_MODES.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex w-full items-center gap-1 sm:w-auto">
            <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
              <SelectTrigger className="flex-1 sm:w-48 sm:flex-none">
                <span className="mr-1 text-muted-foreground">Urut:</span>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORTS.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              type="button"
              onClick={() => setDesc((d) => !d)}
              className="flex h-9 w-9 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent"
              title={desc ? "Terbesar/terbaru dulu" : "Terkecil/terlama dulu"}
            >
              {desc ? <ArrowDown className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div className="-mx-1 flex items-center gap-1 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={`shrink-0 rounded-md px-3 py-1.5 text-sm transition-colors ${
                status === s ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-accent"
              }`}
            >
              {STATUS_LABEL[s] ?? s}
            </button>
          ))}
          <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">{rows.length} tenant</span>
        </div>
      </div>

      {/* HP: kartu per tenant */}
      <ul className="space-y-2 md:hidden">
        {isLoading &&
          Array.from({ length: 4 }).map((_, i) => (
            <li key={i}>
              <Skeleton className="h-28 w-full rounded-xl" />
            </li>
          ))}
        {!isLoading && rows.length === 0 && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            Tidak ada tenant yang cocok.
          </li>
        )}
        {!isLoading &&
          rows.map((t) => {
            const f = tenantFlags(t);
            const stage = setupStage(t);
            const left = daysFromNow(t.subscription_current_period_end);
            return (
              <li key={t.id} className={`rounded-xl border bg-card p-3 ${f.archived ? "opacity-60" : ""}`}>
                <Link href={`/tenants/${t.id}`} className="block">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">
                        {f.nameless ? <span className="italic text-muted-foreground">(tanpa nama)</span> : t.name}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {[t.business_category, t.owner_name].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <StatusBadge status={t.status} />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-muted/50 p-1.5">
                      <div className="text-sm font-semibold tabular-nums">{formatNumber(n(t.bookings_30d) + n(t.sales_30d))}</div>
                      <div className="text-[10px] text-muted-foreground">Transaksi 30h</div>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-1.5">
                      <div className="text-sm font-semibold tabular-nums">{formatNumber(n(t.customers_count))}</div>
                      <div className="text-[10px] text-muted-foreground">Pelanggan</div>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-1.5">
                      <div className="truncate text-sm font-semibold tabular-nums">{formatIDR(n(t.revenue))}</div>
                      <div className="text-[10px] text-muted-foreground">Dibayar</div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                    <span className={stage.tone}>{stage.label}</span>
                    <span className="text-muted-foreground">Daftar {ago(t.created_at)}</span>
                  </div>
                  {left !== null && !t.lifetime_deal && (
                    <div
                      className={`mt-1 text-xs ${
                        left < 0 ? "text-rose-600" : left <= 7 ? "font-medium text-amber-600" : "text-muted-foreground"
                      }`}
                    >
                      <span className="capitalize">{t.plan || "-"}</span> ·{" "}
                      {left < 0 ? `berakhir ${-left} hari lalu` : `${left} hari lagi`}
                    </div>
                  )}
                </Link>
                {f.archived && (
                  <button
                    type="button"
                    onClick={() => restore(t.id)}
                    disabled={restoring === t.id}
                    className="mt-2 text-xs font-medium text-primary hover:underline disabled:opacity-50"
                  >
                    {restoring === t.id ? "Memulihkan…" : "Pulihkan"}
                  </button>
                )}
              </li>
            );
          })}
      </ul>

      <Card className="hidden md:block">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Daftar</TableHead>
                  <TableHead>Paket & masa aktif</TableHead>
                  <TableHead>Progres & aktivitas</TableHead>
                  <TableHead className="text-right">Pemakaian 30h</TableHead>
                  <TableHead className="text-right">Pelanggan</TableHead>
                  <TableHead className="text-right">Dibayar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={7}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading &&
                  rows.map((t) => {
                    const f = tenantFlags(t);
                    const stage = setupStage(t);
                    const left = daysFromNow(t.subscription_current_period_end);
                    return (
                      <TableRow key={t.id} className={f.archived ? "opacity-60" : undefined}>
                        <TableCell className="min-w-[220px]">
                          <Link href={`/tenants/${t.id}`} className="font-medium hover:underline">
                            {f.nameless ? <span className="italic text-muted-foreground">(tanpa nama)</span> : t.name}
                          </Link>
                          <div className="text-xs text-muted-foreground">
                            {[t.business_category, appModeLabel(t.app_mode)].filter(Boolean).join(" · ")}
                            {t.fnb_published && " · F&B"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {t.owner_name || "-"}
                            {t.owner_email && (
                              <Link
                                href={`/owners?q=${encodeURIComponent(t.owner_email)}`}
                                className="ml-1 hover:underline"
                              >
                                · {t.owner_email}
                              </Link>
                            )}
                          </div>
                          {(f.archived || f.dormant || f.duplicateOwner) && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {f.archived && <Badge variant="secondary">Diarsipkan</Badge>}
                              {f.dormant && (
                                <Badge
                                  variant="outline"
                                  className="border-amber-500/40 text-amber-600"
                                  title={`Belum publish & tanpa aktivitas ≥ ${DORMANT_DAYS} hari (atau tanpa nama)`}
                                >
                                  Tidak aktif
                                </Badge>
                              )}
                              {f.duplicateOwner && (
                                <Badge variant="outline" title="Owner yang sama punya beberapa workspace">
                                  Owner: {t.owner_workspace_count} workspace
                                </Badge>
                              )}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {fmtDate(t.created_at)}
                          <div className="text-xs text-muted-foreground">{ago(t.created_at)}</div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <StatusBadge status={t.status} />
                            <span className="text-sm capitalize">{t.plan || "-"}</span>
                            {t.lifetime_deal && <Badge variant="secondary">LTD</Badge>}
                          </div>
                          {left !== null && !t.lifetime_deal && (
                            <div
                              className={`mt-0.5 text-xs ${
                                left < 0 ? "text-rose-600" : left <= 7 ? "font-medium text-amber-600" : "text-muted-foreground"
                              }`}
                            >
                              {left < 0
                                ? `berakhir ${-left} hari lalu`
                                : left === 0
                                  ? "berakhir hari ini"
                                  : `${t.status === "trial" ? "trial" : "aktif"} s/d ${fmtDate(t.subscription_current_period_end)} (${left} hr)`}
                            </div>
                          )}
                          {f.archived && (
                            <button
                              type="button"
                              onClick={() => restore(t.id)}
                              disabled={restoring === t.id}
                              className="mt-1 block text-xs font-medium text-primary hover:underline disabled:opacity-50"
                            >
                              {restoring === t.id ? "Memulihkan…" : "Pulihkan"}
                            </button>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          <div className={stage.tone}>{stage.label}</div>
                          <div className="text-xs text-muted-foreground">
                            {n(t.resources_count)} unit · {t.is_published ? "publish" : "belum publish"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Terakhir aktif: {t.last_activity_at ? ago(t.last_activity_at) : "belum ada"}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-sm tabular-nums">
                          {formatNumber(n(t.bookings_30d))} booking
                          <div className="text-xs text-muted-foreground">{formatNumber(n(t.sales_30d))} transaksi kasir</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(n(t.customers_count))}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatIDR(n(t.revenue))}</TableCell>
                      </TableRow>
                    );
                  })}
                {!isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                      Tidak ada tenant yang cocok.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Tile({
  label,
  value,
  hint,
  tone,
  suffix,
  onClick,
}: {
  label: string;
  value: number;
  hint?: string;
  tone?: "warn";
  suffix?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`rounded-lg border bg-card p-3 text-left transition ${onClick ? "cursor-pointer hover:border-primary/50" : "cursor-default"}`}
    >
      <div className={`text-xl font-semibold tabular-nums ${tone === "warn" && value > 0 ? "text-amber-600" : ""}`}>
        {formatNumber(value)}
        {suffix ?? ""}
      </div>
      <div className="text-xs text-muted-foreground">{label}</div>
      {hint && <div className="mt-0.5 text-[10px] text-muted-foreground">{hint}</div>}
    </button>
  );
}
