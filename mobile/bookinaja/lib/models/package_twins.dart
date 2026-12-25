import 'admin_resource.dart';
import 'package_groups.dart';

/// Paket kembar: paket bernama & berkategori sama yang juga dijual di ruang
/// lain. Paritas web: frontend/src/lib/package-twins.ts.
class PackageTwin {
  final String roomName;
  final ResourceItem item;
  const PackageTwin(this.roomName, this.item);

  /// Paket ini setelah disamakan dengan [saved]. Batas jam/hari dan status
  /// default tetap miliknya sendiri.
  ResourceItem matched(ResourceItem saved, {required bool content, required bool price}) => item.copyWith(
        name: content ? saved.name : null,
        group: content ? saved.group : null,
        points: content ? saved.points : null,
        price: price ? saved.price : null,
        priceUnit: price ? saved.priceUnit : null,
        unitDuration: price ? saved.unitDuration : null,
      );
}

String _plain(String name) => name.trim().replaceAll(RegExp(r'\s+'), ' ').toUpperCase();

List<PackageTwin> packageTwinsOf(Iterable<AdminResource> otherRooms, ResourceItem item) => [
      for (final room in otherRooms)
        for (final i in room.mainOptions)
          if (_plain(i.name) == _plain(item.name) && i.group == item.group) PackageTwin(readableName(room.name), i),
    ];

List<AdminResource> roomsWithGroup(Iterable<AdminResource> otherRooms, String group) =>
    otherRooms.where((r) => r.mainOptions.any((i) => i.group == group)).toList();

bool samePoints(ResourceItem a, ResourceItem b) => a.points.join('\n') == b.points.join('\n');

/// "Studio Premium", "A dan B", "A, B, dan C"
String joinNames(Iterable<String> names) {
  final list = names.toSet().toList();
  if (list.length < 3) return list.join(' dan ');
  return '${list.sublist(0, list.length - 1).join(', ')}, dan ${list.last}';
}
