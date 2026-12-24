"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  recordLeadOutreach,
  type Lead,
  type OutreachOutcome,
} from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { outcomesFor, type OutreachChannel } from "./outreach";

// Nilai datetime-local (zona perangkat) untuk N hari lagi jam 10.00.
function inDays(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}

const FOLLOW_UPS = [
  { label: "Besok", days: 1 },
  { label: "3 hari lagi", days: 3 },
  { label: "Minggu depan", days: 7 },
];

const CLOSED: OutreachOutcome[] = ["not_interested", "wrong_number"];

export function OutreachResultDialog({
  target,
  onClose,
  onSaved,
}: {
  target: { lead: Lead; channel: OutreachChannel } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [outcome, setOutcome] = useState<OutreachOutcome>("no_answer");
  const [remark, setRemark] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setOutcome(target.channel === "whatsapp" ? "no_answer" : "connected");
    setRemark("");
    // Pesan pertama yang belum dibalas: ingatkan sekali lagi 3 hari kemudian.
    const first = !target.lead.last_contacted_at;
    setFollowUp(target.channel === "whatsapp" && first ? inDays(3) : "");
  }, [target]);

  const closed = CLOSED.includes(outcome);

  async function save() {
    if (!target) return;
    setSaving(true);
    try {
      await recordLeadOutreach(target.lead.id, {
        channel: target.channel,
        outcome,
        remark: remark.trim(),
        next_follow_up_at:
          followUp && !closed ? new Date(followUp).toISOString() : undefined,
      });
      toast.success("Hasil kontak tersimpan");
      onSaved();
    } catch {
      toast.error("Gagal menyimpan hasil kontak");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Catat hasil {target?.channel === "call" ? "telepon" : "WhatsApp"}
          </DialogTitle>
          <DialogDescription>
            {target?.lead.name || target?.lead.phone}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
            {outcomesFor(target?.channel ?? "whatsapp").map((item) => (
              <button
                key={item.key}
                type="button"
                role="radio"
                aria-checked={outcome === item.key}
                onClick={() => setOutcome(item.key)}
                className={`min-h-10 rounded-lg border px-3 py-2 text-left text-sm ${
                  outcome === item.key
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "hover:bg-muted"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="outreach-remark">Catatan (opsional)</Label>
            <textarea
              id="outreach-remark"
              value={remark}
              onChange={(event) =>
                setRemark(event.target.value.replaceAll("|", "/"))
              }
              rows={2}
              placeholder="Contoh: owner minta dihubungi setelah jam 7 malam"
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          {closed ? (
            <p className="text-sm text-muted-foreground">
              {outcome === "wrong_number"
                ? "Statusnya jadi Belum ada nomor, sampai nomor yang benar diisi."
                : "Statusnya jadi Tidak tertarik dan tidak perlu dihubungi lagi."}
            </p>
          ) : (
            <div className="grid gap-1.5">
              <Label htmlFor="outreach-follow-up">Ingatkan follow-up</Label>
              <div className="flex flex-wrap gap-2">
                {FOLLOW_UPS.map((item) => (
                  <Button
                    key={item.days}
                    type="button"
                    size="sm"
                    variant={followUp === inDays(item.days) ? "default" : "outline"}
                    onClick={() => setFollowUp(inDays(item.days))}
                  >
                    {item.label}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant={followUp ? "outline" : "default"}
                  onClick={() => setFollowUp("")}
                >
                  Tidak perlu
                </Button>
              </div>
              {followUp && (
                <Input
                  id="outreach-follow-up"
                  type="datetime-local"
                  value={followUp}
                  onChange={(event) => setFollowUp(event.target.value)}
                />
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Tidak jadi menghubungi
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
