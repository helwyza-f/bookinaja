"use client";

// Informasi Usaha - mirror business_info_screen mobile: nama pemilik (readonly),
// nama usaha, bidang usaha, umur usaha, wilayah (Provinsi → Kota → Kecamatan,
// dari /data/id_regions.json), alamat, catatan lokasi, dan titik peta.
import { useEffect, useMemo, useState } from "react";
import { Store } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { BUSINESS_CATEGORY_OPTIONS, businessCategoryLabel } from "@/lib/category-taxonomy";
import { SectionShell, ViewGrid, ViewItem } from "./section-shell";
import { LocationMapPicker } from "./location-map-picker";
import type { SectionProps } from "./types";

type RegionData = {
  provinces: { name: string; cities: { name: string; districts: string[] }[] }[];
};

const AGE_OPTIONS = [
  { value: "baru", label: "Baru memulai usaha" },
  { value: "lt1", label: "Kurang dari 1 tahun" },
  { value: "1_3", label: "1–3 tahun" },
  { value: "gt3", label: "Lebih dari 3 tahun" },
];
const ageLabel = (v?: string) => AGE_OPTIONS.find((a) => a.value === v)?.label || "";

export function BusinessInfoSection({ profile, saving, onSave }: SectionProps) {
  const { user } = useAdminSession();
  const ownerName = (user?.name || "").trim();
  const [editing, setEditing] = useState(false);
  const [regions, setRegions] = useState<RegionData | null>(null);

  const makeDraft = () => ({
    name: profile.name || "",
    business_category: profile.business_category || "",
    business_age: profile.business_age || "",
    province: profile.province || "",
    city: profile.city || "",
    district: profile.district || "",
    address: profile.address || "",
    location_note: profile.location_note || "",
    latitude: profile.latitude ?? null,
    longitude: profile.longitude ?? null,
  });
  const [draft, setDraft] = useState(makeDraft);

  // Pin/alamat bisa berubah dari luar (sambung profil Google) → ikutkan ke
  // draft yang sedang diedit supaya Simpan tidak menimpa dengan titik lama.
  const locKey = `${profile.latitude ?? ""},${profile.longitude ?? ""},${profile.address ?? ""}`;
  const [seenLocKey, setSeenLocKey] = useState(locKey);
  if (seenLocKey !== locKey) {
    setSeenLocKey(locKey);
    setDraft((d) => ({
      ...d,
      latitude: profile.latitude ?? null,
      longitude: profile.longitude ?? null,
      address: d.address.trim() ? d.address : profile.address || "",
    }));
  }

  // Muat dataset wilayah sekali saat editor dibuka (best-effort).
  useEffect(() => {
    if (regions || !editing) return;
    let alive = true;
    fetch("/data/id_regions.json")
      .then((r) => r.json())
      .then((d: RegionData) => {
        if (alive) setRegions(d);
      })
      .catch(() => {
        /* gagal → biarkan teks/kosong */
      });
    return () => {
      alive = false;
    };
  }, [editing, regions]);

  const cities = useMemo(
    () => regions?.provinces.find((p) => p.name === draft.province)?.cities || [],
    [regions, draft.province],
  );
  const districts = useMemo(
    () => cities.find((c) => c.name === draft.city)?.districts || [],
    [cities, draft.city],
  );

  const wilayah = [profile.district, profile.city, profile.province].filter(Boolean).join(", ");

  return (
    <SectionShell
      title="Informasi Usaha"
      description="Identitas usaha, wilayah & lokasi yang dipakai di landing dan Jelajah."
      icon={Store}
      saving={saving}
      editing={editing}
      onEdit={() => {
        setDraft(makeDraft());
        setEditing(true);
      }}
      onCancel={() => {
        setDraft(makeDraft());
        setEditing(false);
      }}
      onSave={() => {
        onSave(draft);
        setEditing(false);
      }}
      view={
        <ViewGrid>
          <ViewItem label="Nama pemilik" value={ownerName || "-"} />
          <ViewItem label="Nama usaha" value={profile.name} />
          <ViewItem label="Bidang usaha" value={businessCategoryLabel(profile.business_category)} />
          <ViewItem label="Lama beroperasi" value={ageLabel(profile.business_age)} />
          <ViewItem label="Wilayah" value={wilayah} />
          <ViewItem label="Alamat" value={profile.address} />
        </ViewGrid>
      }
    >
      <div className="space-y-4">
        <Field label="Nama pemilik usaha">
          <Input value={ownerName} disabled readOnly />
          <p className="text-[11px] text-slate-400">Diambil dari akun · ubah di Akun Owner.</p>
        </Field>

        <Field label="Nama usaha">
          <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>

        {/* Bidang usaha = pilihan kanonik (paritas mobile), bukan teks bebas -
            menentukan Jelajah, label menu/produk & self-order. Nilai kustom
            lama tetap tampil sebagai chip terpilih. */}
        <Field label="Bidang usaha">
          <div className="flex flex-wrap gap-2">
            {[
              ...BUSINESS_CATEGORY_OPTIONS,
              ...(draft.business_category &&
              !BUSINESS_CATEGORY_OPTIONS.some((o) => o.value === draft.business_category)
                ? [{ value: draft.business_category, label: draft.business_category }]
                : []),
            ].map((c) => {
              const on = draft.business_category === c.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setDraft({ ...draft, business_category: c.value })}
                  className={
                    "rounded-xl border px-3.5 py-2 text-xs font-semibold transition " +
                    (on
                      ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-[var(--bookinaja-300)] dark:border-white/10 dark:bg-white/5 dark:text-slate-300")
                  }
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Lama beroperasi">
          <p className="-mt-1 text-[11px] text-slate-400">Opsional: bantu kami menyesuaikan bantuan setup.</p>
          <div className="flex flex-wrap gap-2">
            {AGE_OPTIONS.map((a) => {
              const on = draft.business_age === a.value;
              return (
                <button
                  key={a.value}
                  type="button"
                  onClick={() => setDraft({ ...draft, business_age: on ? "" : a.value })}
                  className={
                    "rounded-xl border px-3.5 py-2 text-xs font-semibold transition " +
                    (on
                      ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-[var(--bookinaja-300)] dark:border-white/10 dark:bg-white/5 dark:text-slate-300")
                  }
                >
                  {a.label}
                </button>
              );
            })}
          </div>
        </Field>

        {/* Wilayah - Provinsi → Kota/Kabupaten → Kecamatan (cascading). */}
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Provinsi">
            <RegionSelect
              value={draft.province}
              options={(regions?.provinces || []).map((p) => p.name)}
              placeholder="Pilih provinsi"
              onChange={(v) => setDraft({ ...draft, province: v, city: "", district: "" })}
            />
          </Field>
          <Field label="Kota/Kabupaten">
            <RegionSelect
              value={draft.city}
              options={cities.map((c) => c.name)}
              placeholder={draft.province ? "Pilih kota" : "Pilih provinsi dulu"}
              disabled={!draft.province}
              onChange={(v) => setDraft({ ...draft, city: v, district: "" })}
            />
          </Field>
          <Field label="Kecamatan">
            <RegionSelect
              value={draft.district}
              options={districts}
              placeholder={draft.city ? "Pilih kecamatan" : "Pilih kota dulu"}
              disabled={!draft.city}
              onChange={(v) => setDraft({ ...draft, district: v })}
            />
          </Field>
        </div>

        <Field label="Alamat lengkap">
          <Input value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
        </Field>
        <Field label="Catatan lokasi (opsional)">
          <Input
            value={draft.location_note}
            onChange={(e) => setDraft({ ...draft, location_note: e.target.value })}
            placeholder="mis. Patokan, lantai, pintu masuk"
          />
        </Field>

        <Field label="Titik lokasi di peta">
          <LocationMapPicker
            latitude={draft.latitude}
            longitude={draft.longitude}
            onChange={(lat, lng, address) =>
              setDraft((d) => ({
                ...d,
                latitude: lat,
                longitude: lng,
                address: d.address.trim() ? d.address : address,
              }))
            }
          />
        </Field>
      </div>
    </SectionShell>
  );
}

function RegionSelect({
  value,
  options,
  placeholder,
  disabled,
  onChange,
}: {
  value: string;
  options: string[];
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[var(--bookinaja-500)] disabled:opacity-50 dark:border-white/10 dark:bg-slate-950 dark:text-slate-200"
    >
      <option value="">{placeholder}</option>
      {/* Pertahankan nilai lama walau dataset belum/tidak memuatnya. */}
      {value && !options.includes(value) ? <option value={value}>{value}</option> : null}
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        {label}
      </Label>
      {children}
    </div>
  );
}
