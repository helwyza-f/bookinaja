"use client";

// Kontak & sosial - paritas business_contact_screen mobile. Alamat & titik peta
// TIDAK di sini (satu-satunya tempat: Info usaha).

import { useState } from "react";
import { AtSign } from "lucide-react";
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
};

export function ContactLocationSection({ profile, saving, onSave }: SectionProps) {
  const fromProfile = (): Draft => ({
    whatsapp_number: profile.whatsapp_number || "",
    phone: profile.phone || "",
    business_email: profile.business_email || "",
    instagram_url: profile.instagram_url || "",
    tiktok_url: profile.tiktok_url || "",
    map_iframe_url: profile.map_iframe_url || "",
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
        onSave({ ...draft });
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
