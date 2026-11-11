import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../data/id_regions.dart';
import '../repositories/settings_repository.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/google_place_card.dart';
import '../widgets/region_picker.dart';
import 'location_picker_screen.dart';

/// "Informasi Usaha" — satu halaman di Setup Bisnis: identitas usaha + wilayah +
/// segmentasi + LOKASI (peta/alamat/patokan, digabung dari layar Lokasi lama).
/// Nama Pemilik diambil dari akun (read-only, diubah di Akun Owner); sisanya
/// bagian dari profil tenant. Simpan mengirim profil PENUH (UpdateProfile backend
/// menimpa) agar field lain tak terhapus. Titik lokasi wajib untuk mode booking
/// (pelanggan datang ke tempat); opsional untuk kasir-saja.
class BusinessInfoScreen extends StatefulWidget {
  const BusinessInfoScreen({super.key});
  @override
  State<BusinessInfoScreen> createState() => _BusinessInfoScreenState();
}

class _BusinessInfoScreenState extends State<BusinessInfoScreen> {
  // Sama dgn Create Workspace & business_identity — kategori kanonik.
  static const _categories = [
    (value: 'cafe', label: 'Cafe & Coffee'),
    (value: 'restaurant', label: 'Restoran'),
    (value: 'rumah_makan', label: 'Rumah Makan / Warung'),
    (value: 'fast_food', label: 'Cepat Saji'),
    (value: 'bakery', label: 'Bakery & Dessert'),
    (value: 'kedai_minuman', label: 'Kedai Minuman / Boba'),
    (value: 'catering', label: 'Katering'),
    (value: 'warung_kopi', label: 'Warung Kopi / Angkringan'),
    (value: 'food_truck', label: 'Food Truck'),
    (value: 'sport_center', label: 'Olahraga & Lapangan'),
    (value: 'gaming_hub', label: 'Gaming & Rental'),
    (value: 'creative_space', label: 'Studio Kreatif'),
    (value: 'social_space', label: 'Ruang Sosial'),
  ];

  // Lama Beroperasi — segmentasi (opsional).
  static const _ages = [
    (value: 'baru', label: 'Baru memulai usaha'),
    (value: 'lt1', label: 'Kurang dari 1 tahun'),
    (value: '1_3', label: '1–3 tahun'),
    (value: 'gt3', label: 'Lebih dari 3 tahun'),
  ];

