"use client";
// Pilihan "Paket dulu" / "Ruang dulu" di halaman Resources. Isinya sama dengan
// gaya katalog di Susun halaman, jadi keduanya selalu cocok. Hanya tampil bila
// ada paket yang berkategori (atau gayanya sudah dipakai).
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useTenant } from "@/context/tenant-context";
import { packageGroupOf } from "@/lib/package-groups";
import type { LandingPageConfig } from "@/lib/page-builder";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { packages: true, title: "Paket dulu", hint: "Pilih jenis dan paketnya, ruang terisi otomatis" },
  { packages: false, title: "Ruang dulu", hint: "Pilih ruangnya, lalu paket di ruang itu" },
];

const catalogOf = (page?: LandingPageConfig | null) => page?.sections?.find((s) => s.id === "catalog");

export function BookingStartSetting() {
  const { setLandingPage } = useTenant();
  const [packagesFirst, setPackagesFirst] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api.get("/admin/page-builder"), api.get("/admin/resources/pricing-catalog")])
      .then(([builder, pricing]) => {
        const catalog = catalogOf(builder.data?.page);
        if (!alive || !catalog) return;
        const rows: { main_items?: Parameters<typeof packageGroupOf>[0][] }[] = pricing.data?.items ?? [];
        const on = catalog.variant === "packages";
        if (on || rows.some((r) => (r.main_items ?? []).some((i) => packageGroupOf(i)))) setPackagesFirst(on);
      })
      .catch(() => {}); // tanpa izin atur halaman: pilihan ini tidak ditampilkan
    return () => {
      alive = false;
    };
  }, []);

  if (packagesFirst === null) return null;

  const choose = async (next: boolean) => {
    if (saving || next === packagesFirst) return;
    setSaving(true);
    try {
      // Ambil yang terbaru supaya perubahan lain di Susun halaman tidak tertimpa.
      const { data } = await api.get("/admin/page-builder");
      const page: LandingPageConfig = {
        ...data.page,
        sections: data.page.sections.map((s: LandingPageConfig["sections"][number]) => {
          if (s.id !== "catalog") return s;
          // Ingat gaya sebelumnya supaya bisa kembali persis.
          return next
            ? { ...s, variant: "packages", props: { ...s.props, room_variant: s.variant } }
            : { ...s, variant: String(s.props?.room_variant || "cards") };
        }),
      };
      await api.put("/admin/page-builder", { page, theme: data.theme, booking_form: data.booking_form ?? {} });
      setLandingPage(page);
      setPackagesFirst(next);
      toast.success(next ? "Booking sekarang mulai dari paket" : "Booking sekarang mulai dari ruang");
    } catch {
      toast.error("Gagal menyimpan pilihan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="booking-start-title"
      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950"
    >
      <h2 id="booking-start-title" className="flex items-center gap-2 text-[15px] font-semibold text-slate-950 dark:text-white">
        Booking mulai dari mana?
        {saving ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}
      </h2>
      <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
        Berlaku di halaman pelanggan dan Buat Booking admin.
      </p>
      <div role="radiogroup" aria-labelledby="booking-start-title" className="mt-3 grid gap-2 sm:grid-cols-2">
        {OPTIONS.map((option) => {
          const on = option.packages === packagesFirst;
          return (
            <button
              key={option.title}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={saving}
              onClick={() => void choose(option.packages)}
              className={cn(
                "flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-colors disabled:opacity-60",
                on
                  ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] dark:bg-[rgba(74,141,255,0.12)]"
                  : "border-slate-200 hover:border-slate-300 dark:border-white/10",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 h-[18px] w-[18px] shrink-0 rounded-full",
                  on ? "border-[5px] border-[var(--bookinaja-600)] bg-white" : "border-2 border-slate-300 dark:border-white/30",
                )}
              />
              <span>
                <span className="block text-sm font-semibold text-slate-950 dark:text-white">{option.title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-slate-600 dark:text-slate-300">{option.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
