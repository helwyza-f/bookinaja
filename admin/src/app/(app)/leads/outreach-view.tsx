"use client";

import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Loader2, MessageCircle, Phone, Search } from "lucide-react";
import {
  getOutreachSummary,
  getWorklist,
  setLeadPhone,
  type WorkLead,
} from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_OUTREACH_TEMPLATE,
  outcomeLabel,
  waMeUrl,
  waPhone,
  type OutreachChannel,
} from "./outreach";
import { OutreachResultDialog } from "./result-dialog";

type TabKey = "prospects" | "follow_ups" | "interested" | "missing_phone";

const TABS: { key: TabKey; label: string; empty: string }[] = [
  {
    key: "prospects",
    label: "Hubungi hari ini",
    empty: "Tidak ada prospek baru untuk dihubungi.",
  },
  {
    key: "follow_ups",
    label: "Follow-up",
    empty: "Tidak ada follow-up untuk hari ini.",
  },
  {
    key: "interested",
    label: "Tertarik",
    empty: "Belum ada yang tertarik. Yang tertarik akan terkumpul di sini.",
  },
  {
    key: "missing_phone",
    label: "Lengkapi nomor",
    empty: "Semua lead sudah punya nomor HP.",
  },
];

function formatTime(iso?: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function errorText(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data
      ?.error || fallback
  );
}

// Layar kerja harian orang outreach. Tampil juga di tab Outreach milik owner.
export function OutreachView() {
  const { mutate: mutateAll } = useSWRConfig();
  const { data, error, mutate } = useSWR("outreach-worklist", getWorklist, {
    refreshInterval: 60000,
  });
  const [tab, setTab] = useState<TabKey>("prospects");
  const [target, setTarget] = useState<{
    lead: WorkLead;
    channel: OutreachChannel;
  } | null>(null);

  if (error && !data) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center text-sm">
        <p>Daftar gagal dimuat.</p>
        <Button className="mt-3" variant="outline" onClick={() => mutate()}>
          Coba lagi
        </Button>
      </div>
    );
  }
  if (!data)
    return <div className="text-sm text-muted-foreground">Memuat…</div>;

  function refresh() {
    void mutate();
    void mutateAll(
      (key) =>
        key === "leads-today" ||
        key === "lead-stats" ||
        (Array.isArray(key) && ["leads", "outreach-summary"].includes(key[0])),
    );
  }

  function contact(lead: WorkLead, channel: OutreachChannel) {
    if (channel === "call") {
      window.location.href = `tel:+${waPhone(lead)}`;
    } else {
      // Pesan perkenalan hanya untuk kontak pertama.
      const tpl = lead.last_contacted_at
        ? ""
        : data?.template || DEFAULT_OUTREACH_TEMPLATE;
      window.open(waMeUrl(lead, tpl), "_blank", "noopener");
    }
    setTarget({ lead, channel });
  }

  const active = TABS.find((t) => t.key === tab)!;
  const items = data[tab];
  const quotaDone = tab === "prospects" && data.done_today >= data.quota;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border bg-card p-4">
        <div>
          <div className="text-sm text-muted-foreground">
            Prospek baru dihubungi hari ini
          </div>
          <div className="text-2xl font-semibold tabular-nums">
            {data.done_today}
            <span className="text-base font-normal text-muted-foreground">
              {" "}
              dari {data.quota}
            </span>
          </div>
        </div>
        <div className="text-sm text-muted-foreground">
          {data.prospects_left} prospek siap dihubungi
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary"
            style={{
              width: `${Math.min(100, (data.done_today / data.quota) * 100)}%`,
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1 text-sm sm:flex sm:w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            aria-pressed={tab === t.key}
            className={`min-h-10 rounded-md px-3 py-1.5 ${
              tab === t.key
                ? "bg-background font-medium shadow-sm"
                : "text-muted-foreground"
            }`}
          >
            {t.label}{" "}
            <span className="tabular-nums opacity-70">{data[t.key].length}</span>
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {quotaDone
            ? "Jatah hari ini selesai. Dibatasi supaya nomor WhatsApp tidak diblokir, lanjut lagi besok."
            : active.empty}
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((lead) => (
            <li
              key={lead.id}
              className="flex flex-col gap-3 rounded-xl border bg-card p-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="font-medium leading-snug">
                  {lead.name || lead.phone || "(tanpa nama)"}
                </div>
                <div className="text-sm text-muted-foreground">
                  {[lead.business_category, lead.area, lead.city]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                {lead.last_contact_outcome && (
                  <div className="text-sm">
                    {outcomeLabel(
                      lead.last_contact_outcome,
                      lead.last_contact_channel,
                    )}
                    <span className="text-muted-foreground">
                      {" "}
                      · {formatTime(lead.last_contacted_at)}
                    </span>
                  </div>
                )}
                {lead.last_remark && (
                  <div className="text-sm text-muted-foreground">
                    “{lead.last_remark}”
                  </div>
                )}
                {tab === "follow_ups" && (
                  <div className="text-sm font-medium text-amber-600">
                    Jadwal {formatTime(lead.next_follow_up_at)}
                  </div>
                )}
              </div>
              <div className="mt-auto">
                {tab === "missing_phone" ? (
                  <PhoneForm lead={lead} onSaved={refresh} />
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Button onClick={() => contact(lead, "whatsapp")}>
                      <MessageCircle className="h-4 w-4" /> WhatsApp
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => contact(lead, "call")}
                    >
                      <Phone className="h-4 w-4" /> Telepon
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <OutreachResultDialog
        target={target}
        onClose={() => setTarget(null)}
        onSaved={() => {
          setTarget(null);
          refresh();
        }}
      />
    </div>
  );
}

function PhoneForm({
  lead,
  onSaved,
}: {
  lead: WorkLead;
  onSaved: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const query = encodeURIComponent(
    [lead.name, lead.city, "nomor whatsapp"].filter(Boolean).join(" "),
  );

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await setLeadPhone(lead.id, phone);
      toast.success("Nomor tersimpan");
      onSaved();
    } catch (err) {
      toast.error(errorText(err, "Gagal menyimpan nomor"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      {lead.phone && (
        <div className="text-xs text-muted-foreground">
          Nomor sekarang: {lead.phone}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="08…"
          aria-label={`Nomor HP ${lead.name}`}
        />
        <Button type="submit" disabled={saving || phone.trim().length < 9}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Simpan"}
        </Button>
      </div>
      <a
        href={`https://www.google.com/search?q=${query}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center text-sm text-primary hover:underline"
      >
        <Search className="mr-1 h-3.5 w-3.5" /> Cari di Google
      </a>
    </form>
  );
}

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
