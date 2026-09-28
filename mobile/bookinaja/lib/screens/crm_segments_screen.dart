import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../repositories/customers_repository.dart';
import '../theme.dart';
import '../ui/responsive.dart';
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
              padding: const EdgeInsets.fromLTRB(18, 4, 18, 8),
              child: Row(
                children: [
                  Expanded(child: Text(seg.hint, style: BKText.captionN)),
                  if (!_loading)
                    Text('${_items.length} pelanggan',
                        style: BKText.captionN.copyWith(fontWeight: FontWeight.w800)),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: TextField(
                controller: _msgCtrl,
                maxLines: 3,
                minLines: 2,
                style: BKText.bodyMdN,
                decoration: InputDecoration(
                  labelText: 'Pesan (tekan WhatsApp → terisi otomatis)',
                  labelStyle: BKText.captionN,
                  helperText: '{nama} diganti nama pelanggan',
                  helperStyle: BKText.captionN.copyWith(color: BK.ink3),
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
            ),
            Expanded(child: _body()),
          ],
        ),
      ),
    );
  }

  Widget _body() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(_error!,
              textAlign: TextAlign.center,
              style: BKText.bodyN.copyWith(color: BK.ink2)),
        ),
      );
    }
    if (_items.isEmpty) {
      return Center(
        child: Text('Tak ada pelanggan di segmen ini',
            style: BKText.bodyN.copyWith(color: BK.ink3)),
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      itemCount: _items.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (_, i) => _row(_items[i]),
    );
  }

  Widget _row(SegmentCustomer c) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(c.name.isEmpty ? c.phone : c.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text(
                    '${c.visits} kunjungan · Rp${_short(c.spent)} · terakhir ${_ago(c.lastVisit)}',
                    style: BKText.captionN),
              ],
            ),
          ),
          const SizedBox(width: 8),
          IconButton(
            tooltip: 'WhatsApp',
            visualDensity: VisualDensity.compact,
            icon: const Icon(Icons.chat_bubble_outline, size: 20, color: BK.live),
            onPressed: () => _wa(c),
          ),
        ],
      ),
    );
  }
}
