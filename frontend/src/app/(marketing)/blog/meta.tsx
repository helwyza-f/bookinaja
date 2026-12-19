// Metadata tampilan blog (kategori, sampul ilustratif, artikel terkait) -
// dipisah dari posts.ts supaya konten artikel tetap murni data.
import {
  Camera,
  CalendarCheck,
  Coffee,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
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
  "cara-kerja-qris-otomatis-bookinaja": "kasir",
  "cara-tutup-shift-kasir": "kasir",
  "booking-kasir-atau-keduanya": "operasional",
  "cara-membuat-link-booking-online": "operasional",
  "cara-mengurangi-no-show-pelanggan": "operasional",
  "sistem-reservasi-salon-barbershop": "operasional",
  "majoo-vs-bookinaja": "kasir",
  "aplikasi-kasir-terbaik-umkm": "kasir",
  "alternatif-moka-pos": "kasir",
  "aplikasi-booking-lapangan-futsal-badminton": "studio",
  "aplikasi-rental-ps-playstation": "studio",
  "aplikasi-kasir-gratis-vs-berbayar": "kasir",
  "aplikasi-booking-online-gratis": "operasional",
  "aplikasi-rental-kamera": "studio",
  "sistem-booking-ruang-meeting": "operasional",
  "aplikasi-kasir-barbershop": "kasir",
  "cara-promosi-bisnis-rental-di-instagram": "operasional",
  "aplikasi-booking-billiard": "studio",
  "aplikasi-booking-karaoke": "studio",
  "cara-buka-coffee-shop-kecil": "fnb",
  "cara-mengelola-dp-booking": "operasional",
  "aplikasi-booking-gym-personal-trainer": "operasional",
  "cara-meningkatkan-omzet-cafe-dengan-qr-order": "fnb",
  "aplikasi-kasir-hp-android": "kasir",
  "aplikasi-kasir-toko-sembako": "kasir",
  "aplikasi-kasir-warung-makan": "fnb",
  "aplikasi-stok-barang-toko": "kasir",
  "aplikasi-pembukuan-usaha-kecil": "kasir",
  "aplikasi-booking-lapangan-padel": "studio",
  "aplikasi-kasir-vs-excel": "kasir",
  "aplikasi-kasir-restoran": "fnb",
  "aplikasi-booking-cuci-mobil": "operasional",
  "aplikasi-booking-spa-pijat": "operasional",
  "aplikasi-booking-les-kursus": "operasional",
  "aplikasi-kasir-toko-kue-bakery": "kasir",
  "cara-membuat-laporan-keuangan-cafe": "fnb",
  "aplikasi-booking-mini-soccer": "studio",
  "harga-aplikasi-kasir": "kasir",
  "modal-usaha-self-photo-studio": "studio",
};

