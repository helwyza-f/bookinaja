"use client";
// Menu titik tiga di halaman Resources: atur urutan & alur booking. Alur
// booking ("Paket dulu" / "Ruang dulu") isinya sama dengan gaya katalog di Susun
// halaman. "Paket dulu" baru bisa dipilih bila ada paket berkategori.
import { useEffect, useState } from "react";
import { ArrowUpDown, ListOrdered, MoreVertical } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

export function ResourceActionsMenu({ onReorder }: { /** Kosong = belum ada yang bisa diurutkan. */ onReorder?: () => void }) {
  const { setLandingPage } = useTenant();
  const [packagesFirst, setPackagesFirst] = useState<boolean | null>(null);
  const [hasGroups, setHasGroups] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api.get("/admin/page-builder"), api.get("/admin/resources/pricing-catalog")])
      .then(([builder, pricing]) => {
        const catalog = catalogOf(builder.data?.page);
        if (!alive || !catalog) return;
        const rows: { main_items?: Parameters<typeof packageGroupOf>[0][] }[] = pricing.data?.items ?? [];
        setHasGroups(rows.some((r) => (r.main_items ?? []).some((i) => packageGroupOf(i))));
        setPackagesFirst(catalog.variant === "packages");
      })
      .catch(() => {}); // tanpa izin atur halaman: pilihan ini tidak ditampilkan
    return () => {
      alive = false;
    };
  }, []);

  if (packagesFirst === null && !onReorder) return null;

  const choose = async (next: boolean) => {
    if (saving) return;
    if (next === packagesFirst) return setOpen(false);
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
      setOpen(false);
      toast.success(next ? "Booking sekarang mulai dari paket" : "Booking sekarang mulai dari ruang");
    } catch {
      toast.error("Gagal menyimpan pilihan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="Pengaturan lain" className="h-11 w-11 rounded-xl">
            <MoreVertical className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {onReorder ? (
            <DropdownMenuItem onSelect={onReorder} className="gap-2.5 py-2.5">
              <ArrowUpDown /> Atur urutan
            </DropdownMenuItem>
          ) : null}
          {packagesFirst !== null ? (
            <DropdownMenuItem onSelect={() => setOpen(true)} className="gap-2.5 py-2.5">
              <ListOrdered /> Alur booking
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open} onOpenChange={(next) => !saving && setOpen(next)}>
        <DialogContent className="rounded-2xl p-5 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">Alur booking</DialogTitle>
            <DialogDescription className="text-sm">
              Booking mulai dari mana? Berlaku di halaman pelanggan dan Buat Booking admin.
            </DialogDescription>
          </DialogHeader>
          <div role="radiogroup" aria-label="Alur booking" aria-busy={saving} className="grid gap-2">
            {OPTIONS.map((option) => {
              const on = option.packages === packagesFirst;
              const locked = option.packages && !on && !hasGroups;
              return (
                <button
                  key={option.title}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={saving || locked}
                  onClick={() => void choose(option.packages)}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-colors",
                    saving && "opacity-60",
                    on
                      ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] dark:bg-[rgba(74,141,255,0.12)]"
                      : "border-slate-200 dark:border-white/10",
                    !on && !locked && "hover:border-slate-300",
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
                    <span
                      className={cn(
                        "block text-sm font-semibold",
                        locked ? "text-slate-500 dark:text-slate-400" : "text-slate-950 dark:text-white",
                      )}
                    >
                      {option.title}
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {option.packages && !hasGroups
                        ? "Paketmu perlu punya kategori dulu. Buka resource, ubah paketnya, lalu isi Kategori."
                        : option.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
