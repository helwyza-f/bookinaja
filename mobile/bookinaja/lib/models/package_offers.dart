import 'catalog.dart';

/// Paket satu ruang di dalam sebuah kategori.
class PackageRoom {
  final ResourceEntry resource;
  final List<ResourcePackage> packages;
  PackageRoom(this.resource, this.packages);

  int get from => packages.map((p) => p.price).reduce((a, b) => a < b ? a : b);
}

class PackageOffer {
  /// Nama kategori persis seperti tersimpan (huruf besar).
  final String key;
  final List<PackageRoom> rooms;
  PackageOffer(this.key, this.rooms);
}

/// Paket semua ruang per kategori, lalu per ruang (termurah dulu). Paket tanpa
/// kategori memakai nama ruangnya. Paritas web: frontend/src/lib/package-offers.ts.
List<PackageOffer> packageOffersOf(List<ResourceEntry> resources) {
  final groups = <String, List<PackageRoom>>{};
  for (final resource in resources) {
    for (final p in resource.packages) {
      final key = p.group.isNotEmpty ? p.group : resource.resourceName.trim().toUpperCase();
      final rooms = groups.putIfAbsent(key, () => []);
      final i = rooms.indexWhere((r) => r.resource.resourceId == resource.resourceId);
      if (i < 0) {
        rooms.add(PackageRoom(resource, [p]));
      } else {
        rooms[i].packages.add(p);
      }
    }
  }
  return [
    for (final g in groups.entries) PackageOffer(g.key, g.value..sort((a, b) => a.from.compareTo(b.from))),
  ];
}

/// Pencarian menelusuri semua kategori; tiap kata harus cocok di nama kategori,
/// ruang, atau paket.
List<PackageOffer> searchPackageOffers(List<PackageOffer> offers, String query) {
  final words = query.trim().toLowerCase().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
  if (words.isEmpty) return offers;
  final out = <PackageOffer>[];
  for (final offer in offers) {
    final rooms = <PackageRoom>[];
    for (final room in offer.rooms) {
      final hit = room.packages.where((p) {
        final text = '${offer.key} ${room.resource.resourceName} ${p.name}'.toLowerCase();
        return words.every(text.contains);
      }).toList();
      if (hit.isNotEmpty) rooms.add(PackageRoom(room.resource, hit));
    }
    if (rooms.isNotEmpty) out.add(PackageOffer(offer.key, rooms));
  }
  return out;
}
