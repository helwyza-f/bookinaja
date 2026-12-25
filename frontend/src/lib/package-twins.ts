// Paket kembar: paket bernama & berkategori sama yang juga dijual di ruang lain
// (mis. "KIDS - ESSENTIAL" di Studio Exclusive dan Studio Premium).
// Paritas mobile: lib/models/package_twins.dart.
import api from "@/lib/api";
import { packageGroupOf } from "@/lib/package-groups";
import { packagePoints, readableName } from "@/lib/package-offers";

type TwinItem = {
  id: string;
  name: string;
  price: number;
  price_unit?: string;
  unit_duration?: number;
  is_default?: boolean;
  item_type?: string;
  metadata?: { group?: string; points?: string[] } | null;
};

type Room = {
  id: string;
  name: string;
  items?: TwinItem[] | null;
  metadata?: { group_images?: Record<string, string>; [key: string]: unknown } | null;
};

export type PackageTwin = { roomName: string; item: TwinItem };

const plain = (name: string) => name.trim().replace(/\s+/g, " ").toUpperCase();
const isMain = (item: TwinItem) => item.item_type === "main_option";

/** Ruang lain di bisnis yang sama, lengkap dengan paketnya. */
export async function fetchOtherRooms(resourceId: string): Promise<Room[]> {
  const res = await api.get("/resources-all");
  const rooms: Room[] = Array.isArray(res.data?.resources) ? res.data.resources : [];
  return rooms.filter((r) => r.id !== resourceId);
}

export function packageTwinsOf(rooms: Room[], item: TwinItem): PackageTwin[] {
  return rooms.flatMap((room) =>
    (room.items ?? [])
      .filter((i) => isMain(i) && plain(i.name) === plain(item.name) && packageGroupOf(i) === packageGroupOf(item))
      .map((i) => ({ roomName: readableName(room.name), item: i })),
  );
}

export const roomsWithGroup = (rooms: Room[], group: string) =>
  rooms.filter((r) => r.items?.some((i) => isMain(i) && packageGroupOf(i) === group));

export const samePoints = (a: TwinItem, b: TwinItem) =>
  packagePoints(a).join("\n") === packagePoints(b).join("\n");

/** "Studio Premium", "A dan B", "A, B, dan C" */
export function joinNames(names: string[]): string {
  const list = [...new Set(names)];
  if (list.length < 3) return list.join(" dan ");
  return `${list.slice(0, -1).join(", ")}, dan ${list[list.length - 1]}`;
}

/** Payload paket kembar: miliknya sendiri, ditimpa bagian yang disamakan. */
export function twinPayload(
  twin: TwinItem,
  saved: { name: string; price: number; price_unit: string; unit_duration: number; group: string; points: string[] },
  copy: { content: boolean; price: boolean },
) {
  const priced = copy.price ? saved : twin;
  return {
    name: copy.content ? saved.name : twin.name,
    price: priced.price,
    price_unit: priced.price_unit,
    unit_duration: priced.unit_duration,
    is_default: Boolean(twin.is_default),
    item_type: twin.item_type,
    // Batas jam/hari tidak dikirim: server mempertahankan milik paket itu.
    ...(copy.content ? { metadata: { group: saved.group, points: saved.points } } : {}),
  };
}
