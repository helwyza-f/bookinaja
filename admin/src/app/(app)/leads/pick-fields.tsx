"use client";

import { useState } from "react";
import useSWR from "swr";
import { getLeadTable } from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const EMPTY = "__empty__";
const OTHER = "__other__";

// Pilihan kota, jenis usaha, dan template dari server (satu permintaan bersama).
export function useLeadOptions() {
  return useSWR(["lead-table", "options"], () => getLeadTable({ limit: 1 }));
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  label?: string;
};

export function CityField({ label = "Kota", ...props }: Props) {
  const { data } = useLeadOptions();
  return (
    <PickField
      {...props}
      label={label}
      otherLabel="Kota lain…"
      groups={[{ name: "", types: data?.cities ?? [] }]}
    />
  );
}

export function CategoryField({ label = "Jenis usaha", ...props }: Props) {
  const { data } = useLeadOptions();
  return (
    <PickField
      {...props}
      label={label}
      otherLabel="Jenis lain…"
      groups={data?.groups ?? []}
    />
  );
}

// Pilih dari daftar; mengetik hanya kalau memang belum ada di daftar. Ejaan
// tetap diseragamkan server.
function PickField({
  label,
  value,
  onChange,
  groups,
  otherLabel,
}: Props & {
  groups: { name: string; types: string[] }[];
  otherLabel: string;
}) {
  const [typing, setTyping] = useState(false);
  const known = groups.some((g) => g.types.includes(value));
  return (
    <div className="grid gap-1">
      <Label className="text-xs">{label}</Label>
      {typing ? (
        <div className="flex gap-2">
          <Input
            autoFocus
            value={value}
            aria-label={label}
            onChange={(e) => onChange(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setTyping(false);
              if (!known) onChange("");
            }}
          >
            Daftar
          </Button>
        </div>
      ) : (
        <Select
          value={value || EMPTY}
          onValueChange={(v) => {
            if (v === OTHER) {
              onChange("");
              setTyping(true);
            } else onChange(v === EMPTY ? "" : v);
          }}
        >
          <SelectTrigger className="w-full" aria-label={label}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EMPTY}>Belum diisi</SelectItem>
            {value && !known && <SelectItem value={value}>{value}</SelectItem>}
            {groups.map((g) => (
              <SelectGroup key={g.name || "all"}>
                {/* Kelompok berisi satu jenis tak perlu judul. */}
                {g.name && g.types.length > 1 && (
                  <SelectLabel>{g.name}</SelectLabel>
                )}
                {g.types.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
            <SelectItem value={OTHER}>{otherLabel}</SelectItem>
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
