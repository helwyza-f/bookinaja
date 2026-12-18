"use client";

import { useRef, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { Upload, Loader2, FileUp, CheckCircle2 } from "lucide-react";
import {
  importLeads,
  type LeadImportRow,
  type LeadImportResult,
} from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Field tujuan + kata kunci header untuk auto-map.
const TARGETS: { key: keyof LeadImportRow; label: string; hints: string[] }[] =
  [
    // Hint mencakup header ekspor Google Maps / Apify (title, categoryName,
    // state, totalScore, reviewsCount, url, website).
    {
      key: "name",
      label: "Nama bisnis",
      hints: ["business", "nama", "name", "usaha", "title"],
    },
    {
      key: "phone",
      label: "Nomor telepon",
      hints: ["contact", "phone", "telepon", "nomor", "hp", "wa"],
    },
    {
      key: "business_category",
      label: "Kategori",
      hints: ["categoryname", "category", "kategori"],
    },
    {
      key: "province",
      label: "Provinsi",
      hints: ["province", "provinsi", "state"],
    },
    {
      key: "rating",
      label: "Rating",
      hints: ["totalscore", "rating", "bintang"],
    },
    {
      key: "review_count",
      label: "Jumlah ulasan",
      hints: ["reviewscount", "reviews", "ulasan", "review"],
    },
    {
      key: "maps_url",
      label: "Link Google Maps",
      hints: ["maps", "google", "url"],
    },
    { key: "website", label: "Website", hints: ["website", "web"] },
    { key: "app_mode", label: "Mode", hints: ["mode"] },
    { key: "area", label: "Area", hints: ["area", "wilayah", "kecamatan"] },
    { key: "city", label: "Kota (kolom)", hints: ["city", "kota"] },
    { key: "fit", label: "Fit", hints: ["fit", "cocok"] },
    {
      key: "priority",
      label: "Prioritas / Lead Status",
      hints: ["status", "priority", "prioritas"],
    },
    {
      key: "use_case",
      label: "Use case",
      hints: ["use case", "usecase", "kebutuhan"],
    },
    {
      key: "source_url",
      label: "Source URL",
      hints: ["url", "source", "link"],
    },
  ];

const NONE = "__none__";

type Parsed = { headers: string[]; rows: Record<string, string>[] };

function autoMap(headers: string[]): Record<string, string> {
  // Header yang sudah dipakai tak dipetakan dua kali; kecocokan persis
  // (setelah buang spasi/_) diutamakan sebelum kecocokan sebagian.
  const map: Record<string, string> = {};
  const used = new Set<string>();
  const norm = (h: string) => h.toLowerCase().replace(/[\s_-]/g, "");
  for (const exact of [true, false]) {
    for (const t of TARGETS) {
      if (map[t.key]) continue;
      const found = headers.find((h) => {
        if (used.has(h)) return false;
        const low = norm(h);
        return t.hints.some((hint) =>
          exact ? low === norm(hint) : low.includes(norm(hint)),
        );
      });
      if (found) {
        map[t.key] = found;
        used.add(found);
      }
    }
  }
  return map;
}

export function ImportLeadsDialog({
  onDone,
  defaultCities,
}: {
  onDone: () => void;
  defaultCities: string[];
}) {
  const [open, setOpen] = useState(false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [defaultCity, setDefaultCity] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LeadImportResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function reset() {
    setParsed(null);
    setMapping({});
    setResult(null);
    setDefaultCity("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function onFile(file: File) {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, string>>(ws, {
        defval: "",
        raw: false,
      });
      if (!rows.length) {
        toast.error("Sheet pertama kosong");
        return;
      }
      const headers = Object.keys(rows[0]);
      setParsed({ headers, rows });
      setMapping(autoMap(headers));
      setResult(null);
      // Tebak kota dari nama file (mis. Bookinaja_Batam_Leads.xlsx).
      const guess = defaultCities.find((c) =>
        file.name.toLowerCase().includes(c.toLowerCase()),
      );
      if (guess) setDefaultCity(guess);
    } catch {
      toast.error("Gagal membaca file. Pastikan .xlsx atau .csv valid.");
    }
  }

  function buildRows(): LeadImportRow[] {
    if (!parsed) return [];
    const get = (row: Record<string, string>, key: keyof LeadImportRow) => {
      const col = mapping[key];
      return col ? String(row[col] ?? "").trim() : "";
    };
    return parsed.rows.map((row) => ({
      name: get(row, "name"),
      phone: get(row, "phone"),
      business_category: get(row, "business_category"),
      app_mode: get(row, "app_mode"),
      area: get(row, "area"),
      city: get(row, "city") || defaultCity.trim(),
      fit: get(row, "fit"),
      priority: get(row, "priority"),
      use_case: get(row, "use_case"),
      source_url: get(row, "source_url"),
      province: get(row, "province"),
      rating: get(row, "rating"),
      review_count: get(row, "review_count"),
      maps_url: get(row, "maps_url"),
      website: get(row, "website"),
    }));
  }

  const preview = parsed ? buildRows().slice(0, 5) : [];
  const mappedCount = parsed
    ? buildRows().filter((r) => r.name || r.phone).length
    : 0;

  async function commit() {
    const rows = buildRows().filter((r) => r.name || r.phone);
    if (!rows.length) {
      toast.error("Tidak ada baris valid. Petakan minimal kolom Nama/Nomor.");
      return;
    }
    setBusy(true);
    try {
      // File besar dikirim bertahap 2.000 baris (satu batch yang sama).
      const CHUNK = 2000;
      let res: LeadImportResult | null = null;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const part = await importLeads(rows.slice(i, i + CHUNK), res?.batch_id);
        res = res
          ? {
              ...part,
              total: res.total + part.total,
              created: res.created + part.created,
              updated: res.updated + part.updated,
              skipped: res.skipped + part.skipped,
              messages: [...(res.messages ?? []), ...(part.messages ?? [])],
            }
          : part;
        if (rows.length > CHUNK)
          toast.message(
            `Impor ${Math.min(i + CHUNK, rows.length)} / ${rows.length} baris…`,
          );
      }
      if (!res) return;
      setResult(res);
      toast.success(
        `Impor selesai: ${res.created} baru, ${res.updated} diperbarui, ${res.skipped} dilewati`,
      );
      onDone();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal impor");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="mr-2 h-4 w-4" />
          Impor
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Impor leads dari file</DialogTitle>
          <DialogDescription>
            Unggah .xlsx / .csv daftar riset atau hasil scraping Google Maps (mis. ekspor Apify: kolom title, phone, categoryName, city, state, totalScore, reviewsCount, url dikenali otomatis). Suhu dihitung otomatis bila file tak punya kolom fit. File besar dikirim bertahap. Baris di-dedup per nomor; nomor
            yang sudah ada hanya diperbarui field kosongnya (progres sales tak
            tertimpa).
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-600">
              <CheckCircle2 className="h-5 w-5" /> Impor selesai
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <ResultTile label="Total" value={result.total} />
              <ResultTile label="Baru" value={result.created} />
              <ResultTile label="Diperbarui" value={result.updated} />
              <ResultTile label="Dilewati" value={result.skipped} />
            </div>
            {!!result.messages?.length && (
              <div className="max-h-32 overflow-auto rounded border bg-muted/40 p-2 text-xs text-muted-foreground">
                {result.messages.map((m, i) => (
                  <div key={i}>{m}</div>
                ))}
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={reset}>
                Impor file lain
              </Button>
              <Button onClick={() => setOpen(false)}>Selesai</Button>
            </DialogFooter>
          </div>
        ) : !parsed ? (
          <div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-sm text-muted-foreground hover:border-primary/50"
            >
              <FileUp className="h-8 w-8" />
              Klik untuk pilih file (.xlsx / .csv)
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
              }}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border bg-muted/40 p-2.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                Cocokkan kolom file kamu.
              </span>{" "}
              Kiri = field lead di sistem, kanan = nama kolom di file-mu (sudah
              ditebak otomatis). Ubah kalau salah, atau pilih &quot;tidak
              dipetakan&quot; untuk melewati.
            </div>
            <div className="grid grid-cols-2 gap-3">
              {TARGETS.map((t) => (
                <div key={t.key} className="grid gap-1">
                  <Label className="text-xs">{t.label}</Label>
                  <Select
                    value={mapping[t.key] || NONE}
                    onValueChange={(v) =>
                      setMapping((m) => ({
                        ...m,
                        [t.key]: v === NONE ? "" : v,
                      }))
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="- kolom -" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>- tidak dipetakan -</SelectItem>
                      {parsed.headers.map((h) => (
                        <SelectItem key={h} value={h}>
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            <div className="grid gap-1">
              <Label className="text-xs">
                Kota default (dipakai bila kolom Kota kosong)
              </Label>
              <Input
                value={defaultCity}
                onChange={(e) => setDefaultCity(e.target.value)}
                placeholder="mis. Batam"
                className="h-8"
              />
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-muted-foreground">
                Pratinjau ({mappedCount} baris valid dari {parsed.rows.length})
              </div>
              <div className="max-h-40 overflow-auto rounded border text-xs">
                <table className="w-full">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="p-1.5 text-left">Nama</th>
                      <th className="p-1.5 text-left">Nomor</th>
                      <th className="p-1.5 text-left">Kategori</th>
                      <th className="p-1.5 text-left">Kota</th>
                      <th className="p-1.5 text-left">Fit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((r, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-1.5">{r.name || "-"}</td>
                        <td className="p-1.5">{r.phone || "-"}</td>
                        <td className="p-1.5">{r.business_category || "-"}</td>
                        <td className="p-1.5">{r.city || "-"}</td>
                        <td className="p-1.5">{r.fit || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={reset}>
                Ganti file
              </Button>
              <Button onClick={commit} disabled={busy || mappedCount === 0}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Impor {mappedCount} baris
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ResultTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border p-2">
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}
