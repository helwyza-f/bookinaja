"use client";

// Daftar isi pesan WhatsApp yang dikirim atas nama tenant (hanya lihat).
// Teks dari backend = fungsi yang sama dengan pengirim aslinya.

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

type Preview = {
  messages: { key: string; name: string; when: string; text: string; status: string }[];
};

const STATUS: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: "Disetujui", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  REJECTED: { label: "Ditolak", cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
  PENDING: { label: "Ditinjau", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200" },
  PAUSED: { label: "Dijeda", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200" },
};

/** *tebal* gaya WhatsApp. */
function waText(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*)/g).map((p, i) =>
    /^\*[^*\n]+\*$/.test(p) ? <strong key={i}>{p.slice(1, -1)}</strong> : p,
  );
}

export function WabaTemplatePreview() {
  const [data, setData] = useState<Preview | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>("bookinaja_booking_baru");

  useEffect(() => {
    let alive = true;
    api
      .get<Preview>("/admin/wa-sender/templates")
      .then((r) => alive && setData(r.data))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
      <h2 className="text-sm font-semibold text-slate-950 dark:text-white">Isi pesan ke pelanggan</h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Contoh pesan yang dikirim dari nomor bisnismu. Nama, jadwal, dan nominal mengikuti data booking. Isi
        pesan dibuat Bookinaja dan disetujui Meta, jadi belum bisa diubah.
      </p>

      {failed ? <p className="mt-4 text-xs text-slate-500">Gagal memuat contoh pesan. Muat ulang halaman ini.</p> : null}
      {!data && !failed ? <div className="mt-4 h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" /> : null}
      {data ? (
        <>
          <ul className="mt-4 divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-white/10 dark:border-white/10">
            {data.messages.map((m) => {
              const on = open === m.key;
              const badge = STATUS[m.status];
              return (
                <li key={m.key}>
                  <button
                    type="button"
                    aria-expanded={on}
                    onClick={() => setOpen(on ? null : m.key)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-900 dark:text-white">{m.name}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">{m.when}</span>
                    </span>
                    {badge ? (
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", badge.cls)}>{badge.label}</span>
                    ) : null}
                    <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", on && "rotate-180")} />
                  </button>
                  {on ? (
                    <div className="px-4 pb-4">
                      <div className="rounded-xl bg-[#efeae2] p-3 dark:bg-[#0b141a]">
                        <p className="max-w-md whitespace-pre-wrap rounded-lg rounded-tl-none bg-white px-3 py-2 text-sm leading-relaxed text-slate-800 shadow-sm [overflow-wrap:anywhere] dark:bg-[#202c33] dark:text-slate-100">
                          {waText(m.text)}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Selama masih ditinjau, pesan memakai template umum atau nomor Bookinaja. Nota yang kamu kirim manual mengikuti pengaturan nota.
          </p>
        </>
      ) : null}
    </Card>
  );
}
