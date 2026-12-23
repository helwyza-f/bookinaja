// Landing contoh untuk Warna Indonesia: alur "jenis foto → paket → cabang"
// seperti situs mereka. Halamannya hanya ada di staging (domain asli milik
// mereka), tetapi ruang, harga, dan booking memakai tenant wi-* PRODUKSI milik
// akun owner Warna Indonesia, jadi booking masuk ke dashboard mereka.
// Isi paket & harga coret dari warnaindonesiaphoto.com (lihat
// docs/data-paket-warna-indonesia.md); harga jual dibaca dari tenant.
const API_BASE = "https://api.bookinaja.com/api/v1";

/** Halaman tenant produksi, bukan getTenantUrl (itu mengarah ke staging). */
export const branchUrl = (slug: string, path = "/", params?: Record<string, string>) =>
  `https://${slug}.bookinaja.com${path}${params ? `?${new URLSearchParams(params)}` : ""}`;

/** Foto stok (Unsplash), bukan foto milik Warna Indonesia. */
export const photo = (id: string, w: number, h: number) =>
  `https://images.unsplash.com/photo-${id}?w=${w}&h=${h}&fit=crop&q=75&auto=format`;

export const COVERS: Record<string, string> = {
  personal: "1488426862026-3ee34a7d66df", couple: "1516589178581-6cd7833ae3b2", group: "1529156069898-49953e39b3ac",
  graduation: "1541339907198-e08756dedf3f", family: "1609220136736-443140cffec6", maternity: "1493894473891-10fc1e5dbd22",
  kids: "1503454537195-1dcabb73ffb9", "photo-id": "1507003211169-0a1dd7228f2d", "ulang-tahun": "1530103862676-de8c9debad1d",
  pet: "1587300003388-59208cc962cb", lebaran: "1511895426328-dc8714191300", "self-photo": "1471341971476-ae15ff5dd4ea",
  prewedding: "1604017011826-d3b4c23f8914", engagement: "1515934751635-c81c6bc9a2d8", wedding: "1583939003579-730e3918a45a",
  honeymoon: "1537633552985-df8429e8048b", photobooth: "1527529482837-4698179dc6ce", holiday: "1452587925148-ce544e77e70d",
  gaun: "1519741497674-611481863552", mua: "1531746020798-e6953c6e8e04", frame: "1513519245088-0e12902e5a38",
};

// Landing ini hanya untuk staging, jadi ditutup di tempat lain
// (termasuk produksi) kecuali saat development.
export const DEMO_ENABLED =
  process.env.NODE_ENV === "development" ||
  process.env.NEXT_PUBLIC_ROOT_DOMAIN === "dev.bookinaja.com";

export const OFFICIAL = "https://warnaindonesiaphoto.com";

