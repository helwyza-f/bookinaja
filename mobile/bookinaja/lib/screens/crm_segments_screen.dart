import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../repositories/customers_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';

/// CRM Retensi — daftar pelanggan tersegmen (RFM) untuk aksi win-back (Fase 3).
/// Baca-saja + aksi cepat WhatsApp per pelanggan. Kampanye massal menyusul.
class CrmSegmentsScreen extends StatefulWidget {
  const CrmSegmentsScreen({super.key});

  @override
  State<CrmSegmentsScreen> createState() => _CrmSegmentsScreenState();
}

class _Segment {
  final String type;
  final String label;
  final String hint;
  const _Segment(this.type, this.label, this.hint);
}

class _CrmSegmentsScreenState extends State<CrmSegmentsScreen> {
  static const _segments = <_Segment>[
    _Segment('lapsed', 'Lama tak kembali', 'Belum transaksi > 30 hari — ajak balik.'),
    _Segment('vip', 'VIP', 'Pelanggan paling sering — jaga & apresiasi.'),
    _Segment('loyal', 'Loyal', 'Repeat aktif — dorong terus.'),
    _Segment('birthday', 'Ulang tahun', 'Berulang tahun bulan ini — beri reward.'),
    _Segment('new', 'Baru', 'Baru sekali transaksi — dorong kembali.'),
  ];

  String _type = 'lapsed';
  List<SegmentCustomer> _items = [];
  bool _loading = true;
  String? _error;
  final _msgCtrl = TextEditingController();

  // Template pesan default per segmen. {nama} otomatis diganti nama pelanggan.
  static const _templates = <String, String>{
    'lapsed':
        'Halo {nama}, sudah lama tak jumpa! 😊 Kami kangen. Ada penawaran spesial buat kamu kalau mampir lagi minggu ini.',
    'vip':
        'Halo {nama}, terima kasih sudah jadi pelanggan setia kami! 🙌 Sebagai apresiasi, ada perk khusus buat kamu.',
    'loyal':
        'Halo {nama}, makasih ya sering mampir! Ada promo menarik yang sayang dilewatkan.',
    'birthday':
        'Selamat ulang tahun, {nama}! 🎉 Rayakan bareng kami — ada hadiah spesial menunggu.',
    'new':
        'Halo {nama}, senang kamu sudah mencoba kami! Yuk mampir lagi, ada penawaran buat kunjungan berikutnya.',
  };

