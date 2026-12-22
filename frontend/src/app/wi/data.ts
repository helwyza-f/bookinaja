import { getTenantUrl } from "@/lib/tenant";

// Demo untuk calon pelanggan Warna Indonesia: alur "jenis foto → paket →
// cabang" seperti situs mereka, lalu masuk ke booking tenant demo wi-*.
// Isi paket & harga coret dari warnaindonesiaphoto.com (lihat
// docs/data-paket-warna-indonesia.md); harga jual dibaca dari tenant demo
// supaya selalu sama dengan halaman booking.

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

// Tenant demo hanya ada di staging, jadi halaman ini ditutup di tempat lain
// (termasuk produksi) kecuali saat development.
export const DEMO_ENABLED =
  process.env.NODE_ENV === "development" ||
  process.env.NEXT_PUBLIC_ROOT_DOMAIN === "dev.bookinaja.com";

export const BRANCHES = [
  { slug: "wi-colombo", name: "Colombo", address: "Jl. Colombo, Ruko Tamara Kav. 2 & 3, Sleman" },
  { slug: "wi-kadipiro", name: "Kadipiro", address: "Jl. Wates Km. 2, Kadipiro No. 253, Ngestiharjo" },
  { slug: "wi-jcm", name: "Jogja City Mall", address: "Jogja City Mall, Lantai LG" },
] as const;

const ESSENTIAL = ["1 pose", "1 background", "1 foto diedit", "1 cetak 20x25"];
const SIGNATURE = (bg: number) => [
  "20 menit", `${bg} background`, "5 foto diedit", "3 cetak 20x25", "2 photo strip", "1 gift video",
];
const COMPLETE = (bg: number) => [
  "30 menit", `${bg} background`, "10 foto diedit", "Semua file", "6 cetak 20x25", "4 photo strip", "2 gift video",
];

type Pack = {
  label: string;
  /** Nama persis item di tenant demo. */
  item: string;
  /** Harga coret (rupiah). */
  normal?: number;
  points: string[];
};
type Section = {
  title?: string;
  note?: string;
  /** Batasi ke ruang bernama ini (harga beda per tipe studio). */
  room?: string;
  packs: Pack[];
};
export type Category = {
  slug: string;
  name: string;
  group: "Photo Studio Package" | "Self Photo Package" | "Wedding Package" | "Others";
  icon: string;
  people?: string;
  sections?: Section[];
  /** Layanan tanpa booking online di demo: daftar harga saja. */
  priceList?: { name: string; detail: string; price: string }[];
};

const tiers = (prefix: string, normal: [number, number, number], bg: [number, number]): Pack[] => [
  { label: "Essential", item: `${prefix} - ESSENTIAL (1 POSE)`, normal: normal[0] * 1000, points: ESSENTIAL },
  { label: "Signature", item: `${prefix} - SIGNATURE (20 MENIT)`, normal: normal[1] * 1000, points: SIGNATURE(bg[0]) },
  { label: "Complete", item: `${prefix} - COMPLETE (30 MENIT)`, normal: normal[2] * 1000, points: COMPLETE(bg[1]) },
];

const EXCLUSIVE = { title: "Studio Exclusive", note: "Waktu fleksibel sesuai ketersediaan studio.", room: "STUDIO EXCLUSIVE" };
const PREMIUM = { title: "Studio Premium", note: "Booking jam, tanpa antre.", room: "STUDIO PREMIUM" };

const byStudio = (prefix: string): Section[] => [
  { ...PREMIUM, packs: tiers(prefix, [247, 797, 1147], [2, 3]) },
  { ...EXCLUSIVE, packs: tiers(prefix, [197, 497, 697], [1, 2]) },
];

const graduation: Pack[] = [
  { label: "Bronze", item: "GRADUATION - BRONZE (1 POSE)", points: ["1 pose", "1 background"] },
  { label: "Silver", item: "GRADUATION - SILVER (5 POSE)", points: ["5 pose", "2 background"] },
  { label: "Gold", item: "GRADUATION - GOLD (10 POSE)", points: ["10 pose", "3 background"] },
];

