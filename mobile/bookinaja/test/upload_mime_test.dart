import 'dart:io';

import 'package:bookinaja/api/api_client.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('jenis unggahan dibaca dari isi file, bukan namanya', () async {
    final dir = await Directory.systemTemp.createTemp('mime');
    addTearDown(() => dir.delete(recursive: true));
    Future<String> of(String name, List<int> bytes) async {
      final f = File('${dir.path}/$name');
      await f.writeAsBytes(bytes);
      return uploadMimeType(f.path);
    }

    const jpeg = [0xff, 0xd8, 0xff, 0xe1, 0, 0, 0, 0, 0, 0, 0, 0];
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
    expect(await of('scaled_29.png', jpeg), 'image/jpeg');
    expect(await of('foto.jpg', jpeg), 'image/jpeg');
    expect(await of('layar.png', png), 'image/png');
    expect(await of('kosong.png', const []), 'image/png');
  });
}
