"use client";

// Pemantauan VPS: kondisi terkini, grafik riwayat (RAM, CPU/load, disk),
// riwayat peringatan, dan ambang peringatan yang dikirim ke grup ops WA.
// Sumber: GET /platform/server-monitor?range= , PUT /platform/server-monitor/settings.

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { AlertTriangle, Cpu, HardDrive, Loader2, MemoryStick, RefreshCw, Server } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  getServerMonitor,
  updateServerMonitorSettings,
  type ServerMonitorSettings,
  type ServerRange,
} from "@/lib/platform-admin";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const RANGES: { key: ServerRange; label: string }[] = [
  { key: "24h", label: "24 jam" },
  { key: "7d", label: "7 hari" },
  { key: "30d", label: "30 hari" },
];

const METRIC_LABEL: Record<string, string> = {
  mem_available: "RAM",
  disk_used: "Disk",
  load5: "Load",
  swap_used: "Swap",
};

function errMsg(err: unknown, fallback: string) {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
}

function tick(range: ServerRange) {
  return (v: string) => {
    const d = new Date(v);
    return range === "24h"
      ? d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  };
}

export default function ServerMonitorPage() {
  const [range, setRange] = useState<ServerRange>("24h");
  const { data, isLoading, error, mutate } = useSWR(["server-monitor", range], () => getServerMonitor(range), {
    refreshInterval: 60_000,
  });
  const latest = data?.latest ?? null;
  const cfg = data?.settings;
  const series = (data?.series ?? []).map((s) => ({
    ...s,
    mem_used_mb: Math.max(0, s.mem_total_mb - s.mem_available_mb),
  }));
  const stale = latest ? Date.now() - new Date(latest.sampled_at).getTime() > 20 * 60_000 : false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Server className="h-6 w-6" /> Server
          </h1>
          <p className="text-sm text-muted-foreground">
            Kondisi VPS, diambil tiap {data?.interval_minutes ?? 5} menit oleh API produksi.
            {latest ? ` Terakhir: ${formatDateTime(latest.sampled_at)}.` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border p-0.5">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRange(r.key)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition",
                  range === r.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          <Button variant="outline" size="icon" onClick={() => void mutate()} aria-label="Muat ulang">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {error ? (
        <Card>
          <CardContent className="flex items-center gap-3 py-6 text-sm">
            <AlertTriangle className="h-5 w-5 text-amber-500" /> {errMsg(error, "Gagal memuat data server.")}
          </CardContent>
        </Card>
      ) : null}

      {!isLoading && !latest && !error ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Belum ada data. Sampel pertama masuk sekitar 5 menit setelah API berjalan (hanya di server Linux).
          </CardContent>
        </Card>
      ) : null}

      {stale ? (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-500/10">
          <CardContent className="flex items-center gap-2 py-3 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-600" /> Sampel terakhir lebih dari 20 menit lalu. API mungkin sedang
            restart atau pemantauan dimatikan.
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)
        ) : latest && cfg ? (
          <>
            <NowCard
              icon={MemoryStick}
              label="RAM tersedia"
              value={`${latest.mem_available_mb.toLocaleString("id-ID")} MB`}
              sub={`dari ${latest.mem_total_mb.toLocaleString("id-ID")} MB`}
              bad={cfg.mem_available_min_mb > 0 && latest.mem_available_mb < cfg.mem_available_min_mb}
              limit={cfg.mem_available_min_mb > 0 ? `batas min ${cfg.mem_available_min_mb} MB` : undefined}
            />
            <NowCard
              icon={Cpu}
              label="CPU · Load 5m"
              value={`${latest.cpu_pct.toFixed(0)}% · ${latest.load5.toFixed(2)}`}
              sub={`${latest.cpu_count} CPU`}
              bad={cfg.load5_max > 0 && latest.load5 > cfg.load5_max}
              limit={cfg.load5_max > 0 ? `batas load ${cfg.load5_max}` : undefined}
            />
            <NowCard
              icon={HardDrive}
              label="Disk terpakai"
              value={`${latest.disk_used_pct.toFixed(0)}%`}
              sub={`dari ${latest.disk_total_gb.toFixed(0)} GB`}
              bad={cfg.disk_used_max_pct > 0 && latest.disk_used_pct > cfg.disk_used_max_pct}
              limit={cfg.disk_used_max_pct > 0 ? `batas ${cfg.disk_used_max_pct}%` : undefined}
            />
            <NowCard
              icon={MemoryStick}
              label="Swap terpakai"
              value={`${latest.swap_used_mb.toLocaleString("id-ID")} MB`}
              sub="memori cadangan di disk"
              bad={cfg.swap_used_max_mb > 0 && latest.swap_used_mb > cfg.swap_used_max_mb}
              limit={cfg.swap_used_max_mb > 0 ? `batas ${cfg.swap_used_max_mb} MB` : undefined}
            />
          </>
        ) : null}
      </section>

      {series.length > 0 && cfg ? (
        <section className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="RAM" description="Terpakai vs tersedia (titik terendah per interval).">
            <AreaChart data={series} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={tick(range)} minTickGap={32} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} unit=" MB" width={70} />
              <Tooltip labelFormatter={(v) => formatDateTime(String(v))} />
              <Area type="monotone" dataKey="mem_used_mb" name="Terpakai (MB)" stackId="m" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.25} />
              <Area type="monotone" dataKey="mem_available_mb" name="Tersedia (MB)" stackId="m" stroke="#10b981" fill="#10b981" fillOpacity={0.12} />
              {cfg.mem_available_min_mb > 0 ? (
                <ReferenceLine y={cfg.mem_available_min_mb} stroke="#ef4444" strokeDasharray="4 4" />
              ) : null}
            </AreaChart>
          </ChartCard>
          <ChartCard title="CPU & load" description="CPU % (rata-rata) dan load 5 menit (puncak).">
            <LineChart data={series} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={tick(range)} minTickGap={32} tick={{ fontSize: 11 }} />
              <YAxis yAxisId="pct" domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} width={50} />
              <YAxis yAxisId="load" orientation="right" tick={{ fontSize: 11 }} width={40} />
              <Tooltip labelFormatter={(v) => formatDateTime(String(v))} />
              <Line yAxisId="pct" type="monotone" dataKey="cpu_pct" name="CPU %" stroke="var(--primary)" dot={false} strokeWidth={2} />
              <Line yAxisId="load" type="monotone" dataKey="load5" name="Load 5m" stroke="#f59e0b" dot={false} strokeWidth={2} />
              {cfg.load5_max > 0 ? (
                <ReferenceLine yAxisId="load" y={cfg.load5_max} stroke="#ef4444" strokeDasharray="4 4" />
              ) : null}
            </LineChart>
          </ChartCard>
          <ChartCard title="Disk" description="Persen terpakai.">
            <LineChart data={series} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={tick(range)} minTickGap={32} tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} width={50} />
              <Tooltip labelFormatter={(v) => formatDateTime(String(v))} />
              <Line type="monotone" dataKey="disk_used_pct" name="Disk %" stroke="#8b5cf6" dot={false} strokeWidth={2} />
              {cfg.disk_used_max_pct > 0 ? (
                <ReferenceLine y={cfg.disk_used_max_pct} stroke="#ef4444" strokeDasharray="4 4" />
              ) : null}
            </LineChart>
          </ChartCard>
          <ChartCard title="Swap" description="Memori yang dipindah ke disk (puncak).">
            <LineChart data={series} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={tick(range)} minTickGap={32} tick={{ fontSize: 11 }} />
              <YAxis unit=" MB" tick={{ fontSize: 11 }} width={70} />
              <Tooltip labelFormatter={(v) => formatDateTime(String(v))} />
              <Line type="monotone" dataKey="swap_used_mb" name="Swap (MB)" stroke="#64748b" dot={false} strokeWidth={2} />
              {cfg.swap_used_max_mb > 0 ? (
                <ReferenceLine y={cfg.swap_used_max_mb} stroke="#ef4444" strokeDasharray="4 4" />
              ) : null}
            </LineChart>
          </ChartCard>
        </section>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle>Riwayat peringatan</CardTitle>
            <CardDescription>Ambang yang terlewati dan dikirim ke grup ops (50 terakhir).</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-4">
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (data?.alerts ?? []).length === 0 ? (
              <p className="px-6 pb-6 text-sm text-muted-foreground">Belum ada peringatan. Server aman. 👍</p>
            ) : (
              <ul className="divide-y">
                {data!.alerts.map((a) => (
                  <li key={a.id} className="flex items-start gap-3 px-6 py-3">
                    <Badge variant="outline" className="mt-0.5 shrink-0 border-red-300 text-red-700 dark:text-red-300">
                      {METRIC_LABEL[a.metric] || a.metric}
                    </Badge>
                    <div className="min-w-0 flex-1 text-sm">{a.message}</div>
                    <div className="shrink-0 text-xs text-muted-foreground">{formatDateTime(a.created_at)}</div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        {cfg ? <ThresholdCard initial={cfg} onSaved={() => void mutate()} /> : <Skeleton className="h-96 w-full" />}
      </section>
    </div>
  );
}

function NowCard({
  icon: Icon,
  label,
  value,
  sub,
  bad,
  limit,
}: {
  icon: typeof Cpu;
  label: string;
  value: string;
  sub: string;
  bad: boolean;
  limit?: string;
}) {
  return (
    <Card className={cn(bad && "border-red-300 bg-red-50 dark:bg-red-500/10")}>
      <CardContent className="space-y-1 p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="h-4 w-4" /> {label}
        </div>
        <div className={cn("text-2xl font-semibold tabular-nums", bad && "text-red-600 dark:text-red-300")}>{value}</div>
        <div className="text-xs text-muted-foreground">
          {sub}
          {limit ? ` · ${limit}` : ""}
        </div>
      </CardContent>
    </Card>
  );
}

function ChartCard({ title, description, children }: { title: string; description: string; children: React.ReactElement }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

const FIELDS: { key: keyof ServerMonitorSettings; label: string; hint: string; step?: number }[] = [
  { key: "mem_available_min_mb", label: "RAM tersedia minimal (MB)", hint: "Peringatan bila RAM tersedia di bawah angka ini." },
  { key: "disk_used_max_pct", label: "Disk terpakai maksimal (%)", hint: "Peringatan bila disk lebih penuh dari ini." },
  { key: "load5_max", label: "Load 5 menit maksimal", hint: "Patokan: jumlah CPU (VPS ini 2).", step: 0.1 },
  { key: "swap_used_max_mb", label: "Swap terpakai maksimal (MB)", hint: "Swap besar = RAM sering kurang." },
  { key: "alert_cooldown_minutes", label: "Jeda peringatan (menit)", hint: "Peringatan metrik yang sama tak diulang sebelum jeda ini." },
  { key: "retention_days", label: "Simpan riwayat (hari)", hint: "Data lebih lama dihapus otomatis." },
];

function ThresholdCard({ initial, onSaved }: { initial: ServerMonitorSettings; onSaved: () => void }) {
  const [f, setF] = useState<ServerMonitorSettings>(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => setF(initial), [initial]);

  async function save() {
    setSaving(true);
    try {
      const res = await updateServerMonitorSettings(f);
      setF(res.settings);
      toast.success("Ambang peringatan disimpan");
      onSaved();
    } catch (err) {
      toast.error(errMsg(err, "Gagal menyimpan"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ambang peringatan</CardTitle>
        <CardDescription>
          Dikirim ke grup WA ops (Pengaturan → Notifikasi grup, event &quot;Peringatan server&quot;). Isi 0 untuk tidak
          memantau metrik itu.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={f.alerts_enabled}
            onChange={(e) => setF((p) => ({ ...p, alerts_enabled: e.target.checked }))}
            className="h-4 w-4"
          />
          Kirim peringatan
        </label>
        {FIELDS.map((x) => (
          <div key={x.key} className="space-y-1">
            <Label htmlFor={x.key}>{x.label}</Label>
            <Input
              id={x.key}
              type="number"
              min={0}
              step={x.step ?? 1}
              value={String(f[x.key])}
              onChange={(e) => setF((p) => ({ ...p, [x.key]: Number(e.target.value) || 0 }))}
            />
            <p className="text-xs text-muted-foreground">{x.hint}</p>
          </div>
        ))}
        <Button onClick={() => void save()} disabled={saving} className="w-full">
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Simpan
        </Button>
      </CardContent>
    </Card>
  );
}

