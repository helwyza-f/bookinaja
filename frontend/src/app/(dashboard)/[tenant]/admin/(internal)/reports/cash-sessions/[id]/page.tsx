"use client";

// Z-Report satu sesi kas - mirror `z_report_screen.dart` mobile. Dua state:
// BERJALAN (sesi terbuka, angka live) atau FINAL (tertutup, dgn selisih).
// GET /admin/cash/session/:id/report. Web tak menggerakkan printer thermal →
// tombol cetak sengaja dilewati (pola sama dgn settings/cash-drawer).
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type PaymentLine = { method_code: string; label: string; amount: number };
type SaleLine = { name: string; type: string; method: string; qty: number; amount: number };
type Movement = { id: string; kind: string; amount: number; reason: string; created_by_name?: string | null; created_at?: string | null };

type SessionView = {
  id: string;
  opening_float: number;
  expected: number;
  counted_amount?: number | null;
  variance?: number | null;
  status: "open" | "closed";
  opened_at?: string | null;
  closed_at?: string | null;
  totals: { sales: number; cash_in: number; cash_out: number; refund?: number; drawer_open: number };
  payments: PaymentLine[];
  sales: SaleLine[];
  unrecorded_cash_sales: number;
};

const sessionLabel = (iso?: string | null) => {
  if (!iso) return "Sesi";
  const h = new Date(iso).getHours();
  if (h < 11) return "Pagi";
  if (h < 15) return "Siang";
  if (h < 18) return "Sore";
  return "Malam";
};
const SESSION_EMOJI: Record<string, string> = { Pagi: "🌅", Siang: "☀️", Sore: "🌤️", Malam: "🌙" };
const sessionEmoji = (iso?: string | null) => SESSION_EMOJI[sessionLabel(iso)] || "🌙";
const fmtDateTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const months = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${d.getDate()} ${months[d.getMonth() + 1]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function CashSessionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [session, setSession] = useState<SessionView | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/admin/cash/session/${id}/report`);
      setSession(res.data?.session || null);
      setMovements(Array.isArray(res.data?.movements) ? res.data.movements : []);
    } catch {
      setError("Gagal memuat Z-Report");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="mx-auto max-w-2xl p-4 text-center text-sm text-rose-500 md:p-6">
        {error || "Sesi tidak ditemukan"}
      </div>
    );
  }

  const open = session.status === "open";
  const t = session.totals;
  const expected = session.expected;
  const variance = session.variance || 0;
  const manualMoves = movements.filter((m) => m.kind === "cash_in" || m.kind === "cash_out" || m.kind === "refund");
  const drawerOpens = movements.filter((m) => m.kind === "drawer_open");
  const totalPayments = session.payments.reduce((s, p) => s + p.amount, 0);
  const totalSaleQty = session.sales.reduce((s, l) => s + l.qty, 0);
  const totalSaleAmount = session.sales.reduce((s, l) => s + l.amount, 0);

  return (
    <div className="mx-auto max-w-2xl space-y-5 p-4 pb-16 md:p-6">
      <Link
        href="/admin/reports/cash-sessions"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" /> Rekap Kas &amp; Shift
      </Link>

      {/* Hero */}
      <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-slate-900 p-5 text-white">
        <div className="flex items-center justify-between text-xs text-white/70">
          <span>
            {sessionEmoji(session.opened_at)} {sessionLabel(session.opened_at)}
          </span>
          <span className="rounded-full bg-white/20 px-2.5 py-1 font-semibold">
            {open ? "● Berjalan" : variance === 0 ? "✓ Final" : "Selisih"}
          </span>
        </div>
        <div className="mt-2 text-3xl font-extrabold tabular-nums">{formatIDR(expected)}</div>
        <div className="mt-1 text-sm text-white/70">
          {open ? "Kas seharusnya · sesi berjalan" : variance === 0 ? "Kas fisik = sistem · selisih Rp0" : `Selisih ${formatIDR(variance)}`}
        </div>
      </div>

      {/* Rekonsiliasi */}
      <Section title="Rekonsiliasi laci">
        <Row label="Modal awal" value={formatIDR(session.opening_float)} />
        <Row label="Penjualan tunai" value={formatIDR(t.sales)} />
        {session.unrecorded_cash_sales > 0 ? (
          <Row label="Tunai di luar sesi" value={formatIDR(session.unrecorded_cash_sales)} />
        ) : null}
        <Row label="Kas masuk" value={formatIDR(t.cash_in)} />
        <Row label="Kas keluar" value={`-${formatIDR(t.cash_out)}`} />
        {(t.refund || 0) > 0 ? <Row label="Refund tunai" value={`-${formatIDR(t.refund || 0)}`} /> : null}
        <div className="my-1 border-t border-slate-200 dark:border-white/10" />
        <Row label="Kas seharusnya" value={formatIDR(expected)} bold />
        {!open ? (
          <>
            <Row label="Hitung fisik" value={formatIDR(session.counted_amount || 0)} />
            <Row
              label="Selisih"
              value={`${variance < 0 ? "-" : ""}${formatIDR(Math.abs(variance))}`}
              bold
              tone={variance === 0 ? "ok" : "bad"}
            />
          </>
        ) : null}
      </Section>

      <div
        className={cn(
          "flex items-center gap-2.5 rounded-xl p-3 text-sm font-semibold",
          open
            ? "bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300"
            : variance === 0
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300",
        )}
      >
        {open
          ? "Hitung fisik & selisih muncul setelah tutup buku"
          : variance === 0
            ? "Kas cocok, selisih Rp0"
            : `Ada selisih ${variance < 0 ? "-" : ""}${formatIDR(Math.abs(variance))}: perlu ditinjau`}
      </div>

      {session.payments.length > 0 ? (
        <Section title="Penjualan shift · per metode">
          {session.payments.map((p) => (
            <Row
              key={p.method_code}
              label={p.label}
              value={formatIDR(p.amount)}
              tone={p.method_code.toLowerCase() === "cash" ? "ok" : undefined}
            />
          ))}
          <div className="my-1 border-t border-slate-200 dark:border-white/10" />
          <Row label="Total penjualan" value={formatIDR(totalPayments)} bold />
        </Section>
      ) : null}

      {session.sales.length > 0 ? (
        <Section
          title="Detail item terjual"
          right={`${totalSaleQty} item · ${formatIDR(totalSaleAmount)}`}
        >
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {session.sales.map((ln, i) => {
              const isCash = ln.method.toLowerCase().includes("cash") || ln.method.toLowerCase().includes("tunai");
              return (
                <div key={i} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="w-9 shrink-0 text-sm font-bold text-blue-600 dark:text-blue-300">
                    {ln.qty}×
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">{ln.name}</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {ln.type ? <span className="text-xs text-slate-400">{ln.type}</span> : null}
                      {ln.method ? (
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-bold",
                            isCash
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                              : "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300",
                          )}
                        >
                          {ln.method}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatIDR(ln.amount)}
                  </span>
                </div>
              );
            })}
          </div>
        </Section>
      ) : null}

      {drawerOpens.length > 0 ? (
        <Section title="Buka laci manual" right={`${drawerOpens.length}×`}>
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {drawerOpens.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="truncate text-sm text-slate-900 dark:text-white">
                    {m.created_by_name?.trim() || "-"}
                  </div>
                  {m.reason ? <div className="truncate text-xs text-slate-400">{m.reason}</div> : null}
                </div>
                {m.created_at ? (
                  <span className="shrink-0 text-xs tabular-nums text-slate-400">{fmtDateTime(m.created_at)}</span>
                ) : null}
              </div>
            ))}
          </div>
        </Section>
      ) : t.drawer_open > 0 ? (
        <Section title="Kontrol">
          <Row label="Laci dibuka manual" value={`${t.drawer_open}×`} />
        </Section>
      ) : null}

      {manualMoves.length > 0 ? (
        <Section title="Mutasi kas">
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {manualMoves.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="truncate text-sm text-slate-900 dark:text-white">
                    {m.reason || (m.kind === "cash_in" ? "Kas masuk" : m.kind === "refund" ? "Refund tunai" : "Kas keluar")}
                  </div>
                  {m.created_at ? <div className="text-xs text-slate-400">{fmtDateTime(m.created_at)}</div> : null}
                </div>
                <span
                  className={cn(
                    "shrink-0 text-sm font-bold tabular-nums",
                    m.kind !== "cash_in" ? "text-rose-600 dark:text-rose-300" : "text-slate-900 dark:text-white",
                  )}
                >
                  {m.kind !== "cash_in" ? "-" : ""}
                  {formatIDR(m.amount)}
                </span>
              </div>
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

function Section({ title, right, children }: { title: string; right?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
        <span>{title}</span>
        {right ? <span className="normal-case tracking-normal text-slate-400">{right}</span> : null}
      </div>
      <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
        {children}
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  bold,
  tone,
}: {
  label: string;
  value: string;
  bold?: boolean;
  tone?: "ok" | "bad";
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span
        className={cn(
          "tabular-nums text-slate-900 dark:text-white",
          bold && "font-bold",
          tone === "ok" && "text-emerald-600 dark:text-emerald-300",
          tone === "bad" && "text-rose-600 dark:text-rose-300",
        )}
      >
        {value}
      </span>
    </div>
  );
}
