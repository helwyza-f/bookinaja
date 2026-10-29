"use client";

// Tema — mirror business_theme_screen mobile (nilai 1:1 dgn web): pilih preset
// (menerapkan bundle), warna aksen, lalu sumbu lanjutan surface/font/radius.
import { useState } from "react";
import { Brush, Check } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { SectionShell, ViewGrid, ViewItem } from "./section-shell";
import type { SectionProps, TenantProfile } from "./types";

type Theme = NonNullable<TenantProfile["theme"]>;

const PRESETS: { value: string; label: string; primary: string; accent: string; surface: string; font: string; radius: string }[] = [
  { value: "bookinaja-classic", label: "Klasik", primary: "#2563EB", accent: "#0F1F4A", surface: "soft", font: "bold", radius: "rounded" },
  { value: "boutique", label: "Boutique", primary: "#0F766E", accent: "#1F2937", surface: "layered", font: "elegant", radius: "soft" },
  { value: "sunset-glow", label: "Sunset", primary: "#EA580C", accent: "#7C2D12", surface: "layered", font: "elegant", radius: "soft" },
  { value: "playful", label: "Playful", primary: "#16A34A", accent: "#14532D", surface: "bright", font: "playful", radius: "rounded" },
  { value: "mono-luxe", label: "Mono Luxe", primary: "#111827", accent: "#475569", surface: "contrast", font: "minimal", radius: "square" },
  { value: "dark-pro", label: "Dark Pro", primary: "#7C3AED", accent: "#111827", surface: "contrast", font: "modern", radius: "square" },
];

const PALETTE = ["#2563EB", "#0F766E", "#16A34A", "#EA580C", "#F04438", "#7C3AED", "#EE46BC", "#111827", "#475569", "#0F1F4A"];
const SURFACES = [
  { value: "soft", label: "Lembut" },
  { value: "bright", label: "Cerah" },
  { value: "layered", label: "Berlapis" },
  { value: "contrast", label: "Kontras" },
];
const FONTS = [
  { value: "bold", label: "Tebal" },
  { value: "modern", label: "Modern" },
  { value: "elegant", label: "Elegan" },
  { value: "playful", label: "Playful" },
  { value: "minimal", label: "Minimal" },
];
const RADII = [
  { value: "rounded", label: "Bulat" },
  { value: "soft", label: "Lembut" },
  { value: "square", label: "Kotak" },
];

const labelOf = (list: { value: string; label: string }[], v?: string) =>
  list.find((o) => o.value === v)?.label || "-";

const DEFAULT: Theme = {
  preset: "bookinaja-classic",
  primary_color: "#2563EB",
  accent_color: "#0F1F4A",
  surface_style: "soft",
  font_style: "bold",
  radius_style: "rounded",
};

export function ThemeSection({ profile, saving, onSave }: SectionProps) {
  const [editing, setEditing] = useState(false);
  const base = () => ({ ...DEFAULT, ...(profile.theme || {}) });
  const [draft, setDraft] = useState<Theme>(base);

  const applyPreset = (p: (typeof PRESETS)[number]) =>
    setDraft({
      preset: p.value,
      primary_color: p.primary,
      accent_color: p.accent,
      surface_style: p.surface,
      font_style: p.font,
      radius_style: p.radius,
    });

  return (
    <SectionShell
      title="Tema"
      description="Preset tampilan, warna aksen, dan sudut — diterapkan ke halaman publik."
      icon={Brush}
      saving={saving}
      editing={editing}
      onEdit={() => {
        setDraft(base());
        setEditing(true);
      }}
      onCancel={() => {
        setDraft(base());
        setEditing(false);
      }}
      onSave={() => {
        onSave({ theme: draft });
        setEditing(false);
      }}
      view={
        <ViewGrid>
          <ViewItem label="Preset" value={PRESETS.find((p) => p.value === (profile.theme?.preset || DEFAULT.preset))?.label} />
          <ViewItem
            label="Warna aksen"
            value={
              <span className="inline-flex items-center gap-2">
                <span className="h-4 w-4 rounded-full ring-1 ring-slate-200" style={{ background: profile.theme?.accent_color || DEFAULT.accent_color }} />
                {profile.theme?.accent_color || DEFAULT.accent_color}
              </span>
            }
          />
          <ViewItem label="Surface" value={labelOf(SURFACES, profile.theme?.surface_style || DEFAULT.surface_style)} />
          <ViewItem label="Sudut" value={labelOf(RADII, profile.theme?.radius_style || DEFAULT.radius_style)} />
        </ViewGrid>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Preset</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PRESETS.map((p) => {
              const on = draft.preset === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border p-3 text-left transition",
                    on ? "border-[var(--bookinaja-600)] ring-1 ring-[var(--bookinaja-600)]/30" : "border-slate-200 hover:border-[var(--bookinaja-300)] dark:border-white/10",
                  )}
                >
                  <span className="flex gap-1">
                    <span className="h-5 w-5 rounded-full" style={{ background: p.primary }} />
                    <span className="h-5 w-5 rounded-full" style={{ background: p.accent }} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-white">{p.label}</span>
                  {on ? <Check className="h-4 w-4 shrink-0 text-[var(--bookinaja-600)]" /> : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Warna aksen</Label>
          <div className="flex flex-wrap gap-2">
            {PALETTE.map((c) => {
              const on = (draft.accent_color || "").toLowerCase() === c.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDraft({ ...draft, accent_color: c })}
                  className={cn("h-8 w-8 rounded-full ring-2 transition", on ? "ring-[var(--bookinaja-600)]" : "ring-transparent")}
                  style={{ background: c }}
                  aria-label={c}
                />
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <AxisSelect label="Surface" value={draft.surface_style} options={SURFACES} onChange={(v) => setDraft({ ...draft, surface_style: v })} />
          <AxisSelect label="Font" value={draft.font_style} options={FONTS} onChange={(v) => setDraft({ ...draft, font_style: v })} />
          <AxisSelect label="Sudut tampilan" value={draft.radius_style} options={RADII} onChange={(v) => setDraft({ ...draft, radius_style: v })} />
        </div>
      </div>
    </SectionShell>
  );
}

function AxisSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value?: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{label}</Label>
      <select
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[var(--bookinaja-500)] dark:border-white/10 dark:bg-slate-950 dark:text-slate-200"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
