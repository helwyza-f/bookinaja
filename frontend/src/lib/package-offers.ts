import { packageGroupOf, shortPackageName } from "@/lib/package-groups";

type PackageItem = {
  id: string;
  name: string;
  item_type: string;
  price: number;
  price_unit?: string;
  metadata?: { group?: string } | null;
};

export type PackageResource = { id: string; name: string; items?: PackageItem[] | null };

export type PackageOffer = {
  itemId: string;
  resourceId: string;
  resourceName: string;
  price: number;
  priceUnit?: string;
};

export type PackageGroup = { name: string; packages: { name: string; offers: PackageOffer[] }[] };

/**
 * Susun paket dari semua ruang jadi satu daftar per kategori. Paket bernama sama
 * di beberapa ruang digabung; paket tanpa kategori memakai nama ruangnya.
 */
export function packageOffers(resources: PackageResource[]): { groups: PackageGroup[]; withoutPackages: string[] } {
  const groups = new Map<string, Map<string, PackageOffer[]>>();
  const withoutPackages: string[] = [];

  for (const resource of resources) {
    const mains = (resource.items ?? []).filter((i) => i.item_type === "main_option" || i.item_type === "main");
    if (!mains.length) withoutPackages.push(resource.id);
    for (const item of mains) {
      const groupName = packageGroupOf(item) || resource.name.trim().toUpperCase();
      const packages = groups.get(groupName) ?? new Map<string, PackageOffer[]>();
      groups.set(groupName, packages);
      const name = shortPackageName(item);
      packages.set(name, [
        ...(packages.get(name) ?? []),
        { itemId: item.id, resourceId: resource.id, resourceName: resource.name, price: item.price, priceUnit: item.price_unit },
      ]);
    }
  }

  return {
    groups: [...groups].map(([name, packages]) => ({
      name,
      packages: [...packages].map(([packName, offers]) => ({
        name: packName,
        offers: offers.sort((a, b) => a.price - b.price),
      })),
    })),
    withoutPackages,
  };
}