export const BRANCHES = [
  { slug: "wi-colombo", name: "Colombo", address: "Jl. Colombo, Ruko Tamara Kav. 2 & 3, Sleman", photo: "1586023492125-27b2c045efd7", types: ["Studio Exclusive", "Photobooth", "Foto acara"] },
  { slug: "wi-kadipiro", name: "Kadipiro", address: "Jl. Wates Km. 2, Kadipiro No. 253, Ngestiharjo", photo: "1513694203232-719a280e022f", types: ["Studio Premium", "Studio Priority"] },
  { slug: "wi-jcm", name: "Jogja City Mall", address: "Jogja City Mall, Lantai LG", photo: "1555041469-a586c61ea9bc", types: ["Self Photo", "Photobox"] },
  { slug: "wi-sangaji", name: "AM Sangaji", address: "Jl. AM Sangaji, Cokrodiningratan, Jetis", photo: "1618221195710-dd6b41faaea6", types: ["Studio Exclusive", "Studio Premium", "Studio Priority"] },
  { slug: "wi-solo", name: "Solo", address: "Jl. Wora Wari No. 5, Mangkubumen, Surakarta", photo: "1616486338812-3dadae4b4ace", types: ["Studio Exclusive", "Studio Premium", "Studio Priority"] },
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
  /** Nama persis item di tenant. */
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
  /** Tim datang ke lokasi pelanggan: tidak perlu memilih cabang. */
  onsite?: boolean;
  packs: Pack[];
};
export type Category = {
  slug: string;
  name: string;
  group: "Photo Studio Package" | "Self Photo Package" | "Wedding Package" | "Others";
  people?: string;
  sections?: Section[];
  /** Layanan tanpa booking sendiri: daftar harga saja. */
  priceList?: { name: string; detail: string; price: string }[];
  /** Catatan di bawah daftar harga. */
  priceNote?: string;
  /** Tombol lanjutan di halaman daftar harga. */
  priceCta?: { label: string; href: string };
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

const ADD_ON_NOTE = "Bisa ditambahkan saat memilih paket foto studio.";
const ADD_ON_CTA = { label: "Pilih paket foto studio", href: "/wi#paket" };

const PREWEDDING: Section[] = [
  {
    title: "Di studio",
    packs: [
      { label: "Silver", item: "PREWEDDING STUDIO - SILVER (1 JAM)", points: ["1 jam", "2 look", "4 dekorasi"] },
      { label: "Gold", item: "PREWEDDING STUDIO - GOLD (3 JAM)", points: ["3 jam", "4 look", "8 dekorasi"] },
    ],
  },
  {
    title: "Outdoor", note: "Tim datang ke lokasi pilihan kamu. Luar Jogja kena biaya transport.", onsite: true,
    packs: [
      { label: "Foto", item: "PREWEDDING OUTDOOR - FOTO", points: ["10 jam", "4 look", "4 lokasi"] },
      { label: "Foto dan sinematik", item: "PREWEDDING OUTDOOR - FOTO + SINEMATIK", points: ["10 jam", "4 look", "4 lokasi", "Video sinematik"] },
    ],
  },
];

export const CATEGORIES: Category[] = [
  { slug: "personal", name: "Branding Personal", group: "Photo Studio Package", people: "1 orang", sections: [{ packs: tiers("PERSONAL", [197, 497, 697], [1, 2]) }] },
  { slug: "couple", name: "Couple", group: "Photo Studio Package", people: "2 orang", sections: byStudio("COUPLE") },
  {
    slug: "group", name: "Group", group: "Photo Studio Package", people: "10 orang, bisa tambah",
    sections: [
      ...byStudio("FAMILY / GROUP"),
      {
        title: "Studio Priority", note: "Paket paling lengkap, dengan album dan pigura.", room: "STUDIO PRIORITY",
        packs: [{ label: "Priority", item: "PRIORITY (20 POSE, MAKS 20 ORANG)", normal: 3500000, points: ["20 pose, maks. 20 orang", "3 background", "20 foto diedit", "Magazine album", "5 frame + cetak", "Semua file"] }],
      },
    ],
  },
  { slug: "graduation", name: "Graduation", group: "Photo Studio Package", people: "Maks. 11 orang", sections: [{ ...PREMIUM, packs: graduation }, { ...EXCLUSIVE, packs: graduation }] },
  { slug: "family", name: "Family", group: "Photo Studio Package", people: "10 orang, bisa tambah", sections: byStudio("FAMILY / GROUP") },
  { slug: "maternity", name: "Maternity", group: "Photo Studio Package", people: "Ibu, pasangan, dan anak", sections: [{ packs: tiers("MATERNITY", [247, 497, 697], [2, 3]) }] },
  { slug: "kids", name: "Kids", group: "Photo Studio Package", sections: [{ packs: tiers("KIDS", [197, 497, 697], [1, 2]) }] },
  {
    slug: "photo-id", name: "Photo ID", group: "Photo Studio Package",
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
  { slug: "ulang-tahun", name: "Ulang Tahun", group: "Photo Studio Package", people: "10 orang, bisa tambah", sections: [{ packs: tiers("ULANG TAHUN", [197, 497, 697], [1, 2]) }] },
  { slug: "pet", name: "Pet & Owner", group: "Photo Studio Package", people: "Pet dan pemilik", sections: [{ packs: tiers("PET & OWNER", [247, 497, 647], [1, 3]) }] },
  {
    slug: "lebaran", name: "Lebaran Package", group: "Photo Studio Package",
    priceList: [
      { name: "Exclusive Essential", detail: "Studio Exclusive", price: "Rp197.000" },
      { name: "Exclusive Signature", detail: "Studio Exclusive", price: "Rp897.000" },
      { name: "Exclusive Complete", detail: "Studio Exclusive", price: "Rp1.197.000" },
      { name: "Premium Essential", detail: "Studio Premium", price: "Rp2.650.000" },
      { name: "Premium Signature", detail: "Studio Premium", price: "Rp3.550.000" },
      { name: "Premium Complete", detail: "Studio Premium", price: "Rp4.550.000" },
    ],
    priceNote: "Paket musiman, booking dibuka menjelang Lebaran.",
    priceCta: { label: "Lihat paket Family", href: "/wi/family" },
  },
  {
    slug: "self-photo", name: "Self Photo", group: "Self Photo Package",
    sections: [
      { title: "Self Photo Studio", packs: ["1", "2", "3", "4", "5", "6-10"].map(selfPhoto) },
      { title: "Photobox", packs: [photobox(2, 4), photobox(4, 4), photobox(6, 5)] },
    ],
  },
  { slug: "prewedding", name: "Prewedding", group: "Wedding Package", sections: PREWEDDING },
  {
    slug: "engagement", name: "Engagement", group: "Wedding Package",
    priceCta: { label: "Lihat paket Prewedding", href: "/wi/prewedding" },
    priceList: [
      { name: "Foto", detail: "6 jam, 1 fotografer", price: "Rp4.000.000" },
      { name: "Foto dan sinematik", detail: "6 jam, 1 fotografer, 1 videografer", price: "Rp6.000.000" },
    ],
  },
  {
    slug: "wedding", name: "Wedding", group: "Wedding Package",
    priceCta: { label: "Lihat paket Prewedding", href: "/wi/prewedding" },
    priceList: [
      { name: "Silver", detail: "10 jam", price: "Rp8.000.000" },
      { name: "Gold", detail: "10 jam", price: "Rp11.000.000" },
      { name: "Gold", detail: "16 jam", price: "Rp12.000.000" },
      { name: "Wedding 2 hari", detail: "2 hari", price: "Rp18.000.000" },
    ],
  },
  { slug: "honeymoon", name: "Honeymoon", group: "Wedding Package", sections: PREWEDDING },
  {
    slug: "photobooth", name: "Photobooth your event", group: "Wedding Package",
    sections: [
      {
        note: "Booth dan tim datang ke lokasi acara kamu.", onsite: true,
        packs: [
          { label: "Photobooth 2 jam", item: "PHOTOBOOTH 2 JAM", points: ["2 jam di lokasi acara"] },
          { label: "Photobooth 3 jam", item: "PHOTOBOOTH 3 JAM", points: ["3 jam di lokasi acara"] },
          { label: "Photobooth 4 jam", item: "PHOTOBOOTH 4 JAM", points: ["4 jam di lokasi acara"] },
          { label: "Guest Photobooth", item: "GUEST PHOTOBOOTH (SEHARIAN)", points: ["Seharian"] },
        ],
      },
    ],
  },
  {
    slug: "holiday", name: "Holiday", group: "Others",
    sections: [
      {
        note: "Tim menemani foto di lokasi liburan kamu.", onsite: true,
        packs: [
          { label: "1 jam", item: "HOLIDAY 1 JAM", points: ["1 jam"] },
          { label: "3 jam", item: "HOLIDAY 3 JAM", points: ["3 jam"] },
          { label: "4 jam", item: "HOLIDAY 4 JAM", points: ["4 jam"] },
        ],
      },
    ],
  },
  {
    slug: "gaun", name: "Gaun Jas & Kebaya", group: "Others",
    priceList: [
      { name: "Wardrobe", detail: "Pilihan baju di studio", price: "Rp250.000" },
      { name: "Gaun maternity", detail: "Untuk foto maternity", price: "Rp250.000" },
    ],
    priceNote: ADD_ON_NOTE,
    priceCta: ADD_ON_CTA,
  },
  {
    slug: "mua", name: "MUA", group: "Others",
    priceList: [{ name: "Makeup artist", detail: "Sebelum sesi foto", price: "Rp350.000" }],
    priceNote: ADD_ON_NOTE,
    priceCta: ADD_ON_CTA,
  },
  {
    slug: "frame", name: "Frame Print & others", group: "Others",
    priceList: [
      { name: "Cetak foto", detail: "Per foto", price: "Rp25.000" },
      { name: "Edit atau retouch", detail: "Per file", price: "Rp25.000" },
      { name: "Photobook", detail: "20 halaman", price: "Rp800.000" },
    ],
    priceNote: ADD_ON_NOTE,
    priceCta: ADD_ON_CTA,
  },
];

type ApiItem = { id: string; name: string; price: number; item_type: string };
type Room = { id: string; name: string; branch: string; items: ApiItem[] };

async function get<T>(path: string, slug: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { "X-Tenant-Slug": slug, Accept: "application/json" },
      next: { revalidate: 60 },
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
export type SectionOffer = { title?: string; note?: string; onsite?: boolean; packs: PackOffer[] };

export async function loadOffers(category: Category): Promise<SectionOffer[]> {
  return offersFrom(await loadRooms(), category);
}

/** Harga termurah per jenis foto, untuk "mulai Rp…" di halaman depan. */
export async function loadStartingPrices(): Promise<Record<string, number>> {
  const rooms = await loadRooms();
  return Object.fromEntries(
    CATEGORIES.flatMap((c) => {
      const prices = c.priceList
        ? c.priceList.map((p) => Number(p.price.replace(/\D/g, "")))
        : offersFrom(rooms, c).flatMap((s) => s.packs.map((p) => p.price));
      return prices.length ? [[c.slug, Math.min(...prices)]] : [];
    }),
  );
}

export const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;

function offersFrom(rooms: Room[], category: Category): SectionOffer[] {
  return (category.sections ?? [])
    .map((section, s) => ({
      title: section.title,
      note: section.note,
      onsite: section.onsite,
      packs: section.packs.flatMap((pack): PackOffer[] => {
        const links: Record<string, string> = {};
        let price = 0;
        for (const room of rooms) {
          if (section.room && room.name !== section.room) continue;
          const item = room.items.find((i) => i.item_type === "main_option" && i.name === pack.item);
          if (!item) continue;
          price = item.price;
          links[room.branch] = branchUrl(room.branch, `/bookings/${room.id}`, { paket: item.id });
        }
        if (!price) return [];
        return [{ key: `${s}-${pack.item}`, label: pack.label, price, normal: pack.normal, points: pack.points, links }];
      }),
    }))
    .filter((section) => section.packs.length > 0);
}