const selfPhoto = (n: string): Pack => ({
  label: `${n} orang`,
  item: `STUDIO PRO ${n} ORANG`,
  points: ["1 background", "1 cetak (2 strip)", "File digital sesuai frame"],
});
const photobox = (strip: number, max: number): Pack => ({
  label: `${strip} strip`,
  item: `PHOTOBOX ${strip} STRIP`,
  points: ["Foto sepuasnya", `Maks. ${max} orang`, "File digital sesuai frame"],
});

export const CATEGORIES: Category[] = [
  { slug: "personal", name: "Personal Branding", group: "Photo Studio Package", icon: "user", people: "1 orang", sections: [{ packs: tiers("PERSONAL", [197, 497, 697], [1, 2]) }] },
  { slug: "couple", name: "Couple", group: "Photo Studio Package", icon: "couple", people: "2 orang", sections: byStudio("COUPLE") },
  {
    slug: "group", name: "Group", group: "Photo Studio Package", icon: "group", people: "10 orang, bisa tambah",
    sections: [
      ...byStudio("FAMILY / GROUP"),
      {
        title: "Studio Priority", note: "Paket paling lengkap, dengan album dan pigura.", room: "STUDIO PRIORITY",
        packs: [{ label: "Priority", item: "PRIORITY (20 POSE, MAKS 20 ORANG)", normal: 3500000, points: ["20 pose, maks. 20 orang", "3 background", "20 foto diedit", "Magazine album", "5 frame + cetak", "Semua file"] }],
      },
    ],
  },
  { slug: "graduation", name: "Graduation", group: "Photo Studio Package", icon: "graduation", people: "Maks. 11 orang", sections: [{ ...PREMIUM, packs: graduation }, { ...EXCLUSIVE, packs: graduation }] },
  { slug: "family", name: "Family", group: "Photo Studio Package", icon: "family", people: "10 orang, bisa tambah", sections: byStudio("FAMILY / GROUP") },
  { slug: "maternity", name: "Maternity", group: "Photo Studio Package", icon: "maternity", people: "Ibu, pasangan, dan anak", sections: [{ packs: tiers("MATERNITY", [247, 497, 697], [2, 3]) }] },
  { slug: "kids", name: "Kids", group: "Photo Studio Package", icon: "kids", sections: [{ packs: tiers("KIDS", [197, 497, 697], [1, 2]) }] },
  {
    slug: "photo-id", name: "Photo ID", group: "Photo Studio Package", icon: "id",
    sections: [
      {
        title: "Studio",
        packs: [
          { label: "Photo ID / Visa", item: "PAS FOTO / VISA", normal: 75000, points: ["1 orang", "4x foto", "1 file digital", "1 lembar cetak"] },
          { label: "Photo ID Couple", item: "PAS FOTO COUPLE", normal: 147000, points: ["2 orang dalam 1 frame", "4x foto", "1 file digital"] },
        ],
      },
      {
        title: "Jogja City Mall",
        packs: [
          { label: "Photo ID", item: "PHOTO ID", points: ["1 orang", "Ukuran 2x3, 3x4, 4x6, atau 5x5"] },
          { label: "Photo Visa", item: "PHOTO VISA", points: ["1 orang", "Ukuran sesuai negara tujuan"] },
          { label: "Photo Profile", item: "PHOTO PROFILE", points: ["1 orang", "Ukuran 2x3, 3x4, 4x6, atau 5x5"] },
        ],
      },
    ],
  },
  { slug: "ulang-tahun", name: "Ulang Tahun", group: "Photo Studio Package", icon: "birthday", people: "10 orang, bisa tambah", sections: [{ packs: tiers("ULANG TAHUN", [197, 497, 697], [1, 2]) }] },
  { slug: "pet", name: "Pet & Owner", group: "Photo Studio Package", icon: "pet", people: "Pet dan pemilik", sections: [{ packs: tiers("PET & OWNER", [247, 497, 647], [1, 3]) }] },
  {
    slug: "self-photo", name: "Self Photo", group: "Self Photo Package", icon: "camera",
    sections: [
      { title: "Self Photo Studio", packs: ["1", "2", "3", "4", "5", "6-10"].map(selfPhoto) },
      { title: "Photobox", packs: [photobox(2, 4), photobox(4, 4), photobox(6, 5)] },
    ],
  },
  {
    slug: "prewedding", name: "Prewedding", group: "Wedding Package", icon: "heart",
    priceList: [
      { name: "Studio Silver", detail: "1 jam, 2 look, 4 dekorasi", price: "Rp2,5 juta" },
      { name: "Studio Gold", detail: "3 jam, 4 look, 8 dekorasi", price: "Rp3 juta" },
      { name: "Outdoor, foto", detail: "10 jam, 4 look, 4 lokasi", price: "Rp5 juta" },
      { name: "Outdoor, foto dan sinematik", detail: "10 jam, 4 look, 4 lokasi", price: "Rp7 juta" },
    ],
  },
  {
    slug: "engagement", name: "Engagement", group: "Wedding Package", icon: "rings",
    priceList: [
      { name: "Foto", detail: "6 jam, 1 fotografer", price: "Rp4 juta" },
      { name: "Foto dan sinematik", detail: "6 jam, 1 fotografer, 1 videografer", price: "Rp6 juta" },
    ],
  },
  {
    slug: "wedding", name: "Wedding", group: "Wedding Package", icon: "rings",
    priceList: [
      { name: "Silver", detail: "10 jam", price: "Rp8 juta" },
      { name: "Gold", detail: "10 jam", price: "Rp11 juta" },
      { name: "Gold", detail: "16 jam", price: "Rp12 juta" },
      { name: "Wedding 2 hari", detail: "2 hari", price: "Rp18 juta" },
    ],
  },
  {
    slug: "photobooth", name: "Photobooth Acara", group: "Wedding Package", icon: "party",
    priceList: [
      { name: "Photobooth", detail: "2 jam, tambah 1 jam Rp1 juta", price: "Rp2 juta" },
      { name: "Guest Photobooth", detail: "Seharian", price: "Rp1 juta" },
    ],
  },
  {
    slug: "holiday", name: "Holiday", group: "Others", icon: "holiday",
    priceList: [
      { name: "Holiday 1 jam", detail: "1 jam", price: "Rp1,5 juta" },
      { name: "Holiday 3 jam", detail: "3 jam", price: "Rp2,5 juta" },
      { name: "Holiday 4 jam", detail: "4 jam", price: "Rp3,5 juta" },
    ],
  },
];

