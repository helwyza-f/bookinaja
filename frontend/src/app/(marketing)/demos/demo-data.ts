import { bookinajaWaLink } from "@/lib/brand";
import { getCentralAdminAuthUrl, getTenantUrl } from "@/lib/tenant";

function demoSlug(sector: { demoUrl: string }): string {
  return new URL(sector.demoUrl).hostname.split(".")[0];
}

/** URL website tenant demo sesuai lingkungan (prod: <slug>.bookinaja.com,
 * staging: <slug>.dev.bookinaja.com), bukan selalu domain prod. */
export function demoSiteUrl(sector: { demoUrl: string }): string {
  return getTenantUrl(demoSlug(sector));
}

/** Host yang ditampilkan di kartu/mockup browser (tanpa https://). */
export function demoSiteHost(sector: { demoUrl: string }): string {
  return demoSiteUrl(sector).replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/** URL login dashboard demo tanpa password (tenant is_demo, pengaturan dikunci). */
export function demoAdminUrl(sector: { demoUrl: string }): string {
  const base = getCentralAdminAuthUrl({ tenantSlug: demoSlug(sector), next: "/admin/dashboard" });
  return `${base}${base.includes("?") ? "&" : "?"}demo=1`;
}

export type DemoSector = {
  slug: string;
  title: string;
  shortTitle: string;
  category: string;
  icon: "monitor" | "camera" | "trophy" | "briefcase" | "building";
  color: string;
  accent: string;
  previewUrl: string;
  demoUrl: string;
  scheduleUrl: string;
  description: string;
  hero: string;
  subhero: string;
  features: string[];
  customerSteps: string[];
  adminPanels: { label: string; value: string; helper: string }[];
  resources: {
    name: string;
    status: string;
    meta: string;
    tone: "blue" | "green" | "amber" | "rose";
  }[];
  payments: { label: string; amount: string; method: string }[];
  staff: { role: string; access: string }[];
  report: { label: string; value: string }[];
};

export const demoSectors: DemoSector[] = [
  {
    slug: "gaming-rental",
    title: "Gaming & Rental",
    shortTitle: "Gaming Rental",
    category: "gaming_hub",
    icon: "monitor",
    color: "from-blue-600 to-indigo-600",
    accent: "blue",
    previewUrl: "gaming-demo.bookinaja.com",
    demoUrl: "https://gaming-demo.bookinaja.com",
    scheduleUrl: bookinajaWaLink(
      "Halo Bookinaja, saya ingin jadwalkan demo dashboard untuk bisnis gaming atau rental.",
    ),
    description:
      "Untuk rental PS, PC, billiard, atau unit berbasis durasi yang butuh tagihan per sesi, DP, dan status unit real-time.",
    hero: "Rental gaming lebih rapi dari booking sampai durasi main.",
    subhero:
      "Pelanggan pilih paket dan jadwal dari website. Tim melihat unit aktif, sisa durasi, DP, pelunasan, dan aktivitas kasir dalam satu dashboard.",
    features: [
      "Tagihan per durasi",
      "DP dan pelunasan",
      "Pantau unit real-time",
      "Dashboard kasir dan owner",
    ],
    customerSteps: [
      "Pilih unit atau paket",
      "Tentukan durasi main",
      "Bayar DP",
      "Datang dan check-in",
    ],
    adminPanels: [
      { label: "Unit aktif", value: "18", helper: "PS, PC, dan VIP room" },
      { label: "Pendapatan hari ini", value: "Rp4,8 jt", helper: "DP + pelunasan" },
      { label: "Sesi berjalan", value: "12", helper: "terpantau real-time" },
    ],
    resources: [
      { name: "PS-01", status: "AKTIF", meta: "Rafi - 2j 15m", tone: "blue" },
      { name: "PS-02", status: "KOSONG", meta: "Siap dibooking", tone: "green" },
      { name: "PC-01", status: "DP", meta: "14:00 - Rp50rb", tone: "amber" },
      { name: "VIP", status: "DITAHAN", meta: "Maya - 30m", tone: "rose" },
    ],
    payments: [
      { label: "DP PS-03", amount: "Rp50.000", method: "QRIS" },
      { label: "Pelunasan PC-01", amount: "Rp85.000", method: "Tunai" },
      { label: "Paket VIP", amount: "Rp150.000", method: "Transfer" },
    ],
    staff: [
      { role: "Owner", access: "Lihat semua laporan dan koreksi transaksi" },
      { role: "Kasir", access: "Check-in, pembayaran, perpanjang sesi" },
      { role: "Operator", access: "Pantau unit dan bantu pelanggan" },
    ],
    report: [
      { label: "Jam paling ramai", value: "19.00-22.00" },
      { label: "Unit terlaris", value: "PS-01" },
      { label: "Metode favorit", value: "QRIS" },
    ],
  },
  {
    slug: "studio-creative",
    title: "Studio & Creative",
    shortTitle: "Studio Creative",
    category: "creative_space",
    icon: "camera",
    color: "from-fuchsia-600 to-pink-600",
    accent: "fuchsia",
    previewUrl: "studio-demo.bookinaja.com",
    demoUrl: "https://studio-demo.bookinaja.com",
    scheduleUrl: bookinajaWaLink(
      "Halo Bookinaja, saya ingin jadwalkan demo dashboard untuk studio atau creative space.",
    ),
    description:
      "Untuk studio foto, podcast room, kelas kreatif, atau creative space yang menjual jadwal, add-on, dan DP.",
    hero: "Booking studio, add-on alat, dan DP dalam satu alur.",
    subhero:
      "Pelanggan pilih ruangan, jam, dan add-on. Tim studio langsung melihat jadwal, alat yang disewa, status DP, dan agenda sesi hari itu.",
    features: ["Kalender studio", "Add-on sewa alat", "DP online", "Agenda produksi"],
    customerSteps: ["Pilih tipe studio", "Tambah lighting atau kamera", "Pilih jam kosong", "Bayar DP"],
    adminPanels: [
      { label: "Booking hari ini", value: "9", helper: "studio foto + podcast" },
      { label: "Add-on aktif", value: "14", helper: "lighting, backdrop, mic" },
      { label: "DP masuk", value: "Rp2,6 jt", helper: "otomatis tercatat" },
    ],
    resources: [
      { name: "Studio A", status: "SESI", meta: "Foto produk - 2 jam", tone: "blue" },
      { name: "Podcast", status: "KOSONG", meta: "Slot 15:00 siap", tone: "green" },
      { name: "Studio B", status: "DP", meta: "Prewedding - 16:30", tone: "amber" },
      { name: "Makeup Room", status: "DITAHAN", meta: "Pelanggan VIP", tone: "rose" },
    ],
    payments: [
      { label: "DP Studio A", amount: "Rp300.000", method: "QRIS" },
      { label: "Add-on lighting", amount: "Rp125.000", method: "Transfer" },
      { label: "Pelunasan paket", amount: "Rp700.000", method: "Bank" },
    ],
    staff: [
      { role: "Koordinator studio", access: "Atur kalender, add-on, dan konfirmasi booking" },
      { role: "Fotografer", access: "Lihat agenda sesi dan catatan pelanggan" },
      { role: "Owner", access: "Pantau pendapatan, okupansi, dan performa paket" },
    ],
    report: [
      { label: "Paket terlaris", value: "Foto Produk" },
      { label: "Add-on favorit", value: "Lighting" },
      { label: "Slot ramai", value: "Akhir pekan" },
    ],
  },
  {
    slug: "sport-courts",
    title: "Sport & Courts",
    shortTitle: "Sport Courts",
    category: "sport_center",
    icon: "trophy",
    color: "from-emerald-600 to-teal-600",
    accent: "emerald",
    previewUrl: "sport-demo.bookinaja.com",
    demoUrl: "https://sport-demo.bookinaja.com",
    scheduleUrl: bookinajaWaLink(
      "Halo Bookinaja, saya ingin jadwalkan demo dashboard untuk lapangan atau venue olahraga.",
    ),
    description:
      "Untuk futsal, badminton, tenis, billiard, atau venue olahraga yang butuh slot lapangan dan pelunasan jelas.",
    hero: "Slot lapangan jelas, booking tidak tabrakan.",
    subhero:
      "Pelanggan memilih lapangan dan jam kosong. Tim venue melihat jadwal harian, DP, pelunasan, member, dan okupansi lapangan.",
    features: ["Grid jadwal lapangan", "DP dan pelunasan", "Member bulanan", "Okupansi venue"],
    customerSteps: ["Pilih lapangan", "Pilih jam main", "Bayar DP", "Check-in di venue"],
    adminPanels: [
      { label: "Lapangan terisi", value: "7/10", helper: "jadwal hari ini" },
      { label: "DP terkumpul", value: "Rp3,2 jt", helper: "booking terkonfirmasi" },
      { label: "Member aktif", value: "84", helper: "komunitas rutin" },
    ],
    resources: [
      { name: "Court A", status: "MAIN", meta: "Tim Alpha - 19:00", tone: "blue" },
      { name: "Court B", status: "KOSONG", meta: "Siap 20:00", tone: "green" },
      { name: "Court C", status: "DP", meta: "Badminton - 18:00", tone: "amber" },
      { name: "Court VIP", status: "DITAHAN", meta: "Turnamen", tone: "rose" },
    ],
    payments: [
      { label: "DP Court A", amount: "Rp100.000", method: "QRIS" },
      { label: "Pelunasan Court B", amount: "Rp250.000", method: "Tunai" },
      { label: "Perpanjangan member", amount: "Rp450.000", method: "Transfer" },
    ],
    staff: [
      { role: "Koordinator venue", access: "Kelola jadwal dan konfirmasi DP" },
      { role: "Meja depan", access: "Check-in, pelunasan, dan ubah jadwal" },
      { role: "Owner", access: "Lihat okupansi, pendapatan, dan member" },
    ],
    report: [
      { label: "Jam ramai", value: "18.00-21.00" },
      { label: "Court favorit", value: "Court A" },
      { label: "Booking ulang", value: "61%" },
    ],
  },
  {
    slug: "office-space",
    title: "Office Space",
    shortTitle: "Office Space",
    category: "social_space",
    icon: "briefcase",
    color: "from-orange-600 to-amber-600",
    accent: "orange",
    previewUrl: "office-demo.bookinaja.com",
    demoUrl: "https://office-demo.bookinaja.com",
    scheduleUrl: bookinajaWaLink(
      "Halo Bookinaja, saya ingin jadwalkan demo dashboard untuk office space atau meeting room.",
    ),
    description:
      "Untuk meeting room, coworking, private office, atau event space yang menjual ruangan per jam atau harian.",
    hero: "Ruang meeting dan coworking bisa dipesan tanpa bolak-balik chat.",
    subhero:
      "Pelanggan memilih ruangan dan fasilitas. Tim melihat jadwal ruang, add-on fasilitas, invoice, check-in, dan pemakaian harian.",
    features: ["Booking ruangan", "Fasilitas add-on", "Check-in QR", "Laporan pemakaian"],
    customerSteps: ["Pilih ruangan", "Pilih tanggal dan durasi", "Tambah fasilitas", "Konfirmasi booking"],
    adminPanels: [
      { label: "Ruang terpakai", value: "11", helper: "meeting + private room" },
      { label: "Booking korporat", value: "5", helper: "hari ini" },
      { label: "Pendapatan", value: "Rp6,1 jt", helper: "room + fasilitas" },
    ],
    resources: [
      { name: "Room 01", status: "MEETING", meta: "PT Nusantara - 2 jam", tone: "blue" },
      { name: "Hot Desk", status: "KOSONG", meta: "12 kursi siap", tone: "green" },
      { name: "Event Hall", status: "DP", meta: "Workshop - Jumat", tone: "amber" },
      { name: "Boardroom", status: "DITAHAN", meta: "Pelanggan korporat", tone: "rose" },
    ],
    payments: [
      { label: "DP Boardroom", amount: "Rp500.000", method: "Transfer" },
      { label: "Hot desk harian", amount: "Rp120.000", method: "QRIS" },
      { label: "Add-on projector", amount: "Rp75.000", method: "Invoice" },
    ],
    staff: [
      { role: "Front office", access: "Check-in, fasilitas, dan jadwal ruang" },
      { role: "Keuangan", access: "Invoice, DP, dan pelunasan korporat" },
      { role: "Owner", access: "Pantau okupansi dan pendapatan ruang" },
    ],
    report: [
      { label: "Room favorit", value: "Boardroom" },
      { label: "Durasi rata-rata", value: "3 jam" },
      { label: "Pelanggan korporat", value: "38%" },
    ],
  },
  {
    slug: "apartment-rental",
    title: "Sewa Apartemen & Kos",
    shortTitle: "Sewa Apartemen",
    category: "social_space",
    icon: "building",
    color: "from-teal-600 to-emerald-600",
    accent: "teal",
    previewUrl: "apartemen-demo.bookinaja.com",
    demoUrl: "https://apartemen-demo.bookinaja.com",
    scheduleUrl: bookinajaWaLink(
      "Halo Bookinaja, saya ingin jadwalkan demo dashboard untuk sewa apartemen atau kos.",
    ),
    description:
      "Untuk apartemen, kos, guest house, atau unit sewa yang dijual per jam, harian, bulanan, sampai tahunan.",
    hero: "Sewa unit per jam sampai tahunan, tanpa bentrok.",
    subhero:
      "Penyewa memilih unit, paket, dan tanggal masuk dari website. Sistem menolak tanggal yang bentrok, dan tim melihat unit terisi, DP, serta pelunasan di satu dashboard.",
    features: ["Paket jam, harian, bulanan, tahunan", "Cek bentrok sepanjang masa sewa", "DP dan pelunasan", "Status unit real-time"],
    customerSteps: ["Pilih unit", "Pilih paket dan tanggal masuk", "Bayar DP", "Check-in"],
    adminPanels: [
      { label: "Unit terisi", value: "9/12", helper: "studio, 1BR, 2BR" },
      { label: "Sewa bulanan aktif", value: "6", helper: "jatuh tempo terpantau" },
      { label: "Pendapatan bulan ini", value: "Rp42 jt", helper: "sewa + transit" },
    ],
    resources: [
      { name: "Studio 1A", status: "TRANSIT", meta: "Check-out 18:00", tone: "blue" },
      { name: "Studio 1B", status: "KOSONG", meta: "Siap disewa", tone: "green" },
      { name: "1 Bedroom 3B", status: "DP", meta: "Bulanan - masuk Senin", tone: "amber" },
      { name: "2 Bedroom 5C", status: "TERISI", meta: "Tahunan s/d Des 2027", tone: "rose" },
    ],
    payments: [
      { label: "DP sewa bulanan", amount: "Rp2.000.000", method: "Transfer" },
      { label: "Transit 3 jam", amount: "Rp225.000", method: "QRIS" },
      { label: "Pelunasan harian", amount: "Rp350.000", method: "Tunai" },
    ],
    staff: [
      { role: "Front office", access: "Check-in, jadwal unit, dan pelunasan" },
      { role: "Keuangan", access: "DP, pelunasan, dan laporan sewa" },
      { role: "Owner", access: "Pantau okupansi dan pendapatan unit" },
    ],
    report: [
      { label: "Okupansi", value: "75%" },
      { label: "Paket favorit", value: "Bulanan" },
      { label: "Sewa diperpanjang", value: "58%" },
    ],
  },
];

export function getDemoSector(slug: string) {
  return demoSectors.find((sector) => sector.slug === slug);
}
