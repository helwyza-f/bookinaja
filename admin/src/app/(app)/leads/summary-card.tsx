"use client";

import { useState } from "react";
import useSWR from "swr";
import { getOutreachSummary } from "@/lib/wa-crm";

const PERIODS = [
  { days: 1, label: "Hari ini" },
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
];

// Ringkasan untuk owner: hasil outreach per periode dan per orang.
export function OutreachSummaryCard() {
  const [days, setDays] = useState(7);
  const { data } = useSWR(
    ["outreach-summary", days],
    () => getOutreachSummary(days),
    { refreshInterval: 60000, keepPreviousData: true },
  );
  const tiles = [
    { label: "Dihubungi", value: data?.contacted },
    { label: "Dibalas", value: data?.replied },
    { label: "Tertarik", value: data?.interested },
    { label: "Jadi trial", value: data?.trial },
  ];
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Hasil outreach</h2>
        <div className="flex gap-1 rounded-lg border bg-muted/40 p-1 text-sm">
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={days === p.days}
              onClick={() => setDays(p.days)}
              className={`rounded-md px-3 py-1 ${
                days === p.days
                  ? "bg-background font-medium shadow-sm"
                  : "text-muted-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label}>
            <dt className="text-sm text-muted-foreground">{t.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">
              {t.value ?? "-"}
            </dd>
          </div>
        ))}
      </dl>
      {data && data.members.length > 0 && (
        <ul className="divide-y border-t text-sm">
          {data.members.map((m) => (
            <li
              key={m.email || "admin"}
              className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2"
            >
              <span className="font-medium">
                {m.name || m.email || "Platform admin"}
              </span>
              <span className="text-muted-foreground">
                {m.contacted} dihubungi · {m.replied} dibalas · {m.interested}{" "}
                tertarik · {m.trial} trial
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
