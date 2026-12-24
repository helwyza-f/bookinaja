"use client";

// Kontak & sosial - paritas business_contact_screen mobile. Alamat & titik peta
// TIDAK di sini (satu-satunya tempat: Info usaha).

import { useState } from "react";
import { AtSign, Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionShell } from "./section-shell";
import type { SectionProps } from "./types";

type Draft = {
  whatsapp_number: string;
  phone: string;
  business_email: string;
  instagram_url: string;
  tiktok_url: string;
  map_iframe_url: string;
  socials: { platform: string; handle: string }[];
};

// Media sosial lain (paritas mobile business_contact_screen), maks 4.
const PLATFORMS = [
  { value: "facebook", label: "Facebook" },
  { value: "x", label: "X (Twitter)" },
  { value: "youtube", label: "YouTube" },
  { value: "threads", label: "Threads" },
  { value: "website", label: "Website" },
  { value: "lainnya", label: "Lainnya" },
];
const platformLabel = (v?: string) => PLATFORMS.find((p) => p.value === v)?.label ?? "Lainnya";

export function ContactLocationSection({ profile, saving, onSave }: SectionProps) {
  // Data lama bisa berupa objek kosong, bukan daftar.
  const savedSocials = (Array.isArray(profile.socials) ? profile.socials : []).filter(
    (x) => (x?.handle || "").trim(),
  );
  const fromProfile = (): Draft => ({
    whatsapp_number: profile.whatsapp_number || "",
    phone: profile.phone || "",
    business_email: profile.business_email || "",
    instagram_url: profile.instagram_url || "",
    tiktok_url: profile.tiktok_url || "",
    map_iframe_url: profile.map_iframe_url || "",
    socials: savedSocials.map((x) => ({ platform: x.platform || "facebook", handle: x.handle || "" })),
  });
  const [draft, setDraft] = useState<Draft>(fromProfile);
  const [editing, setEditing] = useState(false);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setDraft({ ...draft, [k]: e.target.value });

  return (
    <SectionShell
      title="Kontak & sosial"
      description="WhatsApp, telepon, email, dan media sosial yang tampil di halaman publik."
      icon={AtSign}
      saving={saving}
      editing={editing}
      onEdit={() => setEditing(true)}
      onCancel={() => {
        setDraft(fromProfile());
        setEditing(false);
      }}
      onSave={() => {
        onSave({
          ...draft,
          socials: draft.socials
            .map((x) => ({ platform: x.platform, handle: x.handle.trim() }))
            .filter((x) => x.handle),
        });
        setEditing(false);
      }}
      view={
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <PreviewChip label="WhatsApp" ready={Boolean(profile.whatsapp_number)} />
            <PreviewChip label="Sosial" ready={Boolean(profile.instagram_url || profile.tiktok_url)} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Row label="WhatsApp" value={profile.whatsapp_number} />
            <Row label="Telepon" value={profile.phone} />
            <Row label="Email bisnis" value={profile.business_email} />
            <Row label="Instagram" value={profile.instagram_url} />
            <Row label="TikTok" value={profile.tiktok_url} />
            {savedSocials.map((x, i) => (
              <Row key={i} label={platformLabel(x.platform)} value={x.handle} />
            ))}
            <Row label="Google Maps embed" value={profile.map_iframe_url ? "Terpasang" : ""} />
          </div>
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="WhatsApp (wajib)">
          <Input value={draft.whatsapp_number} onChange={set("whatsapp_number")} placeholder="08xxxxxxxxxx" inputMode="tel" />
        </Field>
        <Field label="Telepon (opsional)">
          <Input value={draft.phone} onChange={set("phone")} placeholder="Nomor telepon, bila beda dari WhatsApp" inputMode="tel" />
        </Field>
        <Field label="Email bisnis (opsional)">
          <Input value={draft.business_email} onChange={set("business_email")} placeholder="email kontak publik" inputMode="email" />
        </Field>
        <Field label="Instagram">
          <Input value={draft.instagram_url} onChange={set("instagram_url")} placeholder="https://instagram.com/…" />
        </Field>
        <Field label="TikTok">
          <Input value={draft.tiktok_url} onChange={set("tiktok_url")} placeholder="https://tiktok.com/@…" />
        </Field>
        <div className="md:col-span-2">
          <Field label="Media sosial lain">
            <div className="space-y-2">
              {draft.socials.map((x, i) => (
                <div key={i} className="flex gap-2">
                  <select
                    value={PLATFORMS.some((p) => p.value === x.platform) ? x.platform : "lainnya"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        socials: draft.socials.map((y, j) => (j === i ? { ...y, platform: e.target.value } : y)),
                      })
                    }
                    className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/5"
                  >
                    {PLATFORMS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <Input
                    value={x.handle}
                    placeholder="@username atau URL"
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        socials: draft.socials.map((y, j) => (j === i ? { ...y, handle: e.target.value } : y)),
                      })
                    }
                  />
                  <button
                    type="button"
                    aria-label="Hapus"
                    onClick={() => setDraft({ ...draft, socials: draft.socials.filter((_, j) => j !== i) })}
                    className="shrink-0 rounded-lg px-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {draft.socials.length < 4 ? (
                <button
                  type="button"
                  onClick={() =>
                    setDraft({ ...draft, socials: [...draft.socials, { platform: "facebook", handle: "" }] })
                  }
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--bookinaja-600)]"
                >
                  <Plus className="h-4 w-4" /> Tambah media sosial
                </button>
              ) : null}
            </div>
          </Field>
        </div>
        <Field label="Google Maps embed (opsional)">
          <Input value={draft.map_iframe_url} onChange={set("map_iframe_url")} placeholder="URL embed Google Maps" />
        </Field>
      </div>
    </SectionShell>
  );
}

function Row({ label, value }: { label: string; value?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-white/[0.03]">
      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{label}</div>
      <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">{value || "-"}</div>
    </div>
  );
}

function PreviewChip({ label, ready }: { label: string; ready: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-white/[0.03] dark:text-slate-200">
      <span className={`h-2 w-2 rounded-full ${ready ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-700"}`} />
      {label}: {ready ? "Terisi" : "Belum"}
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-300">{label}</Label>
      {children}
    </div>
  );
}
