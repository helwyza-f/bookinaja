"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// Form ulasan customer (paritas showReviewSheet mobile): rating bintang + komentar.
export function ReviewDialog({
  open,
  onOpenChange,
  bookingId,
  initialRating = 0,
  initialComment = "",
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  initialRating?: number;
  initialComment?: string;
  onDone?: () => void;
}) {
  const [rating, setRating] = useState(initialRating);
  const [comment, setComment] = useState(initialComment);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (rating < 1) {
      setError("Pilih rating bintang dulu.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/user/me/reviews", {
        booking_id: bookingId,
        rating,
        comment: comment.trim(),
      });
      toast.success("Terima kasih atas ulasannya");
      onOpenChange(false);
      onDone?.();
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal menyimpan ulasan";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !submitting && onOpenChange(o)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{initialRating > 0 ? "Ubah ulasan" : "Beri ulasan"}</DialogTitle>
          <DialogDescription>
            Bantu tenant &amp; customer lain dengan pengalamanmu.
          </DialogDescription>
        </DialogHeader>

        <div className="flex justify-center gap-1.5 py-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => {
                setRating(n);
                setError(null);
              }}
              className="p-1"
              aria-label={`Rating ${n}`}
            >
              <Star
                className={cn(
                  "h-8 w-8 transition-colors",
                  n <= rating
                    ? "fill-amber-400 text-amber-400"
                    : "text-slate-300 dark:text-white/20",
                )}
              />
            </button>
          ))}
        </div>
        {error ? (
          <p className="text-center text-[13px] text-rose-600 dark:text-rose-400">{error}</p>
        ) : null}

        <Textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Ceritakan pengalamanmu (opsional)"
          rows={3}
          className="rounded-2xl"
        />

        <DialogFooter className="mt-1 gap-2 border-0 bg-transparent p-0 sm:gap-2 sm:px-0">
          <Button
            variant="outline"
            className="h-11 rounded-xl"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Batal
          </Button>
          <Button
            className="h-11 rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-500)]"
            onClick={submit}
            disabled={submitting}
          >
            {submitting ? "Menyimpan..." : "Kirim ulasan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