// Foto sampul (Unsplash License, hotlink images.unsplash.com) + kredit.
const PHOTO_BY_SLUG: Record<string, [string, string]> = {
  "cara-kelola-booking-studio-foto": ["1586232702178-f044c5f4d4b7", "George Pagan III"],
  "cara-memilih-aplikasi-kasir-cafe": ["1778790624232-b10fec62de1b", "SpotOn"],
  "booking-kasir-atau-keduanya": ["1790614108104-337c880ec536", "Vagaro"],
  "aplikasi-booking-studio-foto": ["1471341971476-ae15ff5dd4ea", "Alexander Dummer"],
  "cara-membuat-link-booking-online": ["1724862936518-ae7fcfc052c1", "Berke Citak"],
  "cara-mengurangi-no-show-pelanggan": ["1435527173128-983b87201f4d", "Eric Rothermel"],
  "cara-mencegah-double-booking": ["1793929590042-06dbc8fdda46", "Thomas Rodriguez"],
  "cara-menghitung-hpp-menu-cafe": ["1507915135761-41a0a222c709", "Brooke Cagle"],
  "cara-terima-pembayaran-qris-umkm": ["1595079676339-1534801ad6cf", "Markus Winkler"],
  "cara-tutup-shift-kasir": ["1780037190608-1d871be1fe41", "Allen Y"],
  "program-loyalti-kartu-stempel": ["1789898932506-0833689d0797", "Muhammed Fardeen Finos"],
  "cara-menentukan-harga-sewa-per-jam": ["1609941699682-8188acb757df", "Unsplash"],
  "sistem-reservasi-salon-barbershop": ["1781455793310-8427c96454c7", "Barney Goodman"],
  "majoo-vs-bookinaja": ["1556741533-974f8e62a92d", "Unsplash"],
  "aplikasi-kasir-terbaik-umkm": ["1556740758-90de374c12ad", "Unsplash"],
  "alternatif-moka-pos": ["1647427017067-8f33ccbae493", "Unsplash"],
  "aplikasi-booking-lapangan-futsal-badminton": ["1587384474964-3a06ce1ce699", "Unsplash"],
  "aplikasi-rental-ps-playstation": ["1509198397868-475647b2a1e5", "Unsplash"],
  "aplikasi-kasir-gratis-vs-berbayar": ["1556745750-68295fefafc5", "Unsplash"],
  "aplikasi-booking-online-gratis": ["1501504905252-473c47e087f8", "Unsplash"],
  "aplikasi-rental-kamera": ["1516035069371-29a1b244cc32", "Unsplash"],
  "sistem-booking-ruang-meeting": ["1542744173-8e7e53415bb0", "Unsplash"],
  "aplikasi-kasir-barbershop": ["1585747860715-2ba37e788b70", "Unsplash"],
  "cara-promosi-bisnis-rental-di-instagram": ["1611262588024-d12430b98920", "Unsplash"],
  "aplikasi-booking-billiard": ["1575553939928-d03b21323afe", "Unsplash"],
  "aplikasi-booking-karaoke": ["1507676184212-d03ab07a01bf", "Unsplash"],
  "cara-buka-coffee-shop-kecil": ["1598959652545-c0230cdbb01f", "Unsplash"],
  "cara-mengelola-dp-booking": ["1531058240690-006c446962d8", "Unsplash"],
  "aplikasi-booking-gym-personal-trainer": ["1534438327276-14e5300c3a48", "Unsplash"],
  "cara-meningkatkan-omzet-cafe-dengan-qr-order": ["1556742393-d75f468bfcb0", "Unsplash"],
  "aplikasi-kasir-hp-android": ["1556742521-9713bf272865", "Unsplash"],
  "aplikasi-kasir-toko-sembako": ["1604719312566-8912e9227c6a", "Unsplash"],
  "aplikasi-kasir-warung-makan": ["1770529932989-5b14015f5812", "Unsplash"],
  "aplikasi-stok-barang-toko": ["1553413077-190dd305871c", "Unsplash"],
  "aplikasi-pembukuan-usaha-kecil": ["1460925895917-afdab827c52f", "Unsplash"],
  "aplikasi-booking-lapangan-padel": ["1646649853703-7645147474ba", "Unsplash"],
  "aplikasi-kasir-vs-excel": ["1529078155058-5d716f45d604", "Unsplash"],
  "aplikasi-kasir-restoran": ["1620131810504-79cc8cb61a70", "Unsplash"],
  "cara-kerja-qris-otomatis-bookinaja": ["1705544363579-2116d47ddceb", "Unsplash"],
  "aplikasi-booking-cuci-mobil": ["1607860108855-64acf2078ed9", "Unsplash"],
  "aplikasi-booking-spa-pijat": ["1544161515-4ab6ce6db874", "Unsplash"],
  "aplikasi-booking-les-kursus": ["1509062522246-3755977927d7", "Unsplash"],
  "aplikasi-kasir-toko-kue-bakery": ["1568254183919-78a4f43a2877", "Unsplash"],
  "cara-membuat-laporan-keuangan-cafe": ["1707157284454-553ef0a4ed0d", "Unsplash"],
  "aplikasi-booking-mini-soccer": ["1600529533273-938db2591dc4", "Unsplash"],
  "harga-aplikasi-kasir": ["1556742393-d75f468bfcb0", "Unsplash"],
  "modal-usaha-self-photo-studio": ["1586232702178-f044c5f4d4b7", "George Pagan III"],
};

export function photoOf(post: BlogPost, width = 1200) {
  const p = PHOTO_BY_SLUG[post.slug];
  if (!p) return null;
  return {
    src: `https://images.unsplash.com/photo-${p[0]}?auto=format&fit=crop&w=${width}&q=75`,
    credit: p[1],
  };
}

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

/** Sampul ilustratif (gradien kategori + ikon) - pengganti foto. */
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
  const photo = photoOf(post, size === "sm" ? 640 : 1400);
  if (photo) {
    return (
      <div
        className={cn(
          "relative overflow-hidden bg-slate-200 dark:bg-slate-800",
          size === "lg" ? "aspect-[16/9]" : "aspect-[16/10]",
          className,
        )}
      >
        <Image
          src={photo.src}
          alt=""
          fill
          unoptimized
          priority={size === "lg"}
          sizes={size === "sm" ? "(min-width:1024px) 33vw, 100vw" : "100vw"}
          className="object-cover"
        />
      </div>
    );
  }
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
