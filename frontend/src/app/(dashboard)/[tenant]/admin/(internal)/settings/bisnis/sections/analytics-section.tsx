"use client";

import { useEffect, useState } from "react";
import { Lightbulb } from "lucide-react";
import api from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Stage = { key: string; sessions: number };
type SiteAnalytics = {
  days: number;
  page_views: number;
  stages: Stage[];
  previous?: Stage[];
  sources: { source: string; sessions: number }[];
  daily: { day: string; visitors: number; bookings: number }[];
};

const STAGE_LABEL: Record<string, string> = {
  page_view: "Kunjungan",
  booking_view: "Buka halaman booking",
  booking_start: "Mulai isi form",
  booking_submit: "Booking terkirim",
};

const STAGE_TIP: Record<string, string> = {
  booking_view:
    "Banyak pengunjung tidak lanjut ke halaman booking. Tonjolkan tombol booking & tampilkan harga di halaman utama.",
  booking_start:
    "Banyak yang membuka halaman booking tapi tidak mulai mengisi. Cek apakah slot/jadwal tersedia dan foto unitnya jelas.",
  booking_submit:
    "Banyak yang berhenti di tengah form. Kurangi pertanyaan wajib di Form Booking.",
};

const SOURCE_LABEL: Record<string, string> = {
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  google: "Google",
  tiktok: "TikTok",
  facebook: "Facebook",
  bookinaja: "Jelajah Bookinaja",
  langsung: "Langsung / tautan",
  lainnya: "Lainnya",
};

const RANGES = [
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
  { days: 90, label: "90 hari" },
];

export function AnalyticsSection() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<SiteAnalytics | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "forbidden" | "error">("loading");

  useEffect(() => {
    let alive = true;
    api
      .get<SiteAnalytics>("/admin/site-analytics", { params: { days } })
      .then((res) => {
        if (!alive) return;
        setData(res.data);
        setState("ok");
      })
      .catch((err: { response?: { status?: number } }) => {
        if (!alive) return;
        setState(err?.response?.status === 403 ? "forbidden" : "error");
      });
    return () => {
      alive = false;
    };
  }, [days]);

  const stages = data?.stages ?? [];
  const top = Math.max(stages[0]?.sessions ?? 0, 1);
  // Tahap dengan penurunan (relatif) terbesar → saran.
  let worst: { key: string; drop: number } | null = null;
  for (let i = 1; i < stages.length; i++) {
    const prev = stages[i - 1].sessions;
    if (prev < 5) continue;
    const drop = 1 - stages[i].sessions / prev;
    if (!worst || drop > worst.drop) worst = { key: stages[i].key, drop };
  }
  const prevVisits = data?.previous?.[0]?.sessions ?? 0;
  const visits = stages[0]?.sessions ?? 0;
  const submits = stages[3]?.sessions ?? 0;
  const conversion = visits > 0 ? Math.round((submits / visits) * 1000) / 10 : 0;
  const maxDaily = Math.max(1, ...(data?.daily ?? []).map((d) => d.visitors));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Rentang waktu">
        {RANGES.map((r) => (
          <button
            key={r.days}
            type="button"
            onClick={() => {
              if (r.days === days) return;
              setState("loading");
              setDays(r.days);
            }}
            aria-pressed={days === r.days}
            className={cn(
              "min-h-10 rounded-full px-4 text-sm font-medium transition",
              days === r.days
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/10 dark:bg-slate-950 dark:text-slate-300",
            )}
          >
            {r.label}
          </button>
        ))}
      </div>

      {state === "loading" ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      ) : state === "forbidden" ? (
        <Notice>Akunmu belum punya izin melihat analitik. Minta owner menambahkan izin “Analitik”.</Notice>
      ) : state === "error" || !data ? (
        <Notice>Analitik gagal dimuat. Coba muat ulang halaman.</Notice>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Pengunjung" value={visits.toLocaleString("id-ID")} hint={delta(visits, prevVisits)} />
            <Stat label="Booking dari website" value={submits.toLocaleString("id-ID")} />
            <Stat label="Konversi" value={`${conversion.toLocaleString("id-ID")}%`} hint="pengunjung → booking" />
          </div>

          <Card title="Perjalanan pengunjung">
            {visits === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Belum ada kunjungan di periode ini. Bagikan link websitemu di bio Instagram & status WhatsApp — angka akan muncul di sini.
              </p>
            ) : (
              <ol className="space-y-3">
                {stages.map((s, i) => {
                  const prev = i > 0 ? stages[i - 1].sessions : 0;
                  const pct = i > 0 && prev > 0 ? Math.round((s.sessions / prev) * 100) : null;
                  return (
                    <li key={s.key}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-slate-700 dark:text-slate-300">{STAGE_LABEL[s.key] ?? s.key}</span>
                        <span className="font-semibold text-slate-950 dark:text-white">
                          {s.sessions.toLocaleString("id-ID")}
                          {pct !== null ? <span className="ml-1.5 font-normal text-slate-500">· {pct}% lanjut</span> : null}
                        </span>
                      </div>
                      <div className="mt-1.5 h-3 rounded-full bg-slate-100 dark:bg-white/5">
                        <div
                          className={cn("h-3 rounded-full", i === 3 ? "bg-orange-500" : "bg-[var(--bookinaja-600)]")}
                          style={{ width: `${Math.max(2, (s.sessions / top) * 100)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            {worst && worst.drop > 0.5 && STAGE_TIP[worst.key] ? (
              <div className="mt-4 flex gap-2.5 rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-200">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{STAGE_TIP[worst.key]}</span>
              </div>
            ) : null}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Pengunjung per hari">
              <div className="flex h-32 items-end gap-[3px]" role="img" aria-label="Grafik pengunjung per hari">
                {data.daily.map((d) => (
                  <div
                    key={d.day}
                    title={`${d.day}: ${d.visitors} pengunjung, ${d.bookings} booking`}
                    className="flex-1 rounded-t bg-[var(--bookinaja-500)]/80"
                    style={{ height: `${Math.max(2, (d.visitors / maxDaily) * 100)}%` }}
                  />
                ))}
              </div>
              <div className="mt-2 flex justify-between text-xs text-slate-500">
                <span>{data.daily[0]?.day}</span>
                <span>{data.daily[data.daily.length - 1]?.day}</span>
              </div>
            </Card>
            <Card title="Asal pengunjung">
              {data.sources.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">Belum ada data.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {data.sources.map((s) => (
                    <li key={s.source} className="flex justify-between gap-3">
                      <span className="text-slate-700 dark:text-slate-300">{SOURCE_LABEL[s.source] ?? s.source}</span>
                      <span className="font-semibold text-slate-950 dark:text-white">{s.sessions.toLocaleString("id-ID")}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-xs text-slate-500">
                Tip: tambahkan <code>?utm_source=instagram</code> di link bio supaya sumbernya tercatat tepat.
              </p>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function delta(now: number, before: number): string | undefined {
  if (before <= 0) return undefined;
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}% vs periode lalu`;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">{value}</div>
      {hint ? <div className="mt-0.5 text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
      <h2 className="mb-3 text-sm font-semibold text-slate-950 dark:text-white">{title}</h2>
      {children}
    </section>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
      {children}
    </div>
  );
}
