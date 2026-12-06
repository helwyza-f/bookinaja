"use client";

// Pertanyaan booking - owner menyusun pertanyaan yang dijawab customer sebelum
// booking (mis. "Jenis Pemotretan"). Generik utk semua jenis bisnis.

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ListChecks, Plus, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { questionPlaceholderFor, questionTemplatesFor } from "@/lib/booking-question-templates";
import {
  BookingQuestionsFields,
  type BookingAnswerState,
  type BookingQuestion,
} from "@/components/booking/booking-questions";

const MAX = 5;
const TYPES: { value: BookingQuestion["type"]; label: string }[] = [
  { value: "single", label: "Pilih satu" },
  { value: "multi", label: "Pilih beberapa" },
  { value: "text", label: "Isian singkat" },
];


const newId = () => Math.random().toString(36).slice(2, 10);

export default function BookingQuestionsPage() {
  const { tenantCategory } = useAdminSession();
  const templates = questionTemplatesFor(tenantCategory || "");
  const placeholder = questionPlaceholderFor(tenantCategory || "");
  const [items, setItems] = useState<BookingQuestion[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<BookingAnswerState>({});
  const [resources, setResources] = useState<{ id: string; name: string; category?: string }[]>([]);

  // Gagal muat ≠ kosong: jangan tampilkan editor kosong (menyimpan akan
  // menimpa pertanyaan tersimpan). Tampilkan coba lagi.
  const [loadFailed, setLoadFailed] = useState(false);
  const loadQuestions = () => {
    setLoadFailed(false);
    api
      .get("/admin/booking-questions")
      .then((res) => setItems(Array.isArray(res.data?.questions) ? res.data.questions : []))
      .catch(() => setLoadFailed(true));
  };
  useEffect(() => {
    loadQuestions();
    api
      .get("/admin/resources/list")
      .then((res) => setResources(Array.isArray(res.data?.items) ? res.data.items : []))
      .catch(() => setResources([]));
  }, []);

  const update = (next: BookingQuestion[]) => {
    setItems(next);
    setDirty(true);
  };
  const patch = (i: number, p: Partial<BookingQuestion>) => update((items ?? []).map((q, idx) => (idx === i ? { ...q, ...p } : q)));
  const move = (i: number, d: -1 | 1) => {
    const list = [...(items ?? [])];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update(list);
  };
  const add = (q?: Omit<BookingQuestion, "id">) =>
    update([
      ...(items ?? []),
      { id: newId(), label: "", type: "single", options: [], allow_other: false, required: false, ...(q ?? {}) },
    ]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put("/admin/booking-questions", { questions: items ?? [] });
      setItems(res.data?.questions ?? []);
      setDirty(false);
      toast.success("Pertanyaan booking disimpan");
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  if (items === null && loadFailed) {
    return (
      <Card className="mx-auto max-w-3xl p-8 text-center">
        <p className="font-semibold">Gagal memuat pertanyaan booking</p>
        <Button className="mt-4" variant="outline" onClick={loadQuestions}>
          Coba lagi
        </Button>
      </Card>
    );
  }

  if (items === null) {
    // Skeleton menyerupai layout (judul + kartu pertanyaan + tombol tambah).
    return (
      <div className="mx-auto max-w-3xl space-y-4 pb-24" aria-busy="true">
        <div className="space-y-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        {[0, 1].map((k) => (
          <Card key={k} className="space-y-4 p-5">
            <div className="flex items-center gap-3">
              <Skeleton className="h-6 w-6 rounded-full" />
              <Skeleton className="h-10 flex-1 rounded-xl" />
              <Skeleton className="h-8 w-20" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-8 w-20 rounded-full" />
              <Skeleton className="h-8 w-28 rounded-full" />
              <Skeleton className="h-8 w-24 rounded-full" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-8 w-24 rounded-full" />
              <Skeleton className="h-8 w-20 rounded-full" />
            </div>
            <Skeleton className="h-10 w-full rounded-xl" />
          </Card>
        ))}
        <Skeleton className="h-11 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-24">
      <div>
        <h1 className="text-xl font-bold text-slate-950 dark:text-white">Pertanyaan booking</h1>
        {items.length > 0 && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Tanyakan hal penting ke customer sebelum booking - mis. jenis acara atau jumlah orang. Jawaban muncul di
          detail booking.
        </p>}
      </div>

      {items.length === 0 ? (
        <>
          {/* Hero: apa ini + tegas opsional. */}
          <Card className="p-5 md:p-6">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/10">
                <ListChecks className="h-5 w-5" />
              </div>
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-extrabold tracking-wider text-slate-500 dark:bg-white/5 dark:text-slate-400">
                OPSIONAL
              </span>
            </div>
            <h2 className="mt-3 text-lg font-bold text-slate-950 dark:text-white">Tanya customer sebelum booking</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Kumpulkan info penting sejak awal - mis. jenis acara atau jumlah orang. Selama belum diisi, form booking
              tetap seperti biasa.
            </p>
            <ol className="mt-4 grid gap-2.5 sm:grid-cols-3">
              {[
                ["Buat pertanyaan", "Pilih satu, beberapa, atau isian"],
                ["Customer menjawab", "Saat mengisi form booking"],
                ["Jawaban tersimpan", "Tampil di detail booking"],
              ].map(([t, d], i) => (
                <li key={t} className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 dark:bg-white/5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-extrabold text-white">
                    {i + 1}
                  </span>
                  <span className="text-xs leading-snug">
                    <span className="block font-semibold text-slate-900 dark:text-white">{t}</span>
                    <span className="text-slate-500 dark:text-slate-400">{d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Card>

          {templates[0] ? (
            <div className="space-y-2">
              <div className="px-1 text-[11px] font-extrabold tracking-wider text-slate-400">CONTOH DI FORM CUSTOMER</div>
              <Card className="pointer-events-none p-4 md:p-5">
                <BookingQuestionsFields
                  questions={[{ id: "_sample", ...templates[0].q }]}
                  value={{}}
                  onChange={() => {}}
                />
              </Card>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="px-1 text-[11px] font-extrabold tracking-wider text-slate-400">MULAI DARI CONTOH</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {templates.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => add(t.q)}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-blue-300 hover:bg-blue-50/40 dark:border-white/10 dark:bg-white/5"
                >
                  <Sparkles className="h-4 w-4 shrink-0 text-blue-600" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900 dark:text-white">{t.name}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {t.q.type === "text"
                        ? "Isian singkat"
                        : `${t.q.options.slice(0, 3).join(", ")}${t.q.options.length > 3 ? ", …" : ""}`}
                    </span>
                  </span>
                  <Plus className="h-4 w-4 shrink-0 text-blue-600" />
                </button>
              ))}
            </div>
            <Button variant="outline" className="w-full border-dashed" onClick={() => add()}>
              <Plus className="h-4 w-4" /> Buat dari kosong
            </Button>
            <p className="pt-1 text-center text-xs text-slate-400">Bisa diubah atau dihapus kapan saja.</p>
          </div>
        </>
      ) : null}

      {items.map((q, i) => (
        <QuestionEditor
          key={q.id}
          q={q}
          index={i}
          count={items.length}
          onChange={(p) => patch(i, p)}
          onMove={(d) => move(i, d)}
          onRemove={() => update(items.filter((_, idx) => idx !== i))}
          placeholder={placeholder}
          resources={resources}
        />
      ))}

      {items.length > 0 && items.length < MAX ? (
        <Button variant="outline" className="w-full border-dashed" onClick={() => add()}>
          <Plus className="h-4 w-4" /> Tambah pertanyaan ({items.length}/{MAX})
        </Button>
      ) : null}

      {items.some((q) => q.label.trim()) ? (
        <Card className="p-5">
          <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Pratinjau di form booking</div>
          <BookingQuestionsFields
            questions={items.filter((q) => q.label.trim())}
            value={preview}
            onChange={setPreview}
          />
        </Card>
      ) : null}

      <div className="sticky bottom-4 z-10 flex justify-end">
        <Button size="lg" className="rounded-2xl shadow-lg" disabled={!dirty || saving} onClick={save}>
          {saving ? "Menyimpan…" : dirty ? "Simpan perubahan" : "Tersimpan"}
        </Button>
      </div>
    </div>
  );
}

function QuestionEditor({
  q,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  placeholder,
  resources,
}: {
  placeholder: string;
  resources: { id: string; name: string; category?: string }[];
  q: BookingQuestion;
  index: number;
  count: number;
  onChange: (p: Partial<BookingQuestion>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState("");
  const addOption = () => {
    const parts = draft
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((s) => !q.options.some((o) => o.toLowerCase() === s.toLowerCase()));
    if (parts.length) onChange({ options: [...q.options, ...parts] });
    setDraft("");
  };

  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-start gap-2">
        <span className="mt-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white dark:bg-white dark:text-slate-900">
          {index + 1}
        </span>
        <Input
          value={q.label}
          onChange={(e) => onChange({ label: e.target.value })}
          placeholder={placeholder}
          maxLength={80}
          className="h-10 font-semibold"
        />
        <Button variant="ghost" size="icon" disabled={index === 0} onClick={() => onMove(-1)} title="Naik">
          <ArrowUp className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" disabled={index === count - 1} onClick={() => onMove(1)} title="Turun">
          <ArrowDown className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" className="text-rose-600" onClick={onRemove} title="Hapus">
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => onChange({ type: t.value })}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-semibold",
              q.type === t.value
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {q.type !== "text" ? (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-500">Pilihan jawaban</div>
          <div className="flex flex-wrap gap-2">
            {q.options.map((o) => (
              <span
                key={o}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1.5 text-sm dark:bg-white/10"
              >
                {o}
                <button
                  type="button"
                  className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-white/10"
                  onClick={() => onChange({ options: q.options.filter((x) => x !== o) })}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addOption();
                }
              }}
              placeholder="Tambah pilihan (pisahkan dengan koma)"
            />
            <Button variant="outline" onClick={addOption} disabled={!draft.trim()}>
              Tambah
            </Button>
          </div>
        </div>
      ) : null}

      <ResourceScope
        value={q.resource_ids ?? []}
        resources={resources}
        onChange={(ids) => onChange({ resource_ids: ids })}
      />

      <div className="flex flex-wrap gap-x-6 gap-y-3 border-t pt-4 text-sm dark:border-white/10">
        {q.type !== "text" ? (
          <label className="flex items-center gap-2">
            <Switch checked={q.allow_other} onCheckedChange={(v) => onChange({ allow_other: v })} />
            Ada opsi &quot;Lain-lain&quot; (isi sendiri)
          </label>
        ) : null}
        <label className="flex items-center gap-2">
          <Switch checked={q.required} onCheckedChange={(v) => onChange({ required: v })} />
          Wajib diisi
        </label>
      </div>
    </Card>
  );
}

// "Berlaku untuk": semua resource (default) atau pilih beberapa.
function ResourceScope({
  value,
  resources,
  onChange,
}: {
  value: string[];
  resources: { id: string; name: string; category?: string }[];
  onChange: (ids: string[]) => void;
}) {
  const [picking, setPicking] = useState(value.length > 0);
  // Kelompok per kategori milik tenant; satu kategori saja → daftar polos.
  const grouped = new Map<string, typeof resources>();
  for (const r of resources) {
    const k = (r.category || "").trim();
    grouped.set(k, [...(grouped.get(k) ?? []), r]);
  }
  const groups: [string, typeof resources][] = grouped.size <= 1 ? [["", resources]] : Array.from(grouped.entries());
  const some = picking || value.length > 0;
  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-slate-500">Berlaku untuk</div>
      <div className="flex flex-wrap gap-2">
        {[
          { key: false, label: "Semua resource" },
          { key: true, label: "Pilih resource" },
        ].map((o) => (
          <button
            key={String(o.key)}
            type="button"
            onClick={() => {
              setPicking(o.key);
              if (!o.key) onChange([]);
            }}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-semibold",
              some === o.key
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      {some ? (
        resources.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada resource.</p>
        ) : (
          <div className="space-y-3">
            {groups.map(([cat, list]) => {
              const ids = list.map((r) => r.id);
              const all = ids.every((id) => value.includes(id));
              return (
                <div key={cat || "_"} className="space-y-1.5">
                  {cat ? (
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        {cat} · {list.length}
                      </span>
                      <button
                        type="button"
                        className="text-xs font-semibold text-blue-600 hover:underline"
                        onClick={() =>
                          onChange(all ? value.filter((x) => !ids.includes(x)) : Array.from(new Set([...value, ...ids])))
                        }
                      >
                        {all ? "Hapus semua" : "Pilih semua"}
                      </button>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {list.map((r) => {
                      const on = value.includes(r.id);
                                            return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onChange(on ? value.filter((x) => x !== r.id) : [...value, r.id])}
                          className={cn(
                            "rounded-full border px-3 py-1.5 text-xs font-medium",
                            on
                              ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200"
                              : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                          )}
                        >
                          {on ? "✓ " : ""}
                          {r.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : null}
      {some && value.length === 0 && resources.length > 0 ? (
        <p className="text-xs text-amber-600">Belum ada resource dipilih - pertanyaan berlaku untuk semua.</p>
      ) : null}
    </div>
  );
}
