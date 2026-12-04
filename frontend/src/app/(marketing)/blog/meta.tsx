// Metadata tampilan blog (kategori, sampul ilustratif, artikel terkait) —
// dipisah dari posts.ts supaya konten artikel tetap murni data.
import {
  Camera,
  CalendarCheck,
  Coffee,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { blogPosts, type BlogPost } from "./posts";

export type BlogCategory = "studio" | "fnb" | "kasir" | "operasional";

export const CATEGORIES: Record<
  BlogCategory,
  { label: string; icon: LucideIcon; cover: string; accent: string }
> = {
  studio: {
    label: "Studio & Rental",
    icon: Camera,
    cover: "from-indigo-600 via-blue-600 to-sky-500",
    accent: "text-blue-600 dark:text-blue-400",
  },
  fnb: {
    label: "Cafe & Resto",
    icon: Coffee,
    cover: "from-amber-600 via-orange-500 to-rose-500",
    accent: "text-orange-600 dark:text-orange-400",
  },
  kasir: {
    label: "Kasir & Keuangan",
    icon: Receipt,
    cover: "from-emerald-600 via-teal-500 to-cyan-500",
    accent: "text-emerald-600 dark:text-emerald-400",
  },
  operasional: {
    label: "Operasional",
    icon: CalendarCheck,
    cover: "from-violet-600 via-purple-500 to-fuchsia-500",
    accent: "text-violet-600 dark:text-violet-400",
  },
};

const CATEGORY_BY_SLUG: Record<string, BlogCategory> = {
  "cara-kelola-booking-studio-foto": "studio",
  "aplikasi-booking-studio-foto": "studio",
  "cara-menentukan-harga-sewa-per-jam": "studio",
  "cara-mencegah-double-booking": "studio",
  "cara-memilih-aplikasi-kasir-cafe": "fnb",
  "cara-menghitung-hpp-menu-cafe": "fnb",
  "program-loyalti-kartu-stempel": "fnb",
  "cara-terima-pembayaran-qris-umkm": "kasir",
  "cara-tutup-shift-kasir": "kasir",
  "booking-kasir-atau-keduanya": "operasional",
  "cara-membuat-link-booking-online": "operasional",
  "cara-mengurangi-no-show-pelanggan": "operasional",
  "sistem-reservasi-salon-barbershop": "operasional",
};

export function categoryOf(post: BlogPost): BlogCategory {
  return CATEGORY_BY_SLUG[post.slug] ?? "operasional";
}

export function sortedPosts(): BlogPost[] {
  return [...blogPosts].sort((a, b) =>
    b.datePublished.localeCompare(a.datePublished),
  );
}

/** Artikel terkait: kategori sama dulu, lalu yang terbaru. */
export function relatedPosts(post: BlogPost, n = 3): BlogPost[] {
  const cat = categoryOf(post);
  const others = sortedPosts().filter((p) => p.slug !== post.slug);
  return [
    ...others.filter((p) => categoryOf(p) === cat),
    ...others.filter((p) => categoryOf(p) !== cat),
  ].slice(0, n);
}

export function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
}

/** Sampul ilustratif (gradien kategori + ikon) — pengganti foto. */
export function BlogCover({
  post,
  size = "md",
  className,
}: {
  post: BlogPost;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const cat = CATEGORIES[categoryOf(post)];
  const Icon = cat.icon;
  return (
    <div
      className={cn(
        "relative overflow-hidden bg-gradient-to-br",
        cat.cover,
        size === "lg" ? "aspect-[16/9]" : "aspect-[16/10]",
        className,
      )}
      aria-hidden
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(255,255,255,0.28),transparent_55%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.07)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.07)_1px,transparent_1px)] bg-[size:32px_32px]" />
      <Icon
        className={cn(
          "absolute text-white/20",
          size === "sm"
            ? "-bottom-4 -right-4 h-28 w-28"
            : "-bottom-8 -right-6 h-56 w-56",
        )}
        strokeWidth={1.25}
      />
      <div
        className={cn(
          "absolute left-0 top-0 flex items-center gap-2 text-white",
          size === "sm" ? "p-4" : "p-6",
        )}
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20 backdrop-blur">
          <Icon className="h-4 w-4" />
        </span>
        <span className="text-xs font-semibold uppercase tracking-wider text-white/90">
          {cat.label}
        </span>
      </div>
    </div>
  );
}
