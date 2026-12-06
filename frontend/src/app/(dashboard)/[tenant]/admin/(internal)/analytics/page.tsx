"use client";

// Analitik lanjutan (Pro) Fase 1 - paritas mobile advanced_analytics_screen:
// insight otomatis, heatmap hari×jam (omzet), keterisian unit, kontribusi menu,
// retensi, pelanggan berisiko hilang. Data GET /bookings/analytics-advanced
// (booking + order kasir). Gate plan via ProRouteGate di layout admin.
import { useCallback, useEffect, useState } from "react";
import { Lightbulb, Loader2, MessageCircle } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

type HeatCell = { dow: number; hour: number; count: number; revenue: number };
type Util = { resource_id: string; name: string; bookings: number; booked_hours: number; open_hours: number; rate: number };
type MenuItem = { name: string; qty: number; revenue: number; share: number; change_pct?: number | null };
type AtRisk = { customer_id: string; name: string; phone: string; visits: number; total_spent: number; days_since: number };
type Data = {
  retention?: { total_customers: number; returning_customers: number; new_customers: number; repeat_rate: number };
  heatmap?: HeatCell[];
  utilization?: Util[];
  menu_mix?: MenuItem[];
  at_risk?: AtRisk[];
  insights?: string[];
};

const rp = (v: number) => `Rp${new Intl.NumberFormat("id-ID").format(Math.round(v || 0))}`;
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_NAME: Record<number, string> = { 0: "Min", 1: "Sen", 2: "Sel", 3: "Rab", 4: "Kam", 5: "Jum", 6: "Sab" };

