import type { LeadStatus } from "@/lib/wa-crm";

// Urutan = urutan kerja, sama dengan urutan baris dari server.
export const LEAD_STATUSES: {
  key: LeadStatus;
  label: string;
  dot: string;
  badge: string;
}[] = [
  {
    key: "reply",
    label: "Perlu dibalas",
    dot: "bg-red-500",
    badge: "bg-red-500/10 text-red-700 dark:text-red-300",
  },
  {
    key: "follow_up",
    label: "Follow-up hari ini",
    dot: "bg-amber-500",
    badge: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  {
    key: "interested",
    label: "Tertarik",
    dot: "bg-violet-500",
    badge: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  {
    key: "new",
    label: "Belum dihubungi",
    dot: "bg-blue-500",
    badge: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  {
    key: "contacted",
    label: "Sudah dihubungi",
    dot: "bg-slate-400",
    badge: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
  },
  {
    key: "no_phone",
    label: "Belum ada nomor",
    dot: "bg-orange-500",
    badge: "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  },
  {
    key: "trial",
    label: "Trial",
    dot: "bg-teal-500",
    badge: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  },
  {
    key: "client",
    label: "Klien",
    dot: "bg-emerald-500",
    badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  {
    key: "lost",
    label: "Tidak tertarik",
    dot: "bg-zinc-500",
    badge: "bg-zinc-500/10 text-muted-foreground",
  },
];

export function statusLabel(key: LeadStatus) {
  return LEAD_STATUSES.find((s) => s.key === key)?.label ?? key;
}

export function StatusBadge({ status }: { status: LeadStatus }) {
  const s = LEAD_STATUSES.find((item) => item.key === status);
  if (!s) return null;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${s.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}
