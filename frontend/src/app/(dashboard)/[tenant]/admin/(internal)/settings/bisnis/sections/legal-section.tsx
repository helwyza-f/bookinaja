"use client";

// Syarat & Privasi — mirror legal_settings_screen mobile. Simpan lewat endpoint
// khusus PUT /admin/legal (bukan /admin/profile). Kosong = ikut kebijakan
// Bookinaja default. Nilai awal dibaca dari profil (terms_content/privacy_content).
import { useState } from "react";
import { Loader2, Save, Scale } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SectionProps } from "./types";

export function LegalSection({ profile }: SectionProps) {
  const [terms, setTerms] = useState(profile.terms_content || "");
  const [privacy, setPrivacy] = useState(profile.privacy_content || "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api.put("/admin/legal", {
        terms_content: terms,
        privacy_content: privacy,
      });
      toast.success("Syarat & Privasi tersimpan");
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menyimpan Syarat & Privasi");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="rounded-xl border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-950 md:p-4">
      <div className="flex items-start gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[color:rgba(59,130,246,0.14)] dark:text-[var(--bookinaja-200)]">
          <Scale className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-950 dark:text-white">Syarat & Privasi</h2>
          <p className="mt-0.5 text-sm leading-5 text-slate-500 dark:text-slate-400">
            Opsional — kosongkan untuk mengikuti kebijakan Bookinaja default.
          </p>
        </div>
      </div>

      <div className="space-y-4 pt-4">
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            Syarat & Ketentuan
          </Label>
          <Textarea
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            rows={8}
            placeholder="Tulis syarat & ketentuan layananmu…"
            className="rounded-lg"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            Kebijakan Privasi
          </Label>
          <Textarea
            value={privacy}
            onChange={(e) => setPrivacy(e.target.value)}
            rows={8}
            placeholder="Tulis kebijakan privasimu…"
            className="rounded-lg"
          />
        </div>
        <div className="flex justify-end">
          <Button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="h-10 rounded-lg bg-[var(--bookinaja-600)] hover:bg-[var(--bookinaja-700)]"
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Simpan
          </Button>
        </div>
      </div>
    </Card>
  );
}
