import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../repositories/customers_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';

/// CRM Retensi — daftar pelanggan tersegmen (RFM) untuk aksi retention & win-back.
/// Pilih segment, customize pesan WhatsApp, kirim ke customers. Tracking coming soon.
class CrmSegmentsScreen extends StatefulWidget {
  const CrmSegmentsScreen({super.key});

  @override
  State<CrmSegmentsScreen> createState() => _CrmSegmentsScreenState();
}

class _Segment {
  final String type;
  final String label;
  final String hint;
  final String description;
  final IconData icon;
  final Color color;
  const _Segment(this.type, this.label, this.hint, this.description, this.icon, this.color);
}

class _CrmSegmentsScreenState extends State<CrmSegmentsScreen>
    with TickerProviderStateMixin {
  static const _segments = <_Segment>[
    _Segment(
      'lapsed',
      'Lama tak kembali',
      'Belum transaksi > 30 hari',
      'Pelanggan yang sudah lama tidak mengunjungi. Kirim penawaran spesial untuk ajak mereka kembali.',
      Icons.schedule_rounded,
      BK.accent,
    ),
    _Segment(
      'vip',
      'VIP',
      'Pelanggan paling sering',
      'Top spender Anda. Jaga hubungan dengan exclusive rewards & early access ke promo baru.',
      Icons.star_rounded,
      BK.gold,
    ),
    _Segment(
      'loyal',
      'Loyal',
      'Repeat aktif',
      'Pelanggan setia yang terus kembali. Dorong engagement dengan poin loyalty & special treats.',
      Icons.favorite_rounded,
      BK.live,
    ),
    _Segment(
      'birthday',
      'Ulang tahun',
      'Berulang tahun bulan ini',
      'Celebrate dengan birthday discounts atau special gifts. Personal touch meningkatkan loyalty.',
      Icons.cake_rounded,
      Color(0xFFFF6B6B), // design-ok: warna identitas segmen (ulang tahun)
    ),
    _Segment(
      'new',
      'Baru',
      'Baru sekali transaksi',
      'First-time customers yang perlu dikonversi. Dorong second purchase dengan incentives.',
      Icons.new_releases_rounded,
      Color(0xFF00D9FF), // design-ok: warna identitas segmen (pelanggan baru)
    ),
  ];

  String _type = 'lapsed';
  List<SegmentCustomer> _items = [];
  bool _loading = true;
  String? _error;
  final _msgCtrl = TextEditingController();
  late AnimationController _fadeController;
  final Map<String, int> _segmentCounts = {};
  bool _countsLoaded = false;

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
    _fadeController = AnimationController(
      duration: const Duration(milliseconds: 600),
      vsync: this,
    );
    _msgCtrl.text = _templates[_type] ?? '';
    _load();
    _loadAllCounts();
  }

  Future<void> _loadAllCounts() async {
    for (final seg in _segments) {
      try {
        final items = await context.read<CustomersRepository>().segments(seg.type);
        if (mounted) {
          setState(() {
            _segmentCounts[seg.type] = items.length;
            _countsLoaded = true;
          });
        }
      } catch (_) {
        // Silently fail for counts
      }
    }
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    _fadeController.dispose();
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
            // Stats section - total customers
            if (_countsLoaded)
              Container(
                margin: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: [
                      BK.accent.withValues(alpha: 0.05),
                      BK.accentSoft.withValues(alpha: 0.3),
                    ],
                  ),
                  borderRadius: BorderRadius.circular(BK.r10),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: _segments.map((seg) {
                    final count = _segmentCounts[seg.type] ?? 0;
                    return Column(
                      children: [
                        Text(
                          '${count > 999 ? '${(count / 1000).toStringAsFixed(1)}k' : count}',
                          style: BKText.bodyStrong.copyWith(
                            color: seg.color,
                            fontSize: 16,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          seg.label,
                          style: BKText.captionN.copyWith(
                            color: BK.ink3,
                            fontSize: 10,
                          ),
                        ),
                      ],
                    );
                  }).toList(),
                ),
              ),
            // Intro section - explain purpose
            Container(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [
                    BK.accent.withValues(alpha: 0.08),
                    BK.accentSoft.withValues(alpha: 0.5),
                  ],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(BK.r14),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    Icon(Icons.campaign_rounded, size: 18, color: BK.accent),
                    const SizedBox(width: 8),
                    Text(
                      'Kampanye Retention',
                      style: BKText.bodyStrong.copyWith(color: BK.accent),
                    ),
                  ]),
                  const SizedBox(height: 8),
                  Text(
                    'Pilih segment pelanggan, customize pesan WhatsApp, kirim untuk retention atau win-back.',
                    style: BKText.bodyN.copyWith(color: BK.ink2, height: 1.4),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            // Segment tabs
            SizedBox(
              height: 52,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                itemCount: _segments.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (_, i) {
                  final s = _segments[i];
                  final sel = s.type == _type;
                  return Center(
                    child: Tooltip(
                      message: s.description,
                      child: FilterChip(
                        visualDensity: VisualDensity.compact,
                        materialTapTargetSize:
                            MaterialTapTargetSize.shrinkWrap,
                        label: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(s.icon, size: 14, color: sel ? Colors.white : s.color),
                              const SizedBox(width: 6),
                              Text(s.label),
                            ],
                          ),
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
                          selectedColor: s.color,
                          backgroundColor: BK.card2,
                          side: BorderSide(
                            color: sel ? s.color : BK.line,
                            width: sel ? 1.5 : 1,
                          ),
                        ),
                      ),
                    );
                },
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: BKCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 28,
                          height: 28,
                          decoration: BoxDecoration(
                            color: seg.color.withValues(alpha: 0.12),
                            borderRadius: BorderRadius.circular(BK.r8),
                          ),
                          child: Icon(seg.icon, size: 14, color: seg.color),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(seg.label,
                                  style: BKText.bodyStrong.copyWith(color: seg.color)),
                              Text(seg.hint,
                                  style: BKText.captionN.copyWith(color: BK.ink3)),
                            ],
                          ),
                        ),
                        const SizedBox(width: 10),
                        if (!_loading)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                            decoration: BoxDecoration(
                              color: seg.color.withValues(alpha: 0.1),
                              borderRadius: BorderRadius.circular(BK.rPill),
                              border: Border.all(color: seg.color.withValues(alpha: 0.2)),
                            ),
                            child: Text('${_items.length} orang',
                                style: BKText.small.copyWith(
                                    color: seg.color, fontWeight: FontWeight.w800)),
                          ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    // Workflow steps
                    Row(children: [
                      _workflowStep('1', 'Customize', BK.accent),
                      const SizedBox(width: 4),
                      Expanded(child: Container(height: 1, color: BK.line)),
                      const SizedBox(width: 4),
                      _workflowStep('2', 'Kirim', BK.live),
                    ]),
                    const SizedBox(height: 16),
                    Row(children: [
                      Icon(Icons.message_rounded, size: 16, color: BK.accent),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text('Pesan WhatsApp',
                            style: BKText.bodyStrong),
                      ),
                      InkWell(
                        onTap: () => setState(
                            () => _msgCtrl.text = _templates[_type] ?? ''),
                        borderRadius: BorderRadius.circular(BK.r6),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          child: Text('Reset template',
                              style: BKText.small.copyWith(
                                  color: BK.accent, fontWeight: FontWeight.w700)),
                        ),
                      ),
                    ]),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _msgCtrl,
                      maxLines: 4,
                      minLines: 3,
                      style: BKText.bodyMdN,
                      decoration: InputDecoration(
                        hintText: 'Edit pesan sesuai kebutuhan Anda…',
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
                    const SizedBox(height: 8),
                    Row(children: [
                      Icon(Icons.info_outline, size: 13, color: BK.ink3),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          '{nama} otomatis diganti dengan nama pelanggan saat kirim',
                          style: BKText.captionN.copyWith(color: BK.ink3),
                        ),
                      ),
                    ]),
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
      // Trigger animation when entering empty state
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _fadeController.forward(from: 0);
      });
      return FadeTransition(
        opacity: Tween<double>(begin: 0, end: 1).animate(
          CurvedAnimation(parent: _fadeController, curve: Curves.easeOut),
        ),
        child: SlideTransition(
          position: Tween<Offset>(begin: Offset(0, 0.1), end: Offset.zero).animate(
            CurvedAnimation(parent: _fadeController, curve: Curves.easeOut),
          ),
          child: _emptyBox(MascotPose.noResult, 'Belum ada pelanggan di sini',
              'Segmen ini kosong untuk saat ini — coba segmen lain.'),
        ),
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      itemCount: _items.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (_, i) => _row(_items[i]),
    );
  }

  Widget _emptyBox(MascotPose pose, String title, String sub) =>
      LayoutBuilder(
    builder: (_, c) => SingleChildScrollView(
      child: ConstrainedBox(
        constraints: BoxConstraints(minHeight: c.maxHeight),
        child: Align(
          alignment: Alignment.topCenter,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(28, 12, 28, 28),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Mascot(pose: pose, size: 72, tint: BK.accent),
          const SizedBox(height: 14),
          Text(title,
              textAlign: TextAlign.center,
              style: BKText.h3.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          Text(sub,
              textAlign: TextAlign.center,
              style: BKText.bodyN.copyWith(color: BK.ink2, height: 1.5)),
          const SizedBox(height: 20),
          _emptyStateHints(),
        ],
      ),
    ),
        ),
      ),
    ),
  );

  Widget _emptyStateHints() {
    final seg = _segments.firstWhere((s) => s.type == _type);
    final otherSegments = _segments.where((s) => s.type != _type).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Tentang "${seg.label}":',
          style: BKText.captionN.copyWith(
            color: BK.ink3,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: seg.color.withValues(alpha: 0.08),
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: seg.color.withValues(alpha: 0.2)),
          ),
          child: Text(
            seg.description,
            style: BKText.bodyN.copyWith(
              color: BK.ink2,
              height: 1.5,
            ),
          ),
        ),
        const SizedBox(height: 12),
        Text(
          '💡 Tips:',
          style: BKText.captionN.copyWith(
            color: BK.ink3,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 6),
        ..._getTips(seg.type).map((tip) => Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('• ', style: BKText.bodyN.copyWith(color: BK.ink3)),
              Expanded(
                child: Text(
                  tip,
                  style: BKText.captionN.copyWith(
                    color: BK.ink3,
                    height: 1.4,
                  ),
                ),
              ),
            ],
          ),
        )),
        const SizedBox(height: 16),
        // Navigation to other segments
        Text(
          'Coba segmen lain:',
          style: BKText.captionN.copyWith(
            color: BK.ink3,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 6,
          children: otherSegments.map((s) {
            return Material(
              color: s.color.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(BK.r20),
              child: InkWell(
                onTap: () {
                  setState(() {
                    _type = s.type;
                    _msgCtrl.text = _templates[s.type] ?? '';
                  });
                  _load();
                },
                borderRadius: BorderRadius.circular(BK.r20),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(s.icon, size: 13, color: s.color),
                      const SizedBox(width: 6),
                      Text(
                        s.label,
                        style: BKText.captionN.copyWith(
                          color: s.color,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            );
          }).toList(),
        ),
      ],
    );
  }

  List<String> _getTips(String type) {
    switch (type) {
      case 'lapsed':
        return [
          'Jelaskan apa yang baru atau berbeda',
          'Tawarkan diskon khusus untuk menarik kembali',
          'Batasi promosi untuk terasa eksklusif',
        ];
      case 'vip':
        return [
          'Fokus pada apresiasi bukan diskon',
          'Tawarkan early access atau exclusive perks',
          'Personal touch membuat mereka merasa spesial',
        ];
      case 'loyal':
        return [
          'Dorong dengan limited-time offers',
          'Leverage loyalty points mereka',
          'Ajak referral dengan rewards',
        ];
      case 'birthday':
        return [
          'Gunakan personal greeting (nama mereka)',
          'Tawarkan diskon atau free gift',
          'Kirim hari sebelum atau di hari ulang tahun',
        ];
      case 'new':
        return [
          'Jangan langsung hard-sell, build trust dulu',
          'Tawarkan second purchase incentive',
          'Send dalam 3-7 hari setelah first transaction',
        ];
      default:
        return [];
    }
  }

  Widget _workflowStep(String number, String label, Color color) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 28,
          height: 28,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(BK.r8),
          ),
          child: Center(
            child: Text(
              number,
              style: BKText.captionN.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        ),
        const SizedBox(height: 4),
        Text(
          label,
          style: BKText.captionN.copyWith(
            color: BK.ink3,
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    );
  }

  // Warna avatar deterministik dari nama (biar tiap orang punya identitas visual).
  static const _avatarColors = <Color>[
    BK.accent, BK.live, BK.pend, BK.gold, Color(0xFF7C3AED), // design-ok: varian aksen avatar
  ];

  Widget _row(SegmentCustomer c) {
    final label = c.name.isEmpty ? c.phone : c.name;
    final initial = label.isEmpty ? '?' : label.substring(0, 1).toUpperCase();
    final col = _avatarColors[label.hashCode.abs() % _avatarColors.length];
    final seg = _segments.firstWhere((s) => s.type == _type);

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Row(
        children: [
          Stack(
            alignment: Alignment.bottomRight,
            children: [
              Container(
                width: 44,
                height: 44,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: col.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(BK.r14),
                ),
                child: Text(initial,
                    style: BKText.bodyStrong.copyWith(
                      color: col,
                      fontWeight: FontWeight.w800,
                      fontSize: 16,
                    )),
              ),
              Container(
                width: 12,
                height: 12,
                decoration: BoxDecoration(
                  color: seg.color,
                  shape: BoxShape.circle,
                  border: Border.all(color: BK.card, width: 1.5),
                ),
              ),
            ],
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(
                      fontWeight: FontWeight.w800,
                      fontSize: 14,
                    )),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 10,
                  children: [
                    Row(mainAxisSize: MainAxisSize.min, children: [
                      Icon(Icons.history_rounded, size: 12, color: BK.ink3),
                      const SizedBox(width: 3),
                      Text(_ago(c.lastVisit),
                          style: BKText.captionN.copyWith(fontSize: 11)),
                    ]),
                    Row(mainAxisSize: MainAxisSize.min, children: [
                      Icon(Icons.repeat_rounded, size: 12, color: BK.ink3),
                      const SizedBox(width: 3),
                      Text('${c.visits}x',
                          style: BKText.captionN.copyWith(fontSize: 11)),
                    ]),
                    Row(mainAxisSize: MainAxisSize.min, children: [
                      Icon(Icons.local_atm_rounded, size: 12, color: seg.color),
                      const SizedBox(width: 3),
                      Text('Rp${_short(c.spent)}',
                          style: BKText.captionN.copyWith(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: seg.color,
                          )),
                    ]),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Material(
            color: seg.color.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(BK.r10),
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.r10),
              onTap: () => _wa(c),
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: Icon(Icons.chat_rounded, size: 20, color: seg.color),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