type ApiItem = { id: string; name: string; price: number; item_type: string };
type Room = { id: string; name: string; branch: string; items: ApiItem[] };

async function get<T>(path: string, slug: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { "X-Tenant-Slug": slug, Accept: "application/json" },
      cache: "no-store",
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function loadRooms(): Promise<Room[]> {
  const perBranch = await Promise.all(
    BRANCHES.map(async ({ slug }): Promise<(Room | null)[]> => {
      const list = await get<{ resources?: { id: string }[] }>("/public/resources", slug);
      return Promise.all(
        (list?.resources ?? []).map(async ({ id }) => {
          const room = await get<Omit<Room, "branch">>(`/public/resources/${id}`, slug);
          return room ? { id, name: room.name, items: room.items ?? [], branch: slug } : null;
        }),
      );
    }),
  );
  return perBranch.flat().filter((r): r is Room => r !== null);
}

export type PackOffer = {
  key: string;
  label: string;
  price: number;
  normal?: number;
  points: string[];
  /** slug cabang → link booking dengan paket ini sudah terpilih. */
  links: Record<string, string>;
};
export type SectionOffer = { title?: string; note?: string; packs: PackOffer[] };

export async function loadOffers(category: Category): Promise<SectionOffer[]> {
  const rooms = await loadRooms();
  return (category.sections ?? [])
    .map((section, s) => ({
      title: section.title,
      note: section.note,
      packs: section.packs.flatMap((pack): PackOffer[] => {
        const links: Record<string, string> = {};
        let price = 0;
        for (const room of rooms) {
          if (section.room && room.name !== section.room) continue;
          const item = room.items.find((i) => i.item_type === "main_option" && i.name === pack.item);
          if (!item) continue;
          price = item.price;
          links[room.branch] = getTenantUrl(room.branch, `/bookings/${room.id}`, { paket: item.id });
        }
        if (!price) return [];
        return [{ key: `${s}-${pack.item}`, label: pack.label, price, normal: pack.normal, points: pack.points, links }];
      }),
    }))
    .filter((section) => section.packs.length > 0);
}
