"use client";

// Setelan "sapa pendaftar baru" di dialog Balasan otomatis.
import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { createWATemplate, listWATemplates, type WABotSettings } from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";

const DEFAULT_NAME = "sapaan_daftar";
const DEFAULT_BODY =
  "Halo kak {{1}}, terima kasih sudah daftar Bookinaja untuk {{2}} 🙏 Ada yang bisa kami bantu untuk mulai? Balas BERHENTI kalau tidak ingin dihubungi.";

const STATUS: Record<string, string> = { APPROVED: "disetujui", PENDING: "menunggu Meta", REJECTED: "ditolak Meta" };

export function WAWelcomeSettings({ s, onChange }: { s: WABotSettings; onChange: (s: WABotSettings) => void }) {
  const { data, error, isLoading, mutate } = useSWR("wa-templates", listWATemplates);
  const [busy, setBusy] = useState(false);
  const name = s.welcome_template || DEFAULT_NAME;
  // Sapaan mengisi maksimal 2 variabel: nama owner & nama bisnis.
  const options = (data ?? []).filter((t) => t.category !== "AUTHENTICATION" && t.param_count <= 2);
  const picked = data?.find((t) => t.name === name);

  async function submitDefault() {
    setBusy(true);
    try {
      await createWATemplate({
        name: DEFAULT_NAME,
        language: "id",
        category: "MARKETING",
        body: DEFAULT_BODY,
        examples: ["Budi", "Kopi Kenari"],
      });
      toast.success("Template diajukan ke Meta");
      await mutate();
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal mengajukan template");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 border-t pt-4">
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          checked={s.welcome_enabled ?? false}
          onChange={(e) => onChange({ ...s, welcome_enabled: e.target.checked })}
        />
        Sapa pendaftar baru yang belum pernah chat
      </label>
      <p className="text-xs text-muted-foreground">
        Dikirim sekali per nomor owner, mulai 10 menit setelah tenant dibuat, jam 08.00–20.00 WIB, paling banyak 50 per
        hari. Berbayar per pesan. Hanya untuk yang daftar setelah ini dinyalakan.
      </p>
      <select
        value={name}
        onChange={(e) => onChange({ ...s, welcome_template: e.target.value })}
        className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        aria-label="Template sapaan pendaftar baru"
      >
        {!options.some((t) => t.name === name) && <option value={name}>{name}</option>}
        {options.map((t) => (
          <option key={`${t.name}-${t.language}`} value={t.name}>
            {t.name} ({STATUS[t.status] ?? t.status.toLowerCase()})
          </option>
        ))}
      </select>
      {error ? (
        <p className="text-xs text-destructive">Gagal memuat daftar template dari Meta.</p>
      ) : isLoading ? null : picked ? (
        <>
          <p className="whitespace-pre-wrap rounded-md border bg-muted/40 p-2 text-sm">{picked.body_text}</p>
          {picked.status !== "APPROVED" && (
            <p className="text-xs text-amber-600">
              Template ini belum disetujui Meta, jadi sapaan belum akan terkirim.
            </p>
          )}
        </>
      ) : name === DEFAULT_NAME ? (
        <div className="space-y-2 rounded-md border border-dashed p-2">
          <p className="text-xs text-muted-foreground">Template ini belum ada di Meta. Isi yang akan diajukan:</p>
          <p className="text-sm">{DEFAULT_BODY}</p>
          <p className="text-xs text-muted-foreground">
            {"{{1}}"} = nama owner, {"{{2}}"} = nama bisnis.
          </p>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={submitDefault}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Ajukan ke Meta
          </Button>
        </div>
      ) : (
        <p className="text-xs text-amber-600">Template ini tidak ditemukan di Meta.</p>
      )}
    </section>
  );
}
