"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import {
  getLeadStats,
  getLeadTable,
  saveOutreachTemplate,
  type LeadTableFilter,
} from "@/lib/wa-crm";
import { isLimitedMember } from "@/lib/role";
import { CreateLeadDialog } from "./create-dialog";
import { ImportLeadsDialog } from "./import-dialog";
import { LeadsTable } from "./leads-table";
import { DEFAULT_OUTREACH_TEMPLATE } from "./outreach";
import { OutreachSummaryCard } from "./summary-card";
import { OutreachTemplateDialog } from "./template-dialog";

export default function LeadsPage() {
  return (
    <Suspense fallback={null}>
      <Leads limited={isLimitedMember()} />
    </Suspense>
  );
}

// limited = tim outreach: semua lead bisa dilihat dan dikelola; template pesan,
// ekspor, dan urusan tenant tetap milik owner.
function Leads({ limited }: { limited: boolean }) {
  const search = useSearchParams();
  const { mutate } = useSWRConfig();
  const [tab, setTab] = useState<"list" | "result">("list");
  const { data: stats } = useSWR("lead-stats", getLeadStats);
  const { data: head } = useSWR(["lead-table", "template"], () =>
    getLeadTable({ limit: 1 }),
  );

  const contact = search.get("contact") || undefined;
  const initialFilter: LeadTableFilter = contact
    ? { contact_id: contact }
    : search.get("follow_up") === "due"
      ? { status: "follow_up" }
      : {};

  function refresh() {
    void mutate(
      (key) =>
        key === "lead-stats" || (Array.isArray(key) && key[0] === "lead-table"),
    );
  }

  const cities = Object.keys(stats?.by_city ?? {})
    .filter((c) => c && c !== "(tanpa kota)")
    .sort();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border bg-muted/40 p-1 text-sm">
          {(
            [
              ["list", "Daftar lead"],
              ["result", "Hasil outreach"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className={`rounded-md px-3 py-1.5 ${
                tab === key
                  ? "bg-background font-medium shadow-sm"
                  : "text-muted-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!limited && (
            <OutreachTemplateDialog
              value={head?.template || DEFAULT_OUTREACH_TEMPLATE}
              onSave={async (text) => {
                await saveOutreachTemplate(text);
                refresh();
              }}
            />
          )}
          <ImportLeadsDialog onDone={refresh} defaultCities={cities} />
          <CreateLeadDialog onCreated={refresh} />
        </div>
      </div>
      {tab === "list" ? (
        <LeadsTable
          key={contact ?? "all"}
          limited={limited}
          initialFilter={initialFilter}
        />
      ) : (
        <OutreachSummaryCard />
      )}
    </div>
  );
}
