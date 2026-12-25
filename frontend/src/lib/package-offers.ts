import { packageGroupOf, shortPackageName } from "@/lib/package-groups";

type PackageItem = {
  id: string;
  name: string;
  item_type: string;
  price: number;
  price_unit?: string;
  metadata?: { group?: string; points?: unknown } | null;
};

export type PackageResource = {
  id: string;
  name: string;
  items?: PackageItem[] | null;
  /** Foto per kategori paket, kuncinya nama kategori huruf besar. */
  metadata?: { group_images?: Record<string, string> } | null;
};

export type PackageRoom = {
  id: string;
  name: string;
  from: number;
  packages: { id: string; name: string; detail: string; points: string[]; price: number; priceUnit?: string }[];
};

/** `key`: nama kategori persis seperti tersimpan (huruf besar). */
export type PackageGroup = { key: string; name: string; rooms: PackageRoom[] };

const KEEP_UPPER = new Set(["ID", "WI", "VIP", "VVIP", "PS4", "PS5", "HD", "AC"]);

/** "PET & OWNER" → "Pet & Owner". Nama yang sudah campuran huruf dibiarkan. */
export function readableName(name: string): string {
  const text = name.trim();
  if (text !== text.toUpperCase()) return text;
  return text.replace(/[A-Z][A-Z0-9]*/g, (word) =>
    KEEP_UPPER.has(word) ? word : word[0] + word.slice(1).toLowerCase(),
  );
}

/** "SIGNATURE (20 MENIT)" → nama "Signature", keterangan "20 menit". */
function splitDetail(name: string): { name: string; detail: string } {
  const match = name.trim().match(/^(.+?)\s*\(([^()]+)\)$/);
  if (!match) return { name: readableName(name), detail: "" };
  const detail = match[2].trim();
  return { name: readableName(match[1]), detail: detail === detail.toUpperCase() ? detail.toLowerCase() : detail };
}

/** Isi paket seperti yang ditulis pemilik (metadata.points). */
export function packagePoints(item?: { metadata?: { points?: unknown } | null } | null): string[] {
  const raw = item?.metadata?.points;
  return Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string" && p.trim() !== "") : [];
}

/** Isi paket untuk customer, tanpa yang sudah tertulis di nama/keterangannya. */
function pointsOf(item: PackageItem): string[] {
  const plain = (text: string) => text.toLowerCase().replace(/\./g, "");
  const title = ` ${plain(item.name).replace(/[()]/g, " ")} `;
  return packagePoints(item).filter((p) => !title.includes(` ${plain(p.trim())} `));
}

/**
 * Susun paket semua ruang per kategori, lalu per ruang (termurah dulu). Paket
 * tanpa kategori memakai nama ruangnya sebagai kategori.
 */
export function packageGroupsOf(resources: PackageResource[]): { groups: PackageGroup[]; withoutPackages: string[] } {
  const groups = new Map<string, PackageRoom[]>();
  const withoutPackages: string[] = [];

  for (const resource of resources) {
    const mains = (resource.items ?? []).filter((i) => i.item_type === "main_option" || i.item_type === "main");
    if (!mains.length) withoutPackages.push(resource.id);
    for (const item of mains) {
      const key = packageGroupOf(item) || resource.name.trim().toUpperCase();
      const rooms = groups.get(key) ?? [];
      groups.set(key, rooms);
      let room = rooms.find((r) => r.id === resource.id);
      if (!room) {
        room = { id: resource.id, name: readableName(resource.name), from: item.price, packages: [] };
        rooms.push(room);
      }
      room.from = Math.min(room.from, item.price);
      room.packages.push({ id: item.id, ...splitDetail(shortPackageName(item)), points: pointsOf(item), price: item.price, priceUnit: item.price_unit });
    }
  }

  return {
    groups: [...groups].map(([key, rooms]) => ({ key, name: readableName(key), rooms: rooms.sort((a, b) => a.from - b.from) })),
    withoutPackages,
  };
}
