"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2, Search, Sparkles } from "lucide-react";
import { convertLead, type Lead } from "@/lib/wa-crm";
import { getPlatformTenants } from "@/lib/platform-admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function digits(s?: string): string {
  return (s || "").replace(/\D/g, "");
}

// Samakan ekor nomor (8 digit terakhir) supaya 08.. vs 62.. tetap cocok.
function phoneTail(s?: string): string {
  const d = digits(s);
  return d.length > 8 ? d.slice(-8) : d;
}

export function ConvertLeadDialog({
  lead,
  onClose,
  onConverted,
}: {
  lead: Lead | null;
  onClose: () => void;
  onConverted: () => void;
}) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: tenants, isLoading } = useSWR(
    lead ? "convert-tenants" : null,
    getPlatformTenants,
  );

  const leadTail = phoneTail(lead?.phone_norm || lead?.phone);

  const list = useMemo(() => {
    const all = tenants ?? [];
    const term = q.trim().toLowerCase();
    const filtered = term
      ? all.filter((t) =>
          [t.name, t.slug, t.whatsapp_number, t.id]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term)),
        )
      : all;
    // Urutkan: kecocokan nomor di atas.
    return [...filtered]
      .map((t) => ({
        t,
        match: leadTail && phoneTail(t.whatsapp_number) === leadTail,
      }))
      .sort((a, b) => Number(b.match) - Number(a.match))
      .slice(0, 50);
  }, [tenants, q, leadTail]);

  async function pick(tenantId: string) {
    if (!lead) return;
    setBusy(true);
    try {
      await convertLead(lead.id, tenantId);
      toast.success("Lead dikonversi jadi tenant");
      onConverted();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal konversi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Konversi jadi tenant</DialogTitle>
          <DialogDescription>
            Tautkan{" "}
            <span className="font-medium">
              {lead?.name || lead?.phone || "lead ini"}
            </span>{" "}
            ke workspace tenant yang sudah terdaftar. Lead akan ditandai
            &quot;Menang&quot;.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama / slug / nomor tenant"
            className="pl-8"
          />
        </div>

        <div className="max-h-72 space-y-1 overflow-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Memuat tenant…
            </div>
          ) : list.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Tidak ada tenant cocok.
            </div>
          ) : (
            list.map(({ t, match }) => (
              <button
                key={t.id}
                type="button"
                disabled={busy}
                onClick={() => pick(t.id)}
                className="flex w-full items-center justify-between gap-2 rounded-md border p-2 text-left text-sm hover:border-primary/50 disabled:opacity-50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-medium">
                    <span className="truncate">{t.name}</span>
                    {match && (
                      <Badge className="gap-0.5 bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        <Sparkles className="h-3 w-3" /> nomor cocok
                      </Badge>
                    )}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {t.slug}
                    {t.whatsapp_number ? ` · ${t.whatsapp_number}` : ""}
                  </div>
                </div>
                {t.plan && (
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    {t.plan}
                  </Badge>
                )}
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
