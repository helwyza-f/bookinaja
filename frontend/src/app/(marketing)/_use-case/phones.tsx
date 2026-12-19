// Contoh layar booking di HP (murni kode). Harga hanya ilustrasi.
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BookingFlow } from "./scenes";

const rp = (n: number) => `Rp${n.toLocaleString("id-ID")}`;

function Phone({
  title,
  cta,
  className,
  children,
}: {
  title: string;
  cta: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex h-[470px] w-[248px] shrink-0 flex-col overflow-hidden rounded-[34px] border-[7px] border-slate-950 bg-white text-left text-slate-900 shadow-2xl shadow-slate-950/30",
        className,
      )}
    >
      <div className="flex justify-center pt-2">
        <span className="h-1.5 w-16 rounded-full bg-slate-900" />
      </div>
      <div className="px-4 pb-3 pt-3 text-[15px] font-bold">{title}</div>
      <div className="flex-1 overflow-hidden px-4">{children}</div>
      <div className="p-4 pt-2">
        <div className="rounded-xl bg-blue-600 py-2.5 text-center text-[13px] font-semibold text-white">
          {cta}
        </div>
      </div>
    </div>
  );
}

export function PackagePhone({
  flow,
  className,
}: {
  flow: BookingFlow;
  className?: string;
}) {
  return (
    <Phone title={flow.business} cta="Pilih jadwal" className={className}>
      <div className="text-xs text-slate-500">{flow.unitLabel}</div>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {flow.units.map((u, i) => (
          <span
            key={u}
            className={cn(
              "truncate rounded-lg border px-1 py-2 text-center text-[11px] font-semibold",
              i === 0
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 text-slate-600",
            )}
          >
            {u}
          </span>
        ))}
      </div>
      <div className="mt-4 text-xs text-slate-500">Pilih paket</div>
      <div className="mt-2 space-y-2">
        {flow.options.map(([name, duration, price], i) => (
          <div
            key={name}
            className={cn(
              "flex items-center justify-between rounded-xl border p-3",
              i === 0 ? "border-blue-600 bg-blue-50" : "border-slate-200",
            )}
          >
            <div>
              <div className="text-[13px] font-semibold">{name}</div>
              <div className="text-[11px] text-slate-500">{duration}</div>
            </div>
            <div className="text-[13px] font-bold">{rp(price)}</div>
          </div>
        ))}
      </div>
    </Phone>
  );
}

const DAYS = [
  ["Sab", "12"],
  ["Min", "13"],
  ["Sen", "14"],
  ["Sel", "15"],
];
// Jam -> sudah terisi
const TIMES: [string, boolean][] = [
  ["09.00", true],
  ["10.00", false],
  ["11.00", true],
  ["13.00", false],
  ["14.00", false],
  ["15.00", true],
  ["16.00", false],
  ["17.00", false],
  ["19.00", true],
];

export function SchedulePhone({ flow }: { flow: BookingFlow }) {
  return (
    <Phone title="Pilih jadwal" cta="Lanjut bayar DP">
      <div className="text-xs text-slate-500">
        {flow.units[0]} · {flow.options[0][0]}
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {DAYS.map(([d, n], i) => (
          <div
            key={n}
            className={cn(
              "rounded-xl border py-2 text-center",
              i === 0
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 text-slate-600",
            )}
          >
            <div className="text-[10px]">{d}</div>
            <div className="text-[15px] font-bold">{n}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-1.5">
        {TIMES.map(([t, full]) => (
          <span
            key={t}
            className={cn(
              "rounded-lg border py-2.5 text-center text-[12px] font-semibold",
              t === "13.00"
                ? "border-blue-600 bg-blue-600 text-white"
                : full
                  ? "border-slate-100 bg-slate-100 text-slate-400 line-through"
                  : "border-slate-200 text-slate-700",
            )}
          >
            {t}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-slate-500">
        Jam yang dicoret sudah dipesan.
      </p>
    </Phone>
  );
}

export function DepositPhone({ flow }: { flow: BookingFlow }) {
  const [name, , price] = flow.options[0];
  const [extra, extraPrice] = flow.extra;
  const total = price + extraPrice;
  const dp = total / 2;
  return (
    <Phone title="Ringkasan" cta={`Bayar DP ${rp(dp)}`}>
      <dl className="space-y-2.5 text-[13px]">
        {[
          [name, price],
          [extra, extraPrice],
          ["Total", total],
        ].map(([label, value], i) => (
          <div
            key={label}
            className={cn(
              "flex justify-between gap-3",
              i === 2 && "border-t border-slate-200 pt-2.5 font-bold",
            )}
          >
            <dt>{label}</dt>
            <dd>{rp(Number(value))}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 rounded-xl bg-blue-50 p-3 text-[12px]">
        <div className="flex justify-between font-bold text-blue-700">
          <span>DP 50%</span>
          <span>{rp(dp)}</span>
        </div>
        <div className="mt-1 flex justify-between text-slate-600">
          <span>Sisa di tempat</span>
          <span>{rp(total - dp)}</span>
        </div>
      </div>
      <div className="mt-4 text-xs text-slate-500">Cara bayar</div>
      <div className="mt-2 space-y-2">
        {["QRIS", "Transfer bank"].map((m, i) => (
          <div
            key={m}
            className={cn(
              "flex items-center justify-between rounded-xl border px-3 py-2.5 text-[13px] font-semibold",
              i === 0 ? "border-blue-600" : "border-slate-200 text-slate-600",
            )}
          >
            {m}
            {i === 0 && <Check className="h-4 w-4 text-blue-600" />}
          </div>
        ))}
      </div>
    </Phone>
  );
}