  final _name = TextEditingController(); // Nama Usaha (rumah kanonik di sini)
  final _address = TextEditingController(); // Lokasi: alamat
  final _note = TextEditingController(); // Lokasi: catatan/patokan
  Map<String, dynamic> _profile = {};
  String _category = '';
  String _age = '';
  String _province = '';
  String _city = '';
  String _district = '';
  double? _lat;
  double? _lng;
  // Pin tersimpan di server (dasar tebakan profil Google), beda dari pin draft.
  double? _savedLat, _savedLng;

  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    IdRegions.ensureLoaded();
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    _address.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await context.read<SettingsRepository>().getProfile();
      String s(String k) => '${p[k] ?? ''}';
      setState(() {
        _profile = p;
        _name.text = s('name');
        _category = s('business_category');
        _age = s('business_age');
        _province = s('province');
        _city = s('city');
        _district = s('district');
        _address.text = s('address');
        _note.text = s('location_note');
        _lat = (p['latitude'] as num?)?.toDouble();
        _lng = (p['longitude'] as num?)?.toDouble();
        _savedLat = _lat;
        _savedLng = _lng;
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _openPicker() async {
    final res = await Navigator.of(context).push<PickedLocation>(MaterialPageRoute(
      builder: (_) => LocationPickerScreen(initialLat: _lat, initialLng: _lng, initialAddress: _address.text.trim()),
      fullscreenDialog: true,
    ));
    if (res == null || !mounted) return;
    setState(() {
      _lat = res.latitude;
      _lng = res.longitude;
      if (res.address.isNotEmpty) _address.text = res.address;
    });
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      BkToast.error(context, 'Nama usaha wajib diisi');
      return;
    }
    // Wilayah wajib (Provinsi → Kota → Kecamatan) agar customer bisa scan lokasi
    // di Jelajah sampai tingkat kecamatan.
    if (_province.isEmpty || _city.isEmpty || _district.isEmpty) {
      BkToast.error(context, 'Lengkapi Provinsi, Kota, dan Kecamatan');
      return;
    }
    // Lokasi wajib hanya untuk mode booking (pelanggan datang ke tempat). Kasir-
    // saja boleh tanpa titik peta. Selaras dgn locationRequired(mode) di backend.
    final bookingEnabled = context.read<AuthController>().bookingEnabled;
    if (bookingEnabled) {
      if (_lat == null || _lng == null) {
        BkToast.error(context, 'Tandai titik lokasi di peta dulu');
        return;
      }
      if (_address.text.trim().isEmpty) {
        BkToast.error(context, 'Alamat wajib diisi');
        return;
      }
    }
    setState(() => _saving = true);
    try {
      final body = Map<String, dynamic>.from(_profile);
      body['name'] = _name.text.trim();
      body['business_category'] = _category;
      body['business_age'] = _age;
      body['province'] = _province;
      body['city'] = _city;
      body['district'] = _district;
      body['address'] = _address.text.trim();
      body['location_note'] = _note.text.trim();
      // Jangan set null → agar tak menimpa titik lama bila belum dipilih.
      if (_lat != null) body['latitude'] = _lat;
      if (_lng != null) body['longitude'] = _lng;
      await context.read<SettingsRepository>().saveProfile(body);
      if (!mounted) return;
      BkToast.success(context, 'Informasi usaha tersimpan');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ownerName = context.read<AuthController>().account?.name.trim() ?? '';
    return AdaptivePage(
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          scrolledUnderElevation: 0,
          title: const Text('Informasi Usaha', style: BKText.title),
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? StateView(
                    mascot: MascotPose.error,
                    icon: Icons.wifi_off_rounded,
                    color: BK.crit,
                    title: 'Gagal memuat',
                    hint: _error,
                    action: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: BK.accent),
                      onPressed: _load,
                      child: const Text('Coba lagi'),
                    ),
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                    children: [
                      _label('NAMA PEMILIK USAHA'),
                      const SizedBox(height: 8),
                      _readonlyField(
                        ownerName.isEmpty ? '—' : ownerName,
                        note: 'Diambil dari akun · ubah di Akun Owner',
                      ),
                      const SizedBox(height: 20),
                      _label('NAMA USAHA'),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _name,
                        enabled: !_saving,
                        textCapitalization: TextCapitalization.words,
                        style: BKText.bodyN.copyWith(fontWeight: FontWeight.w600),
                        decoration: _dec('Nama bisnismu'),
                      ),
                      const SizedBox(height: 20),
                      _label('BIDANG USAHA'),
                      const SizedBox(height: 10),
                      Wrap(spacing: 8, runSpacing: 8, children: [for (final c in _categories) _catChip(c)]),
                      const SizedBox(height: 20),
                      _label('LAMA BEROPERASI'),
                      const SizedBox(height: 4),
                      Text('Opsional — bantu kami menyesuaikan bantuan setup.',
                          style: BKText.captionN),
                      const SizedBox(height: 10),
                      Wrap(spacing: 8, runSpacing: 8, children: [for (final a in _ages) _ageChip(a)]),
                      const SizedBox(height: 22),
                      RegionPicker(
                        province: _province,
                        city: _city,
                        district: _district,
                        enabled: !_saving,
                        onChanged: (prov, city, district) => setState(() {
                          _province = prov;
                          _city = city;
                          _district = district;
                        }),
                      ),
                      const SizedBox(height: 26),
                      _label('LOKASI'),
                      const SizedBox(height: 4),
                      Text('Tandai titik lokasi di peta agar pelanggan tahu & bisa menuju tempatmu.',
                          style: BKText.captionN),
                      const SizedBox(height: 12),
                      _mapCard(),
                      const SizedBox(height: 12),
                      GooglePlaceCard(
                        key: ValueKey('gp-${_savedLat ?? ''}-${_savedLng ?? ''}'),
                        hasPin: _savedLat != null && _savedLng != null,
                        onLocationChanged: (lat, lng, address) => setState(() {
                          _lat = lat;
                          _lng = lng;
                          _savedLat = lat;
                          _savedLng = lng;
                          if (_address.text.trim().isEmpty) _address.text = address;
                        }),
                      ),
                      const SizedBox(height: 16),
                      _label('ALAMAT'),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _address,
                        enabled: !_saving,
                        maxLines: 2,
                        style: BKText.bodyN,
                        decoration: _dec('Terisi otomatis dari peta — bisa diedit'),
                      ),
                      const SizedBox(height: 16),
                      _label('CATATAN / PATOKAN'),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _note,
                        enabled: !_saving,
                        maxLines: 2,
                        style: BKText.bodyN,
                        decoration: _dec('mis. sebelah masjid, lantai 2 (opsional)'),
                      ),
                    ],
                  ),
        bottomNavigationBar: (_loading || _error != null)
            ? null
            : SafeArea(
                minimum: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: BK.accent,
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                  ),
                  onPressed: _saving ? null : _save,
                  child: _saving
                      ? const SizedBox(
                          height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white))
                      : Text('Simpan', style: BKText.h3.copyWith(color: Colors.white)),
                ),
              ),
      ),
    );
  }

  Widget _label(String t) =>
      Text(t, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1));

  Widget _readonlyField(String value, {required String note}) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.r14),
              border: Border.all(color: BK.line),
            ),
            child: Text(value, style: BKText.bodyN.copyWith(fontWeight: FontWeight.w600, color: BK.ink2)),
          ),
          const SizedBox(height: 6),
          Text(note, style: BKText.captionN),
        ],
      );

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
        filled: true,
        fillColor: BK.card,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
        enabledBorder:
            OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.line)),
        focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.accent, width: 1.6)),
      );

  Widget _mapCard() {
    final has = _lat != null && _lng != null;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r14),
      onTap: _saving ? null : _openPicker,
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: has ? BK.liveSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: has ? BK.live.withValues(alpha: .4) : BK.line),
        ),
        child: Row(children: [
          Icon(has ? Icons.location_on_rounded : Icons.add_location_alt_outlined,
              size: 24, color: has ? BK.live : BK.accent),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Titik lokasi di peta', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 2),
              if (has)
                Text('${_lat!.toStringAsFixed(5)}, ${_lng!.toStringAsFixed(5)} · ketuk untuk ubah',
                    style: const TextStyle(fontSize: 11, color: BK.ink3, height: 1.2))
              else
                Text('Tandai lokasi bisnismu di peta (ala Gojek)', style: BKText.hintN.copyWith(height: 1.3)),
            ]),
          ),
          const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
        ]),
      ),
    );
  }

  Widget _catChip(({String value, String label}) c) {
    final on = _category == c.value;
    return GestureDetector(
      onTap: _saving ? null : () => setState(() => _category = c.value),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
        ),
        child: Text(c.label,
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2)),
      ),
    );
  }

  Widget _ageChip(({String value, String label}) a) {
    final on = _age == a.value;
    return GestureDetector(
      // Ketuk lagi = batal pilih (opsional).
      onTap: _saving ? null : () => setState(() => _age = on ? '' : a.value),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
        ),
        child: Text(a.label,
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? BK.accent : BK.ink2)),
      ),
    );
  }
}
