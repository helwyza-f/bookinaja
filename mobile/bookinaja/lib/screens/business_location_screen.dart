import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import 'location_picker_screen.dart';

/// Layar fokus "Lokasi" — satu-satunya editor lokasi: titik peta + alamat +
/// catatan/patokan. Dipakai dari langkah Setup "Tandai lokasi" & hub Profil.
/// Simpan mengirim profil PENUH (UpdateProfile menimpa) agar field lain aman.
class BusinessLocationScreen extends StatefulWidget {
  const BusinessLocationScreen({super.key});
  @override
  State<BusinessLocationScreen> createState() => _BusinessLocationScreenState();
}

class _BusinessLocationScreenState extends State<BusinessLocationScreen> {
  final _address = TextEditingController();
  final _note = TextEditingController();
  Map<String, dynamic> _profile = {};
  double? _lat;
  double? _lng;

  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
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
      setState(() {
        _profile = p;
        _address.text = '${p['address'] ?? ''}';
        _note.text = '${p['location_note'] ?? ''}';
        _lat = (p['latitude'] as num?)?.toDouble();
        _lng = (p['longitude'] as num?)?.toDouble();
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
    if (_lat == null || _lng == null) {
      BkToast.error(context, 'Tandai titik lokasi di peta dulu');
      return;
    }
    if (_address.text.trim().isEmpty) {
      BkToast.error(context, 'Alamat wajib diisi');
      return;
    }
    setState(() => _saving = true);
    try {
      final body = Map<String, dynamic>.from(_profile);
      body['address'] = _address.text.trim();
      body['location_note'] = _note.text.trim();
      body['latitude'] = _lat;
      body['longitude'] = _lng;
      await context.read<SettingsRepository>().saveProfile(body);
      if (!mounted) return;
      BkToast.success(context, 'Lokasi tersimpan');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AdaptivePage(
      maxWidth: 560,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          scrolledUnderElevation: 0,
          title: const Text('Lokasi', style: BKText.title),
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
                      Text('Tandai titik lokasi di peta agar pelanggan tahu & bisa menuju tempatmu.',
                          style: BKText.bodyN.copyWith(color: BK.ink2)),
                      const SizedBox(height: 16),
                      _mapCard(),
                      const SizedBox(height: 20),
                      _label('ALAMAT'),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _address,
                        enabled: !_saving,
                        maxLines: 2,
                        style: BKText.bodyN,
                        decoration: _dec('Terisi otomatis dari peta — bisa diedit'),
                      ),
                      const SizedBox(height: 20),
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

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
        filled: true,
        fillColor: BK.card,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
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
}
