import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

/// Sambungan opsional ke profil Google Bisnis. Sistem menebak dari nama bisnis
/// + titik pin ("Apakah ini bisnis kamu?") → 1 ketuk sambung. Fallback: cari
/// manual / tempel link / belum punya. Tanpa sambungan peta tetap pakai pin.
class GooglePlaceCard extends StatefulWidget {
  const GooglePlaceCard({super.key, required this.hasPin});
  final bool hasPin;

  @override
  State<GooglePlaceCard> createState() => _GooglePlaceCardState();
}

enum _Mode { guess, search, link, none }

class _GooglePlaceCardState extends State<GooglePlaceCard> {
  final _q = TextEditingController();
  bool _enabled = false;
  String _placeId = '', _name = '';
  List<Map<String, dynamic>>? _places;
  _Mode _mode = _Mode.guess;
  bool _busy = false;

  SettingsRepository get _repo => context.read<SettingsRepository>();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final st = await _repo.googlePlaceStatus();
      if (!mounted) return;
      setState(() {
        _enabled = st['enabled'] == true;
        _placeId = '${st['place_id'] ?? ''}';
        _name = '${st['name'] ?? ''}';
      });
      if (_enabled && _placeId.isEmpty && widget.hasPin) _run(() => _repo.searchGooglePlace());
    } catch (_) {}
  }

  Future<void> _run(Future<List<Map<String, dynamic>>> Function() f) async {
    setState(() => _busy = true);
    try {
      final r = await f();
      if (mounted) setState(() => _places = r);
    } catch (e) {
      if (mounted) {
        setState(() => _places = const []);
        if (_mode != _Mode.guess) BkToast.error(context, '$e');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _save(Map<String, dynamic>? p) async {
    setState(() => _busy = true);
    try {
      await _repo.setGooglePlace(
        placeId: p == null ? '' : '${p['place_id']}',
        name: p == null ? '' : '${p['name'] ?? ''}',
        address: p == null ? '' : '${p['address'] ?? ''}',
      );
      if (!mounted) return;
      setState(() {
        _placeId = p == null ? '' : '${p['place_id']}';
        _name = p == null ? '' : '${p['name'] ?? ''}';
        _places = null;
        _mode = _Mode.guess;
        _q.clear();
      });
      BkToast.success(context, p == null ? 'Sambungan Google diputus' : 'Tersambung ke Google');
    } catch (e) {
      if (mounted) BkToast.error(context, '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _submit() {
    final v = _q.text.trim();
    if (v.isEmpty) return;
    _run(() => _mode == _Mode.link ? _repo.resolveGooglePlaceLink(v) : _repo.searchGooglePlace(v));
  }

  BoxDecoration get _box => BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      );

  Widget _link(String t, VoidCallback onTap, {Color color = BK.accent}) => InkWell(
        onTap: _busy ? null : onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Text(t, style: BKText.captionN.copyWith(color: color, fontWeight: FontWeight.w700)),
        ),
      );

  @override
  Widget build(BuildContext context) {
    if (!_enabled) return const SizedBox.shrink();

    if (_placeId.isNotEmpty) {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: _box,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.check_circle_rounded, color: BK.live, size: 20),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Terhubung ke Google: $_name', style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  Text('Pelanggan bisa lihat rating & kasih ulasan di Google.', style: BKText.captionN),
                  Wrap(spacing: 16, children: [
                    _link('Lihat', () => launchUrl(
                          Uri.parse('https://www.google.com/maps/place/?q=place_id:$_placeId'),
                          mode: LaunchMode.externalApplication,
                        )),
                    _link('Ganti', () => setState(() {
                          _placeId = '';
                          _mode = _Mode.search;
                          _places = null;
                        })),
                    _link('Putuskan', () => _save(null), color: BK.ink3),
                  ]),
                ],
              ),
            ),
          ],
        ),
      );
    }

    final showInput = _mode == _Mode.search || _mode == _Mode.link || (_mode == _Mode.guess && !widget.hasPin);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: _box,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Punya profil Google Bisnis? (opsional)', style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 2),
          Text('Sambungkan supaya pelanggan bisa lihat rating dan langsung kasih ulasan di Google.',
              style: BKText.captionN),
          const SizedBox(height: 10),
          if (_mode == _Mode.none) ...[
            Text('Tidak apa-apa, peta tetap memakai titik lokasimu.', style: BKText.captionN),
            Wrap(spacing: 16, children: [
              _link('Daftar Google Bisnis gratis', () => launchUrl(
                    Uri.parse('https://www.google.com/business/'),
                    mode: LaunchMode.externalApplication,
                  )),
              _link('Cari lagi', () => setState(() => _mode = _Mode.search)),
            ]),
          ] else ...[
            if (showInput)
              TextField(
                controller: _q,
                enabled: !_busy,
                style: BKText.bodyN,
                textInputAction: TextInputAction.search,
                keyboardType: _mode == _Mode.link ? TextInputType.url : TextInputType.text,
                onSubmitted: (_) => _submit(),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: _mode == _Mode.link ? 'Tempel link Google Maps' : 'Nama bisnis di Google',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10)),
                  suffixIcon: IconButton(
                    onPressed: _busy ? null : _submit,
                    icon: Icon(_mode == _Mode.link ? Icons.link_rounded : Icons.search_rounded),
                  ),
                ),
              ),
            if (_busy && _places == null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text('Mencari di Google…', style: BKText.captionN),
              ),
            if (_places != null && _places!.isNotEmpty) ...[
              const SizedBox(height: 8),
              if (_mode == _Mode.guess)
                Text('Apakah ini bisnis kamu?', style: BKText.captionN.copyWith(fontWeight: FontWeight.w800)),
              for (final p in _places!)
                Container(
                  margin: const EdgeInsets.only(top: 8),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(BK.r10),
                    border: Border.all(color: BK.line),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('${p['name'] ?? ''}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700)),
                            Text('${p['address'] ?? ''}',
                                maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.captionN),
                            if ((p['rating'] as num? ?? 0) > 0)
                              Text('★ ${(p['rating'] as num).toStringAsFixed(1)} (${p['rating_count'] ?? 0} ulasan)',
                                  style: BKText.captionN.copyWith(color: BK.gold, fontWeight: FontWeight.w700)),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: BK.accent,
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                        ),
                        onPressed: _busy ? null : () => _save(p),
                        child: const Text('Ya, ini'),
                      ),
                    ],
                  ),
                ),
            ],
            if (_places != null && _places!.isEmpty && !_busy)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  _mode == _Mode.guess ? 'Kami belum menemukan bisnismu di sekitar titik lokasi.' : 'Tidak ditemukan.',
                  style: BKText.captionN,
                ),
              ),
            const SizedBox(height: 6),
            Wrap(spacing: 16, children: [
              if (_mode != _Mode.search)
                _link(_mode == _Mode.guess && (_places?.isNotEmpty ?? false) ? 'Bukan, cari manual' : 'Cari manual',
                    () => setState(() {
                          _mode = _Mode.search;
                          _places = null;
                        })),
              if (_mode != _Mode.link)
                _link('Tempel link Google Maps', () => setState(() {
                      _mode = _Mode.link;
                      _places = null;
                      _q.clear();
                    })),
              _link('Belum punya profil Google', () => setState(() => _mode = _Mode.none), color: BK.ink3),
            ]),
          ],
        ],
      ),
    );
  }
}
