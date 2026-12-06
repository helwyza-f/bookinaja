"use client";

// Pertanyaan booking kustom tenant (mis. "Jenis Pemotretan") - dipakai form
// booking publik & booking manual admin. Generik: pilih satu / beberapa /
// isian singkat, opsional "Lain-lain (isi sendiri)".

import { useEffect, useState } from "react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

export type BookingQuestion = {
  id: string;
  label: string;
  type: "single" | "multi" | "text";
  options: string[];
  allow_other: boolean;
  required: boolean;
  // Kosong = semua resource; terisi = hanya resource ini.
  resource_ids?: string[];
};

/** Pertanyaan yang berlaku utk resource tertentu. */
export function questionsForResource(qs: BookingQuestion[], resourceId?: string | null) {
  return qs.filter((q) => !q.resource_ids?.length || (!!resourceId && q.resource_ids.includes(resourceId)));
}

export type BookingAnswerState = Record<string, { values: string[]; other: string; otherOn: boolean }>;

export type BookingFormAnswer = {
  question_id: string;
  label: string;
  values?: string[];
  other?: string;
  answer: string;
};

/** `loaded` false = belum/gagal dimuat → jangan kirim form_answers (server tak
 *  menegakkan wajib), supaya customer tak terjebak "MOHON ISI" utk field yang
 *  tak tampil. */
export function useBookingQuestions(url: string | null) {
  const [state, setState] = useState<{ questions: BookingQuestion[]; loaded: boolean }>({ questions: [], loaded: false });
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    api
      .get(url)
      .then(
        (res) =>
          !cancelled &&
          setState({ questions: Array.isArray(res.data?.questions) ? res.data.questions : [], loaded: true }),
      )
      .catch(() => !cancelled && setState({ questions: [], loaded: false }));
    return () => {
      cancelled = true;
    };
  }, [url]);
  return state;
}

function filled(q: BookingQuestion, a?: BookingAnswerState[string]) {
  if (!a) return false;
  if (q.type === "text") return a.other.trim() !== "";
  return a.values.length > 0 || (a.otherOn && a.other.trim() !== "");
}

/** Label pertanyaan wajib pertama yang belum diisi, atau null. */
export function missingRequired(questions: BookingQuestion[], state: BookingAnswerState) {
  const q = questions.find((x) => x.required && !filled(x, state[x.id]));
  return q ? q.label : null;
}

/** Payload `form_answers` utk POST booking. Selalu dikirim (array) agar wajib ditegakkan server. */
export function answersPayload(questions: BookingQuestion[], state: BookingAnswerState) {
  return questions
    .map((q) => {
      const a = state[q.id];
      if (!a) return null;
      return {
        question_id: q.id,
        values: q.type === "text" ? [] : a.values,
        other: q.type === "text" || a.otherOn ? a.other.trim() : "",
      };
    })
    .filter(Boolean);
}

export function BookingQuestionsFields({
  questions,
  value,
  onChange,
  showErrors,
  className,
  relaxRequired = false,
}: {
  questions: BookingQuestion[];
  value: BookingAnswerState;
  onChange: (next: BookingAnswerState) => void;
  showErrors?: boolean;
  className?: string;
  /** Admin: pertanyaan wajib-customer tak memblokir (boleh dilengkapi nanti). */
  relaxRequired?: boolean;
}) {
  if (questions.length === 0) return null;
  const get = (id: string) => value[id] ?? { values: [], other: "", otherOn: false };
  const set = (id: string, patch: Partial<BookingAnswerState[string]>) =>
    onChange({ ...value, [id]: { ...get(id), ...patch } });

  return (
    <div className={cn("space-y-4", className)}>
      {questions.map((q) => {
        const a = get(q.id);
        const err = !relaxRequired && showErrors && q.required && !filled(q, a);
        return (
          <div key={q.id} className="space-y-2">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              {q.label}
              {q.required && !relaxRequired ? <span className="ml-0.5 text-rose-500">*</span> : (
                <span className="ml-1 text-xs font-normal text-slate-400">
                  {q.required ? "(boleh diisi nanti)" : "(opsional)"}
                </span>
              )}
            </div>
            {q.type === "text" ? (
              <Input
                value={a.other}
                onChange={(e) => set(q.id, { other: e.target.value })}
                placeholder="Tulis jawaban…"
                maxLength={200}
                className={cn(err && "border-rose-400")}
              />
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {q.options.map((opt) => {
                    const on = a.values.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          if (q.type === "single") set(q.id, { values: on ? [] : [opt], otherOn: false });
                          else set(q.id, { values: on ? a.values.filter((v) => v !== opt) : [...a.values, opt] });
                        }}
                        className={cn(
                          "rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
                          on
                            ? "border-[var(--bookinaja-600,#2563eb)] bg-[var(--bookinaja-600,#2563eb)] text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200",
                          err && !on && "border-rose-300",
                        )}
                      >
                        {opt}
                      </button>
                    );
                  })}
                  {q.allow_other ? (
                    <button
                      type="button"
                      onClick={() =>
                        set(q.id, q.type === "single" ? { otherOn: !a.otherOn, values: [] } : { otherOn: !a.otherOn })
                      }
                      className={cn(
                        "rounded-full border border-dashed px-3.5 py-1.5 text-sm font-medium transition",
                        a.otherOn
                          ? "border-[var(--bookinaja-600,#2563eb)] bg-blue-50 text-[var(--bookinaja-600,#2563eb)] dark:bg-blue-500/10"
                          : "border-slate-300 text-slate-600 dark:border-white/20 dark:text-slate-300",
                      )}
                    >
                      Lain-lain
                    </button>
                  ) : null}
                </div>
                {q.allow_other && a.otherOn ? (
                  <Input
                    autoFocus
                    value={a.other}
                    onChange={(e) => set(q.id, { other: e.target.value })}
                    placeholder="Sebutkan…"
                    maxLength={200}
                  />
                ) : null}
              </>
            )}
            {err ? <p className="text-xs font-medium text-rose-600">Wajib diisi</p> : null}
          </div>
        );
      })}
    </div>
  );
}

/** Tampilan jawaban di detail booking. */
export function BookingAnswersList({ answers, className }: { answers?: BookingFormAnswer[] | null; className?: string }) {
  const list = Array.isArray(answers) ? answers.filter((a) => a?.answer) : [];
  if (list.length === 0) return null;
  return (
    <dl className={cn("grid gap-2 sm:grid-cols-2", className)}>
      {list.map((a) => (
        <div key={a.question_id} className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/[0.04]">
          <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{a.label}</dt>
          <dd className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">{a.answer}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Isi ulang state form dari jawaban tersimpan (utk "Ubah jawaban"). */
export function answersToState(questions: BookingQuestion[], answers?: BookingFormAnswer[] | null): BookingAnswerState {
  const out: BookingAnswerState = {};
  for (const a of Array.isArray(answers) ? answers : []) {
    const q = questions.find((x) => x.id === a.question_id);
    if (!q) continue;
    if (q.type === "text") {
      out[q.id] = { values: [], other: a.other || a.answer || "", otherOn: false };
    } else {
      const values = (a.values || []).filter((v) => q.options.includes(v));
      const other = a.other || "";
      out[q.id] = { values, other, otherOn: other !== "" };
    }
  }
  return out;
}
