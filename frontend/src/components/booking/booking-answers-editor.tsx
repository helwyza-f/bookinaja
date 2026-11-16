"use client";

// Kartu jawaban pertanyaan booking di detail booking admin + tombol "Ubah".
// Wajib tak ditegakkan (admin boleh melengkapi belakangan).

import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  BookingAnswersList,
  BookingQuestionsFields,
  answersPayload,
  answersToState,
  questionsForResource,
  useBookingQuestions,
  type BookingAnswerState,
  type BookingFormAnswer,
} from "@/components/booking/booking-questions";

export function BookingAnswersCard({
  bookingId,
  resourceId,
  answers,
  canEdit,
  onChanged,
}: {
  bookingId: string;
  resourceId?: string;
  answers?: BookingFormAnswer[] | null;
  canEdit: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const { questions: all } = useBookingQuestions(canEdit ? "/admin/booking-questions" : null);
  const questions = questionsForResource(all, resourceId);
  const hasAnswers = Array.isArray(answers) && answers.some((a) => a?.answer);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<BookingAnswerState>({});
  const [saving, setSaving] = useState(false);

  // Tampil bila ada jawaban, atau tenant punya pertanyaan utk resource ini (admin bisa mengisi).
  if (!hasAnswers && !(canEdit && questions.length > 0)) return null;

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/bookings/${bookingId}/form-answers`, { form_answers: answersPayload(questions, state) });
      toast.success("Jawaban disimpan");
      setOpen(false);
      await onChanged();
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menyimpan jawaban");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="rounded-2xl border-slate-200 p-4 shadow-sm dark:border-white/10">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-900 dark:text-white">Detail dari customer</div>
        {canEdit && questions.length > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 text-[var(--bookinaja-600)]"
            onClick={() => {
              setState(answersToState(questions, answers));
              setOpen(true);
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
            {hasAnswers ? "Ubah" : "Isi jawaban"}
          </Button>
        ) : null}
      </div>
      {hasAnswers ? (
        <BookingAnswersList answers={answers} />
      ) : (
        <p className="text-sm text-slate-500">Belum diisi. Lengkapi jawaban dari customer di sini.</p>
      )}

      <Dialog open={open} onOpenChange={(v) => !saving && setOpen(v)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Jawaban pertanyaan booking</DialogTitle>
            <DialogDescription>Perubahan tercatat di timeline.</DialogDescription>
          </DialogHeader>
          <BookingQuestionsFields questions={questions} value={state} onChange={setState} relaxRequired />
          <Button className="w-full" disabled={saving} onClick={save}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Simpan jawaban
          </Button>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