function waLink(phone: string) {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  return `https://wa.me/${d}`;
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]", className)}>
      {children}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-sm font-bold text-slate-950 dark:text-white">{title}</h2>
        {hint ? <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => (
  <Card>
    <p className="text-sm text-slate-500">{text}</p>
  </Card>
);

export default function AdvancedAnalyticsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (d: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/bookings/analytics-advanced?days=${d}`);
      setData(res.data || {});
    } catch (e) {
      const err = e as { response?: { data?: { error?: string } } };
      setError(err.response?.data?.error || "Gagal memuat analitik");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(days);
  }, [days, load]);

  const heat = data?.heatmap ?? [];
  const util = data?.utilization ?? [];
  const menu = data?.menu_mix ?? [];
  const risk = data?.at_risk ?? [];
  const insights = data?.insights ?? [];
  const ret = data?.retention;

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-3 pb-20 pt-3 md:px-6 md:pt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">Analitik lanjutan</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Kapan paling ramai, unit &amp; menu yang laku, dan pelanggan yang mulai hilang.
          </p>
        </div>
        <div className="flex gap-2">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={cn(
                "h-9 rounded-full border px-4 text-sm font-semibold transition",
                days === d
                  ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
              )}
            >
              {d} hari
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      ) : error ? (
        <Empty text={error} />
      ) : (
        <div className={cn("space-y-5", loading && "opacity-60")}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}

          {insights.length > 0 ? (
            <div className="rounded-2xl bg-[var(--bookinaja-50)] p-4 dark:bg-white/5">
              <p className="flex items-center gap-1.5 text-sm font-bold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]">
                <Lightbulb className="h-4 w-4" /> Insight
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-800 dark:text-slate-200">
                {insights.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Section title="Kapan paling ramai" hint="Omzet per hari & jam - makin gelap makin ramai.">
              {heat.length === 0 ? <Empty text="Belum ada transaksi pada periode ini." /> : <Heatmap cells={heat} />}
            </Section>

            {ret ? (
              <Section title="Retensi pelanggan">
                <Card className="space-y-3">
                  <span className="inline-flex rounded-full bg-[var(--bookinaja-50)] px-2.5 py-0.5 text-xs font-bold text-[var(--bookinaja-700)] dark:bg-white/5 dark:text-[var(--bookinaja-200)]">
                    {Math.round((ret.repeat_rate || 0) * 100)}% kembali
                  </span>
                  <div className="divide-y divide-slate-100 dark:divide-white/5">
                    {[
                      ["Total pelanggan", ret.total_customers, "text-slate-950 dark:text-white"],
                      ["Kembali lagi", ret.returning_customers, "text-[var(--bookinaja-600)]"],
                      ["Pelanggan baru", ret.new_customers, "text-emerald-600"],
                    ].map(([l, v, c]) => (
                      <div key={String(l)} className="flex items-center justify-between py-2.5 text-sm">
                        <span className="text-slate-900 dark:text-white">{String(l)}</span>
                        <span className={cn("font-semibold", String(c))}>{String(v)}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              </Section>
            ) : null}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {util.length > 0 ? (
              <Section title="Keterisian unit" hint="Jam terbooking dibanding jam buka.">
                <Card className="space-y-3">
                  {util.map((u) => (
                    <div key={u.resource_id}>
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-semibold text-slate-900 dark:text-white">{u.name}</span>
                        <span className="font-bold tabular-nums">{Math.round(u.rate * 100)}%</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                        <div
                          className={cn("h-full rounded-full", u.rate < 0.3 ? "bg-amber-500" : "bg-[var(--bookinaja-600)]")}
                          style={{ width: `${Math.max(2, Math.min(100, u.rate * 100))}%` }}
                        />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {Math.round(u.booked_hours)} dari {Math.round(u.open_hours)} jam buka · {u.bookings} booking
                      </p>
                    </div>
                  ))}
                </Card>
              </Section>
            ) : null}

            {menu.length > 0 ? (
              <Section title="Kontribusi menu" hint="Porsi omzet tiap item & perubahan dari periode sebelumnya.">
                <Card className="divide-y divide-slate-100 py-1 dark:divide-white/5">
                  {menu.map((m) => (
                    <div key={m.name} className="flex items-center gap-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">{m.name}</p>
                        <p className="text-xs text-slate-500">
                          {m.qty} terjual · {Math.round(m.share * 100)}% omzet
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold tabular-nums">{rp(m.revenue)}</p>
                        {m.change_pct != null ? (
                          <p className={cn("text-xs font-semibold", m.change_pct >= 0 ? "text-emerald-600" : "text-rose-600")}>
                            {m.change_pct >= 0 ? "▲" : "▼"}
                            {Math.round(Math.abs(m.change_pct) * 100)}%
                          </p>
                        ) : (
                          <p className="text-xs text-slate-400">baru</p>
                        )}
                      </div>
                    </div>
                  ))}
                </Card>
              </Section>
            ) : null}

            <Section title="Pelanggan berisiko hilang" hint="Pernah datang 2+ kali, tapi sudah 30+ hari tidak kembali.">
              {risk.length === 0 ? (
                <Empty text="Belum ada - pelanggan rutinmu masih aktif." />
              ) : (
                <Card className="divide-y divide-slate-100 py-1 dark:divide-white/5">
                  {risk.map((c) => (
                    <div key={c.customer_id} className="flex items-center gap-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">{c.name}</p>
                        <p className="text-xs text-slate-500">
                          {c.days_since} hari lalu · {c.visits}× kunjungan · {rp(c.total_spent)}
                        </p>
                      </div>
                      {c.phone?.trim() ? (
                        <a
                          href={waLink(c.phone)}
                          target="_blank"
                          rel="noreferrer"
                          title="Sapa lewat WhatsApp"
                          className="flex h-9 w-9 items-center justify-center rounded-xl text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10"
                        >
                          <MessageCircle className="h-4 w-4" />
                        </a>
                      ) : null}
                    </div>
                  ))}
                </Card>
              )}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}

function Heatmap({ cells }: { cells: HeatCell[] }) {
  const map = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c]));
  const hoursUsed = cells.map((c) => c.hour);
  const minH = Math.min(...hoursUsed);
  const maxH = Math.max(...hoursUsed);
  const maxRev = Math.max(1, ...cells.map((c) => c.revenue));
  const hours = Array.from({ length: maxH - minH + 1 }, (_, i) => minH + i);
  return (
    <Card className="overflow-x-auto">
      <table className="border-separate border-spacing-1">
        <tbody>
          {DAY_ORDER.map((d) => (
            <tr key={d}>
              <th className="pr-2 text-left text-xs font-bold text-slate-500">{DAY_NAME[d]}</th>
              {hours.map((h) => {
                const c = map.get(`${d}-${h}`);
                const f = c ? c.revenue / maxRev : 0;
                return (
                  <td
                    key={h}
                    title={c ? `${DAY_NAME[d]} ${String(h).padStart(2, "0")}:00 · ${c.count} transaksi · ${rp(c.revenue)}` : undefined}
                    className="h-6 w-7 rounded"
                    style={{
                      background: c
                        ? `color-mix(in srgb, var(--bookinaja-600) ${Math.round(15 + 85 * f)}%, transparent)`
                        : "var(--admin-line, rgba(148,163,184,0.15))",
                    }}
                  />
                );
              })}
            </tr>
          ))}
          <tr>
            <th />
            {hours.map((h) => (
              <td key={h} className="text-center text-[10px] text-slate-400">
                {String(h).padStart(2, "0")}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </Card>
  );
}
