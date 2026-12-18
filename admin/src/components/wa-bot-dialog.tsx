"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bot, Loader2, Plus, X } from "lucide-react";
import {
  getWABotSettings,
  saveWABotSettings,
  type WABotRule,
  type WABotSettings,
} from "@/lib/wa-crm";
import { WAWelcomeSettings } from "@/components/wa-welcome-settings";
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

const textareaCls =
  "min-h-[90px] w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function RuleList({
  rules,
  onChange,
  keyPlaceholder,
}: {
  rules: WABotRule[];
  onChange: (r: WABotRule[]) => void;
  keyPlaceholder: string;
}) {
  function set(i: number, patch: Partial<WABotRule>) {
    onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  return (
    <div className="space-y-3">
      {rules.map((r, i) => (
        <div key={i} className="space-y-1.5 rounded-md border p-2">
          <div className="flex items-center gap-2">
            <Input
              value={r.key}
              placeholder={keyPlaceholder}
              onChange={(e) => set(i, { key: e.target.value })}
              className="h-8 text-sm"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => onChange(rules.filter((_, j) => j !== i))}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <textarea
            value={r.text}
            onChange={(e) => set(i, { text: e.target.value })}
            className={textareaCls}
          />
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...rules, { key: "", text: "" }])}
      >
        <Plus className="mr-1 h-4 w-4" /> Tambah aturan
      </Button>
    </div>
  );
}

// WABotDialog = setelan balasan otomatis utk setiap orang yang menyapa.
export function WABotDialog() {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<WABotSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    getWABotSettings()
      .then((v) =>
        setS({
          ...v,
          greeting_by_source: v.greeting_by_source ?? [],
        }),
      )
      .catch(() => toast.error("Gagal memuat setelan bot"));
  }, [open]);

  async function save() {
    if (!s) return;
    setSaving(true);
    try {
      setS(await saveWABotSettings(s));
      toast.success("Setelan bot disimpan (aktif < 1 menit)");
      setOpen(false);
    } catch {
      toast.error("Gagal menyimpan setelan bot");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" title="Balasan otomatis">
          <Bot className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">Balasan otomatis</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Balasan otomatis</DialogTitle>
          <DialogDescription>
            Pakai <code>{"{nama}"}</code> untuk nama profil WA customer.
          </DialogDescription>
        </DialogHeader>

        {!s ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <div className="space-y-6">
            <section className="space-y-3">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={s.greeting_enabled}
                  onChange={(e) => setS({ ...s, greeting_enabled: e.target.checked })}
                />
                Balas otomatis setiap orang yang menyapa (tanyakan kebutuhannya)
              </label>
              <div className="space-y-1.5">
                <Label>Sapaan umum</Label>
                <textarea
                  value={s.greeting_default}
                  onChange={(e) => setS({ ...s, greeting_default: e.target.value })}
                  className={textareaCls}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Sapaan per sumber (opsional)</Label>
                <p className="text-xs text-muted-foreground">
                  Kunci: <code>website</code>, <code>website:pricing</code>,{" "}
                  <code>website:tombol-wa</code>, <code>ads</code>, <code>post</code>,{" "}
                  <code>direct</code>. Yang paling spesifik dipakai lebih dulu.
                </p>
                <RuleList
                  rules={s.greeting_by_source}
                  onChange={(r) => setS({ ...s, greeting_by_source: r })}
                  keyPlaceholder="mis. website atau ads"
                />
              </div>
            </section>

            <WAWelcomeSettings s={s} onChange={setS} />

            <section className="space-y-1.5 border-t pt-4">
              <Label>Sapa ulang kontak lama setelah tidak chat selama (hari)</Label>
              <Input
                type="number"
                min={0}
                max={365}
                value={s.returning_after_days}
                onChange={(e) =>
                  setS({ ...s, returning_after_days: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-32"
              />
              <p className="text-xs text-muted-foreground">0 = hanya kontak baru yang disapa.</p>
            </section>

            <section className="space-y-2 border-t pt-4">
              <label className="block font-medium">Tombol “📞 Telepon Bookinaja” (lead menelepon kita)</label>
              <select
                value={s.call_permission_mode ?? "after_reply"}
                onChange={(e) =>
                  setS({ ...s, call_permission_mode: e.target.value as WABotSettings["call_permission_mode"] })
                }
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              >
                <option value="after_reply">Saat lead membalas pertanyaan bot (disarankan)</option>
                <option value="greeting">Langsung setelah sapaan</option>
                <option value="off">Tidak dikirim otomatis</option>
              </select>
              <p className="text-xs text-muted-foreground">
                Lead cukup menekan tombol untuk menelepon; panggilan masuk ke inbox. Setelah lead menelepon sekali,
                tim boleh menelepon balik selama 7 hari. Dikirim sekali per lead per 7 hari.
              </p>
              <textarea
                value={s.call_permission_text ?? ""}
                placeholder="Terima kasih infonya kak 🙏 Biar lebih jelas, kakak bisa langsung ngobrol dengan tim kami lewat telepon WhatsApp. Tekan tombol di bawah ya 👇"
                onChange={(e) => setS({ ...s, call_permission_text: e.target.value })}
                className={textareaCls}
              />
            </section>

            <section className="space-y-2 border-t pt-4">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={s.missed_call_enabled ?? true}
                  onChange={(e) => setS({ ...s, missed_call_enabled: e.target.checked })}
                />
                Balas otomatis bila telepon lead tidak terangkat
              </label>
              <p className="text-xs text-muted-foreground">
                Terkirim bila lead masih dalam 24 jam sejak chat terakhirnya. Gunakan {"{nama}"} untuk nama lead.
              </p>
              <textarea
                value={s.missed_call_text ?? ""}
                placeholder="Maaf kak {nama}, tim kami sedang tidak bisa mengangkat telepon 🙏 Kami telepon balik sebentar lagi ya."
                onChange={(e) => setS({ ...s, missed_call_text: e.target.value })}
                className={textareaCls}
              />
            </section>
          </div>
        )}

        <DialogFooter>
          <Button onClick={save} disabled={!s || saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