  @override
  void initState() {
    super.initState();
    _msgCtrl.text = _templates[_type] ?? '';
    _load();
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await context.read<CustomersRepository>().segments(_type);
      if (!mounted) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e'.replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  String _waNumber(String raw) {
    var d = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('0')) return '62${d.substring(1)}';
    if (d.startsWith('62')) return d;
    if (d.isNotEmpty) return '62$d';
    return d;
  }

  Future<void> _wa(SegmentCustomer c) async {
    final num = _waNumber(c.phone);
    if (num.isEmpty) {
      BkToast.info(context, 'Nomor tidak tersedia');
      return;
    }
    final nama = c.name.trim().isEmpty ? 'Kak' : c.name.trim();
    final text = _msgCtrl.text.trim().replaceAll('{nama}', nama);
    final uri = Uri.parse(
        'https://wa.me/$num?text=${Uri.encodeComponent(text)}');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      BkToast.error(context, 'Tak bisa membuka WhatsApp');
    }
  }

  String _ago(DateTime? d) {
    if (d == null) return '—';
    final days = DateTime.now().difference(d).inDays;
    if (days <= 0) return 'hari ini';
    if (days == 1) return 'kemarin';
    if (days < 30) return '$days hari lalu';
    final months = (days / 30).floor();
    if (months < 12) return '$months bln lalu';
    return '${(months / 12).floor()} thn lalu';
  }

  String _short(int v) {
    if (v >= 1000000) return '${(v / 1000000).toStringAsFixed(1)}jt';
    if (v >= 1000) return '${(v / 1000).toStringAsFixed(0)}rb';
    return '$v';
  }

  @override
  Widget build(BuildContext context) {
    final seg = _segments.firstWhere((s) => s.type == _type);
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('CRM Retensi', style: BKText.title),
        ),
        body: Column(
          children: [
            SizedBox(
              height: 46,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                itemCount: _segments.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (_, i) {
                  final s = _segments[i];
                  final sel = s.type == _type;
                  return ChoiceChip(
                    label: Text(s.label),
                    selected: sel,
                    onSelected: (_) {
                      if (s.type == _type) return;
                      setState(() {
                        _type = s.type;
                        _msgCtrl.text = _templates[s.type] ?? '';
                      });
                      _load();
                    },
                    labelStyle: BKText.captionN.copyWith(
                      color: sel ? Colors.white : BK.ink2,
                      fontWeight: FontWeight.w700,
                    ),
                    selectedColor: BK.accent,
                    backgroundColor: BK.card2,
                    side: BorderSide(color: sel ? BK.accent : BK.line),
                  );
                },
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: BKCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(seg.hint,
                              style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.35)),
                        ),
                        const SizedBox(width: 10),
                        if (!_loading)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                            decoration: BoxDecoration(
                              color: BK.accentSoft,
                              borderRadius: BorderRadius.circular(BK.rPill),
                            ),
                            child: Text('${_items.length} orang',
                                style: BKText.small.copyWith(
                                    color: BK.accent, fontWeight: FontWeight.w800)),
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(children: [
                      Icon(Icons.chat_bubble_outline, size: 14, color: BK.ink3),
                      const SizedBox(width: 5),
                      Text('Pesan WhatsApp',
                          style: BKText.captionN.copyWith(fontWeight: FontWeight.w800)),
                      const Spacer(),
                      InkWell(
                        onTap: () => setState(
                            () => _msgCtrl.text = _templates[_type] ?? ''),
                        borderRadius: BorderRadius.circular(BK.r6),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          child: Text('Reset',
                              style: BKText.small.copyWith(
                                  color: BK.accent, fontWeight: FontWeight.w800)),
                        ),
                      ),
                    ]),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _msgCtrl,
                      maxLines: 4,
                      minLines: 2,
                      style: BKText.bodyMdN,
                      decoration: InputDecoration(
                        hintText: 'Tulis pesan untuk pelanggan…',
                        hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
                        isDense: true,
                        filled: true,
                        fillColor: BK.card2,
                        contentPadding: const EdgeInsets.all(12),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(BK.rSm),
                          borderSide: BorderSide.none,
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(BK.rSm),
                          borderSide: BorderSide.none,
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(BK.rSm),
                          borderSide: const BorderSide(color: BK.accent, width: 1.4),
                        ),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text('{nama} otomatis diganti nama pelanggan saat kirim.',
                        style: BKText.small.copyWith(color: BK.ink3)),
                  ],
                ),
              ),
            ),
            Expanded(child: _body()),
          ],
        ),
      ),
    );
  }

  Widget _body() {
    if (_loading) {
      return const Padding(
        padding: EdgeInsets.fromLTRB(16, 8, 16, 24),
        child: BKInlineListSkeleton(rows: 6),
      );
    }
    if (_error != null) {
      return _emptyBox(MascotPose.error, 'Gagal memuat', _error!);
    }
    if (_items.isEmpty) {
      return _emptyBox(MascotPose.noResult, 'Belum ada pelanggan di sini',
          'Segmen ini kosong untuk saat ini — coba segmen lain.');
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      itemCount: _items.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (_, i) => _row(_items[i]),
    );
  }

  Widget _emptyBox(MascotPose pose, String title, String sub) => Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Mascot(pose: pose, size: 84, tint: BK.accent),
              const SizedBox(height: 12),
              Text(title,
                  textAlign: TextAlign.center,
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 4),
              Text(sub, textAlign: TextAlign.center, style: BKText.captionN),
            ],
          ),
        ),
      );

  // Warna avatar deterministik dari nama (biar tiap orang punya identitas visual).
  static const _avatarColors = <Color>[
    BK.accent, BK.live, BK.pend, BK.gold, Color(0xFF7C3AED), // design-ok: varian aksen avatar
  ];

  Widget _row(SegmentCustomer c) {
    final label = c.name.isEmpty ? c.phone : c.name;
    final initial = label.isEmpty ? '?' : label.substring(0, 1).toUpperCase();
    final col = _avatarColors[label.hashCode.abs() % _avatarColors.length];
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Row(
        children: [
          Container(
            width: 42,
            height: 42,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: col.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Text(initial,
                style: BKText.bodyStrong
                    .copyWith(color: col, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 3),
                Row(children: [
                  Icon(Icons.history_rounded, size: 13, color: BK.ink3),
                  const SizedBox(width: 3),
                  Text(_ago(c.lastVisit), style: BKText.captionN),
                  const SizedBox(width: 8),
                  Icon(Icons.receipt_long_outlined, size: 13, color: BK.ink3),
                  const SizedBox(width: 3),
                  Text('${c.visits}×', style: BKText.captionN),
                  const SizedBox(width: 8),
                  Text('Rp${_short(c.spent)}',
                      style: BKText.captionN.copyWith(fontWeight: FontWeight.w700)),
                ]),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Material(
            color: BK.liveSoft,
            borderRadius: BorderRadius.circular(BK.rSm),
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.rSm),
              onTap: () => _wa(c),
              child: const Padding(
                padding: EdgeInsets.all(9),
                child: Icon(Icons.chat_bubble_rounded, size: 18, color: BK.live),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
