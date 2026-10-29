"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
  DialogPortal,
  DialogOverlay,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Loader2, Info, LayoutGrid, ChevronRight } from "lucide-react";
import api from "@/lib/api";
import { Badge } from "../ui/badge";

interface AddResourceDialogProps {
  onRefresh: () => void;
  category?: string; // ID kategori bisnis: gaming_hub, creative_space, sport_center, social_space
}

export function AddResourceDialog({
  onRefresh,
  category,
}: AddResourceDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [categoryValue, setCategoryValue] = useState("");

  // Helper untuk menyesuaikan Copywriting berdasarkan Sektor Bisnis
  const getPlaceholder = () => {
    switch (category) {
      case "gaming_hub":
        return {
          name: "CONTOH: MEJA 01 / PC 10 / VIP 02",
          label: "NAMA MEJA / UNIT",
        };
      case "creative_space":
        return {
          name: "CONTOH: STUDIO A / GREEN SCREEN ROOM",
          label: "NAMA STUDIO",
        };
      case "sport_center":
        return {
          name: "CONTOH: LAPANGAN A / COURT 01",
          label: "NAMA LAPANGAN",
        };
      case "social_space":
        return {
          name: "CONTOH: MEETING ROOM / COWORKING DESK 05",
          label: "NAMA RUANGAN",
        };
      default:
        return {
          name: "CONTOH: UNIT 01 / RESOURCE A",
          label: "NAMA UNIT / RUANGAN",
        };
    }
  };

  const labels = getPlaceholder();

  // Kategori dipakai sebagai chip filter di katalog publik, jadi contohnya
  // diarahkan ke "jenis" unit (bukan lokasi) sesuai sektor bisnis.
  const timedCategoryPlaceholder =
    {
      gaming_hub: "MISAL: PLAYSTATION / PC / VIP ROOM",
      creative_space: "MISAL: FOTO / PODCAST / MUSIK",
      sport_center: "MISAL: BADMINTON / PADEL / PICKLEBALL",
      social_space: "MISAL: MEETING / COWORKING / EVENT",
    }[category || ""] || "MISAL: KATEGORI / JENIS UNIT";

  const modeMeta = {
    nameLabel: labels.label,
    categoryPlaceholder: timedCategoryPlaceholder,
  };

  const resetForm = () => {
    setName("");
    setCategoryValue("");
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    const payload = {
      name: name.trim().toUpperCase(),
      category: categoryValue.trim().toUpperCase(),
    };

    try {
      const res = await api.post("/resources-all", payload);
      toast.success("Resource dibuat — tambahkan opsi harga");
      setOpen(false);
      resetForm();
      onRefresh();
      // Mirror flow mobile: langsung ke detail dgn dorongan menambah opsi harga.
      const newId = res?.data?.id;
      if (newId) router.push(`/admin/resources/${newId}?new=1`);
    } catch (error) {
      const message =
        typeof error === "object" &&
        error !== null &&
        "response" in error &&
        typeof (error as { response?: { data?: { error?: string } } }).response?.data
          ?.error === "string"
          ? (error as { response?: { data?: { error?: string } } }).response!.data!
              .error!
          : "GAGAL MENAMBAHKAN UNIT";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-11 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-blue-700 active:scale-95">
          <Plus className="mr-2 h-4 w-4" />
          Tambah{" "}
          {category === "gaming_hub"
            ? "Unit"
            : category === "sport_center"
              ? "Lapangan"
              : "Aset"}
        </Button>
      </DialogTrigger>

      <DialogPortal>
        <DialogOverlay className="z-[9998] bg-slate-950/30 backdrop-blur-sm" />
        <DialogContent className="z-[9999] flex max-h-[calc(100dvh-1rem)] w-[94vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-background p-4 shadow-2xl sm:max-w-[480px] sm:p-5 dark:border-white/10">
          <DialogHeader className="relative z-10 shrink-0 space-y-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <LayoutGrid className="h-4.5 w-4.5" />
            </div>
            <DialogTitle className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-[1.75rem]">
              Buat resource
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-slate-500">
              Unit/tempat yang dibooking. Cukup nama dulu — opsi harga ditambah
              di langkah berikutnya.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={onSubmit}
            className="relative z-10 min-h-0 space-y-4 overflow-y-auto pt-3 overscroll-contain"
          >
            {/* INPUT NAMA */}
            <div className="space-y-3">
              <Label className="px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                {modeMeta.nameLabel}
              </Label>
              <Input
                value={name}
                placeholder={labels.name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                className="h-12 rounded-xl border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900 transition-all placeholder:text-slate-300 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-white/10 dark:bg-white/5 dark:text-white"
                required
                autoComplete="off"
              />
            </div>

            {/* INPUT KATEGORI - OPTIONAL */}
            <div className="space-y-3">
              <div className="flex justify-between items-center px-1">
                <Label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  KATEGORI
                </Label>
                <Badge
                  variant="secondary"
                  className="border-none bg-slate-100 px-2 py-0 text-[10px] font-semibold text-slate-500"
                >
                  OPSIONAL
                </Badge>
              </div>
              <Input
                value={categoryValue}
                placeholder={modeMeta.categoryPlaceholder}
                onChange={(e) => setCategoryValue(e.target.value.toUpperCase())}
                className="h-12 rounded-xl border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900 transition-all placeholder:text-slate-300 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-white/10 dark:bg-white/5 dark:text-white"
                autoComplete="off"
              />
              <div className="flex items-start gap-2 px-1">
                <Info className="h-3.5 w-3.5 text-blue-500 shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Jadi chip filter di katalog. Samakan penulisannya antar unit
                  sejenis (mis. semua lapangan badminton pakai “BADMINTON”).
                </p>
              </div>
            </div>

            <div className="pt-1">
              <Button
                type="submit"
                disabled={loading}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white shadow-sm transition-all hover:bg-black active:scale-95"
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin h-5 w-5" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <span>Lanjut — tambah opsi harga</span>
                    <ChevronRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
