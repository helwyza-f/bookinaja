// Kategori paket (opsional), disimpan di resource_items.metadata.group.
// Tenant yang tidak mengisinya tetap melihat daftar datar seperti biasa.

type GroupableItem = {
  name?: string;
  metadata?: { group?: string } | null;
};

export const UNGROUPED_LABEL = "LAINNYA";

export function packageGroupOf(item?: GroupableItem | null): string {
  const group = item?.metadata?.group;
  return typeof group === "string" ? group.trim().toUpperCase() : "";
}

/**
 * Nama kategori sesuai urutan paket; paket tanpa kategori masuk "LAINNYA" di
 * akhir. Kosong bila kategorinya kurang dari dua: pengelompokan tak berguna.
 */
export function packageGroupNames(items: GroupableItem[]): string[] {
  const names = new Set(items.map(packageGroupOf).filter(Boolean));
  if (names.size < 2) return [];
  if (items.some((item) => !packageGroupOf(item))) {
    names.delete(UNGROUPED_LABEL);
    names.add(UNGROUPED_LABEL);
  }
  return [...names];
}

export function itemsInGroup<T extends GroupableItem>(items: T[], group: string): T[] {
  return items.filter((item) => (packageGroupOf(item) || UNGROUPED_LABEL) === group);
}

/**
 * Nama tanpa awalan kategori ("COUPLE - ESSENTIAL" → "ESSENTIAL"), hanya untuk
 * tampilan di dalam kategorinya. Nama lengkap tetap dipakai di ringkasan & struk.
 */
export function shortPackageName(item: GroupableItem): string {
  const name = String(item.name || "").trim();
  const group = packageGroupOf(item);
  if (!group || !name.toUpperCase().startsWith(group)) return name;
  const rest = name.slice(group.length).match(/^\s*[-–:|]\s*(.+)$/);
  return rest ? rest[1] : name;
}
