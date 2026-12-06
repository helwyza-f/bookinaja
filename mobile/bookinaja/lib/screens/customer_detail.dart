import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../ui/center_dialog.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/responsive.dart' show kCompactDialogWidth;
import '../models/customer.dart';
import '../repositories/customers_repository.dart';
import '../repositories/loyalty_repository.dart';
import '../models/permissions.dart';
import '../state/auth_controller.dart';
import 'customer_form.dart';

/// Profil pelanggan (CRM). Memperkaya objek ringkas dari list dengan detail
/// (`GET /customers/:id`: poin, member sejak, last visit, sumber) + riwayat.
/// Mode-aware: istilah "Sesi/Booking" (booking) vs "Transaksi/Order" (kasir).
class CustomerDetailScreen extends StatefulWidget {
  final Customer customer;
  const CustomerDetailScreen({super.key, required this.customer});

  @override
  State<CustomerDetailScreen> createState() => _CustomerDetailScreenState();
}

class _CustomerDetailScreenState extends State<CustomerDetailScreen> {
  late Customer _c = widget.customer;
  Future<List<CustomerHistoryItem>>? _history;
  CustomerMembershipInfo? _membership;
  // Status member harga per-tenant (fitur Pro, BEDA dari kartu stempel di atas).
  // null = tak diketahui / terkunci (403) → toggle disembunyikan.
  bool? _pricingMember;
  DateTime? _memberSince;
  int _memberPriceRules = 0;
  bool _stampMembersOnly = false;
  bool _pricingMemberBusy = false;
  // Kartu stempel (Program Loyalti terpadu). null = tak ada program stempel aktif.
  LoyaltyCardView? _stamp;
  // Muat pertama (member + stempel paralel) → satu skeleton seukuran kartu,
  // bukan kartu yang muncul/berubah bertahap.
  int _memberPending = 2;
  int _stampCounter = 0;

  @override
  void initState() {
    super.initState();
    _history = context.read<CustomersRepository>().history(_c.id);
    _loadDetail();
    _loadMembership();
    _loadPricingMember().whenComplete(_memberDone);
    _loadStamp().whenComplete(_memberDone);
  }

  void _memberDone() {
    if (mounted && _memberPending > 0) setState(() => _memberPending--);
  }

  Future<void> _loadStamp() async {
    try {
      final r = await context.read<LoyaltyRepository>().customerCard(_c.id);
      if (!mounted) return;
      setState(() {
        _stamp = r.card?.kind == 'stamp' ? r.card : null;
        _stampCounter = r.counter;
      });
    } catch (_) {/* tanpa akses / gagal → section disembunyikan */}
  }

  Future<void> _editStamps() async {
    final target = (_stamp?.progressTarget ?? 10).round();
    final v = await showDialog<int>(
      context: context,
      builder: (_) => _StampEditDialog(initial: _stampCounter, target: target),
    );
    if (v == null || v == _stampCounter || !mounted) return;
    try {
      await context.read<LoyaltyRepository>().setStamps(_c.id, v);
      if (!mounted) return;
      BkToast.success(context, 'Stempel diatur jadi $v');
      _loadStamp();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  int get _stampTarget => (_stamp?.progressTarget ?? 10).round().clamp(1, 1000);
  int get _stampReserved => _stamp?.rewardReserved ?? 0;
  // Hadiah bebas = total hadiah − yang sudah terpasang di booking belum selesai.
  int get _stampReady => _stamp == null ? 0 : (_stampCounter ~/ _stampTarget - _stampReserved).clamp(0, 1 << 30);

  // Baris kartu stempel (dipakai di dalam kartu Member atau berdiri sendiri).
  Widget _stampRow({required bool locked}) {
    final target = _stampTarget;
    final cur = _stampCounter % target;
    final ready = _stampReady;
    final canEdit = context.read<AuthController>().can(Perm.settingsContent);
    final s = _stamp!;
    final row = Row(children: [
      const Icon(Icons.local_activity_outlined, color: BK.accent, size: 20),
      const SizedBox(width: 10),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Kartu stempel', style: BKText.bodyStrong),
          const SizedBox(height: 4),
          if (locked && _stampCounter == 0)
            Text('Khusus member, stempel belum terkumpul.', style: BKText.captionN.copyWith(color: BK.ink3))
          else ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: cur / target,
                minHeight: 5,
                backgroundColor: BK.card2,
                color: BK.accent,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              '$cur / $target stempel${ready > 0 ? ' · $ready hadiah siap' : ''}'
              '${_stampReserved > 0 ? ' · $_stampReserved dipakai booking belum selesai' : ''}',
              style: BKText.captionN.copyWith(color: ready > 0 ? BK.live : BK.ink3),
            ),
          ],
        ]),
      ),
      TextButton(onPressed: _openStampHistory, child: const Text('Riwayat')),
      if (canEdit) TextButton(onPressed: _editStamps, child: const Text('Atur')),
    ]);
    if (s.rewardLabel.isEmpty || (locked && _stampCounter == 0)) return row;
    final value = s.rewardValue > 0 ? 'potongan maks Rp${rupiah(s.rewardValue)}' : 'diberikan manual';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      row,
      const SizedBox(height: 8),
      Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
        decoration: BoxDecoration(
          color: ready > 0 ? BK.liveSoft : BK.card2,
          borderRadius: BorderRadius.circular(BK.r10),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.card_giftcard_rounded, size: 18, color: ready > 0 ? BK.live : BK.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                ready > 0 ? '$ready× ${s.rewardLabel} siap ditebus' : 'Hadiah: ${s.rewardLabel}',
                style: BKText.bodyStrong.copyWith(color: ready > 0 ? BK.live : BK.ink),
              ),
              const SizedBox(height: 2),
              Text(
                ready > 0
                    ? '${value[0].toUpperCase()}${value.substring(1)}. Tebus saat buat booking (pilih pelanggan ini → centang "Tebus hadiah"), di detail booking, atau di kasir.'
                    : 'Tiap $target stempel · $value.',
                style: BKText.captionN.copyWith(color: BK.ink3, height: 1.35),
              ),
            ]),
          ),
        ]),
      ),
    ]);
  }

  Future<void> _openStampHistory() async {
    final repo = context.read<LoyaltyRepository>();
    await showAdaptiveSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      maxWidth: kCompactDialogWidth,
      backgroundColor: BK.bg,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r16))),
      builder: (_) => _StampHistorySheet(future: repo.customerHistory(_c.id), target: _stampTarget),
    );
  }

  /// Kartu Member terpadu: status + manfaat yang aktif + kartu stempel.
  /// Disembunyikan bila tak ada manfaat member sama sekali (hanya stempel biasa).
  bool get _showMemberCard => _pricingMember != null;

  Widget _memberCard() {
    final member = _pricingMember ?? false;
    final benefits = <String>[
      if (_stampMembersOnly) 'Kumpulkan stempel (Kartu Stempel khusus member)',
      if (_memberPriceRules > 0) 'Dapat harga member ($_memberPriceRules aturan harga)',
    ];
    return BKCard(
      padding: const EdgeInsets.fromLTRB(14, 10, 6, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text('Member', style: BKText.bodyStrong),
          IconButton(
            tooltip: 'Apa ini?',
            visualDensity: VisualDensity.compact,
            iconSize: 18,
            icon: const Icon(Icons.info_outline_rounded, color: BK.ink3),
            onPressed: _explainMember,
          ),
          const Spacer(),
          if (member) ...[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(color: BK.liveSoft, borderRadius: BorderRadius.circular(BK.r20)),
              child: Text('Terdaftar', style: BKText.micro.copyWith(color: BK.live, fontWeight: FontWeight.w800)),
            ),
            PopupMenuButton<String>(
              tooltip: 'Lainnya',
              icon: const Icon(Icons.more_horiz_rounded, color: BK.ink3),
              enabled: !_pricingMemberBusy,
              onSelected: (_) => _confirmUnsetMember(),
              itemBuilder: (_) => const [PopupMenuItem(value: 'unset', child: Text('Cabut member'))],
            ),
          ] else
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  visualDensity: VisualDensity.compact,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                ),
                onPressed: _pricingMemberBusy ? null : () => _togglePricingMember(true),
                child: const Text('Jadikan member'),
              ),
            ),
        ]),
        Padding(
          padding: const EdgeInsets.only(right: 8),
          child: member
              ? Text(
                  _memberSince != null ? 'Terdaftar sejak ${_dayMonthYear(_memberSince!)}' : 'Terdaftar sebagai member',
                  style: BKText.captionN.copyWith(color: BK.ink3),
                )
              : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(
                    benefits.isEmpty
                        ? 'Belum terdaftar. Tandai bila pelanggan sudah daftar member di tempatmu.'
                        : 'Belum terdaftar. Kalau jadi member:',
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                  for (final b in benefits)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text('•  $b', style: BKText.captionN.copyWith(color: BK.ink2)),
                    ),
                ]),
        ),
        if (_stamp != null && (member || !_stampMembersOnly || _stampCounter > 0)) ...[
          const SizedBox(height: 10),
          const Divider(height: 1, color: BK.line),
          const SizedBox(height: 10),
          Padding(
            padding: const EdgeInsets.only(right: 2),
            child: _stampRow(locked: _stampMembersOnly && !member),
          ),
        ],
      ]),
    );
  }

  Future<void> _confirmUnsetMember() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => BkDialog(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Cabut member?', style: BKText.title),
          const SizedBox(height: 8),
          Text(
            'Stempel yang sudah terkumpul tetap ada, tapi harga member tidak berlaku lagi'
            '${_stampMembersOnly ? ' dan booking berikutnya tidak menambah stempel' : ''}.',
            style: BKText.bodySm.copyWith(color: BK.ink2, height: 1.4),
          ),
          const SizedBox(height: 18),
          Row(children: [
            Expanded(
              child: OutlinedButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal')),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.crit),
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Cabut'),
              ),
            ),
          ]),
        ]),
      ),
    );
    if (ok == true && mounted) _togglePricingMember(false);
  }

  static String _dayMonthYear(DateTime d) => '${d.day} ${_months[d.month]} ${d.year}';

  Future<void> _loadMembership() async {
    try {
      final m = await context.read<CustomersRepository>().membership(_c.id);
      if (mounted) setState(() => _membership = m);
    } catch (_) {/* section membership disembunyikan bila gagal/403 */}
  }

  Future<void> _loadPricingMember() async {
    try {
      final m = await context.read<CustomersRepository>().memberInfo(_c.id);
      if (mounted) {
        setState(() {
          _pricingMember = m.isMember;
          _memberSince = m.since;
          _memberPriceRules = m.priceRules;
          _stampMembersOnly = m.stampMembersOnly;
        });
      }
    } catch (_) {/* 403/terkunci → toggle disembunyikan */}
  }

  Future<void> _togglePricingMember(bool next) async {
    setState(() => _pricingMemberBusy = true);
    try {
      final repo = context.read<CustomersRepository>();
      if (next) {
        await repo.setPricingMember(_c.id);
      } else {
        await repo.unsetPricingMember(_c.id);
      }
      if (mounted) {
        BkToast.info(context, next ? 'Ditandai sebagai member.' : 'Status member dicabut.');
        await _loadPricingMember();
      }
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal memperbarui status member');
    } finally {
      if (mounted) setState(() => _pricingMemberBusy = false);
    }
  }

  /// Ambil detail lengkap (best-effort) untuk memperkaya kartu; gagal → pakai
  /// objek ringkas dari list.
  Future<void> _loadDetail() async {
    try {
      final d = await context.read<CustomersRepository>().detail(_c.id);
      if (mounted) setState(() => _c = _c.mergeDetail(d));
    } catch (_) {/* biarkan objek ringkas */}
  }

  /// Buka form edit customer (juga dipakai untuk edit catatan). Hasil disimpan
  /// server → merge ke tampilan.
  Future<void> _openEditForm() async {
    final saved = await showCustomerForm(context, existing: _c);
    if (saved != null && mounted) setState(() => _c = _c.mergeDetail(saved));
  }

  void _editNotes() => _openEditForm();

  // Siapa pemilik data pelanggan: akun pelanggan (hanya nama panggilan &
  // catatan) vs dikelola bisnis ini (edit penuh). Paritas web.
  Widget _ownershipChip(bool owned) => Column(children: [
        InkWell(
          borderRadius: BorderRadius.circular(BK.rPill),
          onTap: _showOwnershipInfo,
          child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: owned ? BK.accentSoft : BK.liveSoft,
            borderRadius: BorderRadius.circular(BK.rPill),
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(owned ? Icons.verified_user_outlined : Icons.storefront_outlined,
                size: 13, color: owned ? BK.accent : BK.live),
            const SizedBox(width: 4),
            Text(owned ? 'Akun milik pelanggan' : 'Dikelola bisnismu',
                style: BKText.hint.copyWith(fontWeight: FontWeight.w800, color: owned ? BK.accent : BK.live)),
            const SizedBox(width: 4),
            Icon(Icons.info_outline_rounded, size: 13, color: owned ? BK.accent : BK.live),
          ]),
          ),
        ),
        const SizedBox(height: 4),
        Text(
          owned
              ? 'Kamu hanya bisa ubah nama panggilan & catatan.'
              : 'Belum punya akun Bookinaja, data bisa kamu ubah penuh.',
          textAlign: TextAlign.center,
          style: BKText.captionN,
        ),
      ]);

  void _showOwnershipInfo() {
    Widget item(IconData icon, Color color, String title, String body) => Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icon, size: 18, color: color),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyN.copyWith(fontWeight: FontWeight.w800, color: color)),
                const SizedBox(height: 2),
                Text(body, style: BKText.captionN.copyWith(color: BK.ink2, height: 1.45)),
              ]),
            ),
          ]),
        );
    // HP: bottom sheet; tablet: dialog ter-center (showAdaptiveSheet).
    showAdaptiveSheet<void>(
      context: context,
      useSafeArea: true,
      maxWidth: kCompactDialogWidth,
      backgroundColor: BK.bg,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r16))),
      builder: (_) => SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 12),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Siapa yang mengelola data pelanggan?', style: BKText.t17),
            const SizedBox(height: 14),
            item(Icons.storefront_outlined, BK.live, 'Dikelola bisnismu',
                'Pelanggan dibuat oleh bisnismu (input admin/kasir) dan belum pernah login ke Bookinaja. Kamu bisa mengubah semua datanya: nama, No. WhatsApp, email, dan lainnya.'),
            item(Icons.verified_user_outlined, BK.accent, 'Akun milik pelanggan',
                'Pelanggan sudah login sendiri (lewat WhatsApp/Google) atau juga pelanggan bisnis lain. Data akunnya hanya bisa diubah oleh pelanggan. Kamu tetap bisa memberi nama panggilan dan catatan yang hanya terlihat di bisnismu.'),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.r10)),
              child: Text('Pelanggan yang kamu buat otomatis jadi "Akun milik pelanggan" begitu ia login sendiri.',
                  style: BKText.captionN),
            ),
          ]),
        ),
      ),
    );
  }

  void _snack(String m) => BkToast.info(context, m);

  String _waNumber(String raw) {
    var d = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('0')) return '62${d.substring(1)}';
    if (d.startsWith('62')) return d;
    if (d.isNotEmpty) return '62$d';
    return d;
  }

  Future<void> _openWhatsApp(String phone) async {
    final num = _waNumber(phone);
    if (num.isEmpty) return _snack('Nomor tidak tersedia');
    final uri = Uri.parse('https://wa.me/$num');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      _snack('Tak bisa membuka WhatsApp');
    }
  }

  Future<void> _call(String phone) async {
    final d = phone.replaceAll(RegExp(r'[^0-9+]'), '');
    if (d.isEmpty) return _snack('Nomor tidak tersedia');
    final uri = Uri.parse('tel:$d');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      _snack('Tak bisa memulai panggilan');
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _c;
    final booking = context.watch<AuthController>().bookingEnabled;
    final visitLabel = booking ? 'Sesi' : 'Transaksi';
    final historyLabel = booking ? 'Booking terakhir' : 'Transaksi terakhir';
    final hasPhone = c.phone.trim().isNotEmpty && c.phone.trim() != '-';

    return Scaffold(
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Profil', style: BKText.titleSm),
        actions: [
          IconButton(
            icon: const Icon(Icons.edit_outlined, color: BK.ink2, size: 20),
            onPressed: _openEditForm,
          ),
        ],
      ),
      backgroundColor: BK.bg,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
        children: [
          _headerCard(c),
          const SizedBox(height: 11),
          // KPI 2×2 - kunjungan, belanja, rata-rata, poin.
          Row(children: [
            Expanded(child: _stat(visitLabel, '${c.sessions}')),
            const SizedBox(width: 10),
            Expanded(child: _stat('Total belanja', 'Rp${_short(c.spend)}')),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: _stat('Rata-rata', c.avgSpend == null ? '-' : 'Rp${_short(c.avgSpend!)}')),
            const SizedBox(width: 10),
            Expanded(child: _stat('Reward siap', '${_stamp != null ? _stampReady : (_membership?.rewardAvailable ?? 0)}',
                highlight: (_stamp != null ? _stampReady : (_membership?.rewardAvailable ?? 0)) > 0)),
          ]),
          const SizedBox(height: 14),
          if (hasPhone) ...[
            Row(children: [
              Expanded(child: FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: BK.live, padding: const EdgeInsets.symmetric(vertical: 13)),
                onPressed: () => _openWhatsApp(c.phone),
                icon: const Icon(Icons.chat_bubble_outline, size: 18), label: const Text('WhatsApp'),
              )),
              const SizedBox(width: 9),
              Expanded(child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(foregroundColor: BK.ink, backgroundColor: BK.card2, side: const BorderSide(color: BK.line), padding: const EdgeInsets.symmetric(vertical: 13)),
                onPressed: () => _call(c.phone),
                icon: const Icon(Icons.call_outlined, size: 18), label: const Text('Telepon'),
              )),
            ]),
            const SizedBox(height: 16),
          ],
          if (_memberPending > 0) ...[
            BKCard(
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
                BKSkeleton(width: 90, height: 14, radius: 6),
                SizedBox(height: 10),
                BKSkeleton(width: 160, height: 10, radius: 6),
                SizedBox(height: 18),
                BKSkeleton(width: double.infinity, height: 34, radius: 8),
              ]),
            ),
            const SizedBox(height: 16),
          ] else if (_showMemberCard) ...[
            _memberCard(),
            const SizedBox(height: 16),
          ] else if (_stamp != null) ...[
            BKCard(padding: const EdgeInsets.fromLTRB(14, 12, 8, 12), child: _stampRow(locked: false)),
            const SizedBox(height: 16),
          ],
          if (_membership?.isMember == true) ...[
            _membershipCard(_membership!),
            const SizedBox(height: 16),
          ],
          _infoCard(c, booking),
          const SizedBox(height: 16),
          _notesCard(c),
          _sectionHeader(historyLabel),
          const SizedBox(height: 4),
          _historySection(booking),
        ],
      ),
    );
  }

  Widget _headerCard(Customer c) => BKCard(
        padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 14),
        child: Column(children: [
          Container(
            width: 60, height: 60,
            decoration: BoxDecoration(gradient: const LinearGradient(colors: [BK.accent, BK.accentGradTop]), borderRadius: BorderRadius.circular(BK.radius)),
            child: Center(child: Text(c.name.isNotEmpty ? c.name[0].toUpperCase() : '?', style: BKText.h1.copyWith(color: Colors.white))),
          ),
          const SizedBox(height: 10),
          Text(c.name, style: BKText.t20),
          if (c.globalName.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text('Nama di akun Bookinaja: ${c.globalName}', style: BKText.captionN),
          ],
          if (c.nameScope.isNotEmpty) ...[
            const SizedBox(height: 6),
            _ownershipChip(c.nameScope == 'tenant'),
          ],
          const SizedBox(height: 2),
          Text(c.phone, style: BKText.bodyMdN.copyWith(color: BK.ink3)),
          const SizedBox(height: 8),
          Wrap(alignment: WrapAlignment.center, spacing: 6, runSpacing: 6, children: [
            if ((_membership?.rewardAvailable ?? 0) > 0)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rPill)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.card_giftcard_rounded, size: 13, color: BK.accent),
                  const SizedBox(width: 4),
                  Text('${_membership!.rewardAvailable} reward', style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                ]),
              ),
          ]),
        ]),
      );

  /// Toggle member harga per-tenant (fitur Pro). Member dapat tarif khusus
  /// lewat aturan harga ber-audience "member".
  void _explainMember() {
    Widget item(IconData ic, String title, String body) => Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(ic, size: 20, color: BK.accent),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text(body, style: BKText.captionN.copyWith(color: BK.ink3, height: 1.4)),
              ]),
            ),
          ]),
        );
    showDialog<void>(
      context: context,
      builder: (ctx) => BkDialog(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Member', style: BKText.title),
          const SizedBox(height: 8),
          Text(
            'Penanda bahwa pelanggan sudah daftar jadi member di tempatmu (mis. lewat formulir atau bayar pendaftaran). Kamu yang menandai, pelanggan tidak bisa menandai sendiri.',
            style: BKText.bodySm.copyWith(color: BK.ink2, height: 1.4),
          ),
          const SizedBox(height: 16),
          item(Icons.local_activity_outlined, 'Kartu stempel khusus member',
              'Bila di Program Loyalti kamu nyalakan "Hanya member terdaftar", cuma member yang dapat stempel.'),
          item(Icons.sell_outlined, 'Harga member',
              'Aturan harga dengan sasaran "Member" otomatis berlaku untuk member saat booking/transaksi.'),
          item(Icons.person_remove_outlined, 'Kalau dicabut',
              'Stempel yang sudah terkumpul tetap ada, tapi harga member & stempel khusus member tidak berlaku lagi.'),
          const SizedBox(height: 4),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Mengerti'),
            ),
          ),
        ]),
      ),
    );
  }

  /// Kartu info tambahan - hanya baris yang punya data (member sejak, terakhir,
  /// sumber, kota, email). Disembunyikan seluruhnya bila tak ada satupun.
  Widget _membershipCard(CustomerMembershipInfo m) {
    final total = m.threshold > 0 ? m.threshold : 1;
    final filled = m.progress.clamp(0, total);
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 8),
            Text('Kartu Stempel',
                style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
            const Spacer(),
            if (m.rewardAvailable > 0)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: BK.live.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Text('${m.rewardAvailable} reward',
                    style: BKText.captionN
                        .copyWith(color: BK.live, fontWeight: FontWeight.w800)),
              ),
          ]),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (int i = 0; i < total; i++)
                Container(
                  width: 26,
                  height: 26,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: i < filled ? BK.accent : BK.card2,
                    border: Border.all(
                        color: i < filled ? BK.accent : BK.line, width: 1.4),
                  ),
                  child: i < filled
                      ? const Icon(Icons.check_rounded, size: 15, color: Colors.white)
                      : null,
                ),
            ],
          ),
          const SizedBox(height: 8),
          Text('$filled / $total stempel siklus berjalan', style: BKText.captionN),
          if (!m.programActive)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text('Program sedang nonaktif',
                  style: BKText.captionN.copyWith(color: BK.ink3)),
            ),
        ],
      ),
    );
  }

  Widget _infoCard(Customer c, bool booking) {
    final rows = <Widget>[
      if (c.createdAt != null)
        _infoRow(Icons.event_available_outlined, 'Pelanggan sejak',
            '${_monthYear(c.createdAt!)} · ${_since(c.createdAt!)}'),
      if (c.lastVisit != null)
        _infoRow(Icons.history_rounded, booking ? 'Kunjungan terakhir' : 'Transaksi terakhir', _relative(c.lastVisit!)),
      if (c.birthDate != null) _infoRow(Icons.cake_outlined, 'Ulang tahun', _birthday(c.birthDate!)),
      if (c.gender.isNotEmpty) _infoRow(Icons.wc_outlined, 'Gender', _genderLabel(c.gender)),
      if (c.source.isNotEmpty) _infoRow(Icons.input_rounded, 'Sumber', _humanSource(c.source)),
      if (c.city.isNotEmpty || c.province.isNotEmpty)
        _infoRow(Icons.place_outlined, 'Domisili', [c.city, c.province].where((e) => e.trim().isNotEmpty).join(', ')),
      if (c.email.isNotEmpty) _infoRow(Icons.mail_outline_rounded, 'Email', c.email),
      _infoRow(c.marketingOptIn ? Icons.notifications_active_outlined : Icons.notifications_off_outlined,
          'Terima promo', c.marketingOptIn ? 'Ya' : 'Tidak'),
    ];
    if (rows.isEmpty) return const SizedBox.shrink();
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(children: [
        for (int i = 0; i < rows.length; i++) ...[
          rows[i],
          if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
        ],
      ]),
    );
  }

  /// Kartu catatan CRM (owner). Selalu tampil dengan afordans edit - walau
  /// kosong (ajakan menambah). Edit lewat [_editNotes].
  Widget _notesCard(Customer c) {
    final has = c.notes.trim().isNotEmpty;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: _editNotes,
        child: BKCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              const Icon(Icons.sticky_note_2_outlined, size: 17, color: BK.ink3),
              const SizedBox(width: 8),
              Text('Catatan', style: BKText.bodySm.copyWith(color: BK.ink3, fontWeight: FontWeight.w700)),
              const Spacer(),
              Icon(has ? Icons.edit_outlined : Icons.add, size: 16, color: BK.accent),
            ]),
            const SizedBox(height: 8),
            Text(
              has ? c.notes.trim() : 'Tambah catatan (preferensi, alergi, riwayat, dll.)',
              style: has ? BKText.bodyN.copyWith(height: 1.4) : BKText.bodyN.copyWith(color: BK.ink3),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _infoRow(IconData icon, String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Icon(icon, size: 17, color: BK.ink3),
          const SizedBox(width: 10),
          Text(k, style: BKText.bodySm.copyWith(color: BK.ink3)),
          const Spacer(),
          Flexible(
            child: Text(v, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.right,
                style: BKText.bodyMd),
          ),
        ]),
      );

  Widget _sectionHeader(String label) => Row(children: [
        Text(label, style: BKText.small.copyWith(color: BK.ink3)),
        const SizedBox(width: 9),
        const Expanded(child: Divider(color: BK.line)),
      ]);

  Widget _historySection(bool booking) {
    return FutureBuilder<List<CustomerHistoryItem>>(
      future: _history,
      builder: (_, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Column(children: [
              for (int i = 0; i < 2; i++) ...[
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Row(children: [
                    BKSkeleton(width: 40, height: 40, radius: 11),
                    SizedBox(width: 11),
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      BKSkeleton(width: 130, height: 12),
                      SizedBox(height: 7),
                      BKSkeleton(width: 90, height: 10),
                    ])),
                    SizedBox(width: 8),
                    BKSkeleton(width: 60, height: 14),
                  ]),
                ),
                if (i == 0) const Divider(height: 1, color: BK.line),
              ],
            ]),
          );
        }
        final items = snap.data ?? const [];
        if (items.isEmpty) {
          return BKCard(child: Text(booking ? 'Belum ada booking.' : 'Belum ada transaksi.',
              style: BKText.bodySmN));
        }
        return BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(children: [
            for (int i = 0; i < items.length; i++) ...[
              _HistoryRow(
                title: items[i].resource.trim().isEmpty || items[i].resource.trim() == '-'
                    ? (items[i].kind == 'order' ? 'Order kasir' : 'Booking')
                    : items[i].resource,
                sub: [_clock(items[i].date), _humanStatus(items[i].status)].where((s) => s.isNotEmpty).join(' · '),
                amount: 'Rp${_short(items[i].total)}',
                // Ikon per-baris ikut jenisnya (riwayat bisa campur di booking_pos).
                icon: items[i].kind == 'order' ? Icons.shopping_bag_outlined : Icons.event_note_outlined,
              ),
              if (i < items.length - 1) const Divider(height: 1, color: BK.line),
            ],
          ]),
        );
      },
    );
  }

  Widget _stat(String k, String v, {bool highlight = false}) {
    final body = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        if (highlight) ...[
          const Icon(Icons.card_giftcard_rounded, size: 13, color: BK.live),
          const SizedBox(width: 4),
        ],
        Text(k, style: BKText.hint.copyWith(color: highlight ? BK.live : null)),
      ]),
      const SizedBox(height: 4),
      Text(v, style: BKText.t20.copyWith(color: highlight ? BK.live : null)),
    ]);
    if (!highlight) return BKCard(padding: const EdgeInsets.all(14), child: body);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.liveSoft,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: BK.live.withValues(alpha: 0.4)),
      ),
      child: body,
    );
  }

  // ---- Format helper ----
  static const _months = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  static String _clock(String iso) {
    final d = DateTime.tryParse(iso);
    if (d == null) return '';
    final l = d.toLocal();
    return '${l.day}/${l.month}';
  }

  static String _monthYear(DateTime d) => '${_months[d.month]} ${d.year}';

  /// Lama menjadi member sejak [d] (mis. "2 tahun", "5 bulan", "baru").
  static String _since(DateTime d) {
    final days = DateTime.now().difference(d).inDays;
    if (days < 30) return 'baru';
    if (days < 365) return '${(days / 30).floor()} bulan';
    final y = days ~/ 365;
    final m = ((days % 365) / 30).floor();
    return m > 0 ? '$y thn $m bln' : '$y tahun';
  }

  static String _birthday(DateTime d) => '${d.day} ${_months[d.month]}${d.year > 1901 ? ' ${d.year}' : ''}';

  static String _genderLabel(String g) => switch (g.toLowerCase()) {
        'male' || 'l' || 'pria' => 'Laki-laki',
        'female' || 'p' || 'wanita' => 'Perempuan',
        _ => g,
      };

  /// Waktu relatif ramah: hari ini / kemarin / N hari lalu / tanggal.
  static String _relative(DateTime d) {
    final now = DateTime.now();
    final days = DateTime(now.year, now.month, now.day)
        .difference(DateTime(d.year, d.month, d.day))
        .inDays;
    if (days <= 0) return 'Hari ini';
    if (days == 1) return 'Kemarin';
    if (days < 30) return '$days hari lalu';
    return '${d.day} ${_months[d.month]} ${d.year}';
  }

  static String _humanSource(String s) {
    switch (s.toLowerCase()) {
      case 'pos':
      case 'kasir':
        return 'Kasir';
      case 'booking':
      case 'reservation':
        return 'Booking';
      case 'app':
      case 'customer_app':
        return 'Aplikasi';
      case 'dinein':
      case 'self_order':
        return 'Pesan di Meja';
      case 'manual':
        return 'Input manual';
      default:
        return s;
    }
  }

  static String _short(int v) {
    if (v >= 1000000) return '${(v / 1000000).toStringAsFixed(1)}jt';
    if (v >= 1000) return '${(v / 1000).round()}rb';
    return '$v';
  }

  static String _humanStatus(String s) {
    switch (s.toLowerCase()) {
      case 'settled':
      case 'paid':
      case 'completed':
        return 'Lunas';
      case 'partial_paid':
        return 'DP';
      case 'pending':
      case 'unpaid':
        return 'Belum bayar';
      case 'awaiting_verification':
      case 'submitted':
        return 'Menunggu verifikasi';
      case 'cancelled':
        return 'Dibatalkan';
      default:
        return s.isEmpty ? '' : s;
    }
  }
}

class _HistoryRow extends StatelessWidget {
  final String title, sub, amount;
  final IconData icon;
  const _HistoryRow({required this.title, required this.sub, required this.amount, required this.icon});
  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(children: [
        Container(
          width: 40, height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
          child: Icon(icon, size: 19, color: BK.accent),
        ),
        const SizedBox(width: 11),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.bodyMd),
          if (sub.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(sub, style: BKText.hintN),
          ],
        ])),
        const SizedBox(width: 8),
        Text(amount, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
      ]),
    );
  }
}


/// Dialog "Atur stempel". Controller dimiliki State-nya sendiri supaya baru
/// di-dispose setelah dialog benar-benar lepas dari tree (dispose langsung
/// setelah pop memicu assert `_dependents.isEmpty` saat animasi tutup).
class _StampEditDialog extends StatefulWidget {
  const _StampEditDialog({required this.initial, required this.target});
  final int initial;
  final int target;
  @override
  State<_StampEditDialog> createState() => _StampEditDialogState();
}

class _StampEditDialogState extends State<_StampEditDialog> {
  late final _ctrl = TextEditingController(text: '${widget.initial}');

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => BkDialog(
        maxWidth: 380,
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Atur stempel', style: BKText.title),
          const SizedBox(height: 6),
          Text('Isi jumlah stempel pelanggan sekarang, untuk catatan lama atau koreksi.',
              style: BKText.captionN.copyWith(color: BK.ink3, height: 1.4)),
          const SizedBox(height: 16),
          TextField(
            controller: _ctrl,
            autofocus: true,
            keyboardType: TextInputType.number,
            textAlign: TextAlign.center,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            style: BKText.title,
            decoration: InputDecoration(
              suffixText: 'stempel',
              filled: true,
              fillColor: BK.card2,
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10), borderSide: BorderSide.none),
            ),
          ),
          const SizedBox(height: 6),
          Text('${widget.target} stempel = 1 hadiah siap ditebus', style: BKText.micro.copyWith(color: BK.ink3)),
          const SizedBox(height: 18),
          Row(children: [
            Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(context), child: const Text('Batal'))),
            const SizedBox(width: 10),
            Expanded(
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.accent),
                onPressed: () => Navigator.pop(context, int.tryParse(_ctrl.text.trim())),
                child: const Text('Simpan'),
              ),
            ),
          ]),
        ]),
      );
}


/// Riwayat stempel (ledger) - tiap mutasi: alasan, siapa, kapan, +/−, saldo.
/// Tab "Klaim hadiah" menyaring tebus hadiah (+ potongan & booking-nya).
class _StampHistorySheet extends StatefulWidget {
  const _StampHistorySheet({required this.future, required this.target});
  final Future<List<StampHistoryEntry>> future;
  final int target;
  @override
  State<_StampHistorySheet> createState() => _StampHistorySheetState();
}

class _StampHistorySheetState extends State<_StampHistorySheet> {
  bool _claims = false;

  static const _m = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  static String _fmt(DateTime d) =>
      '${d.day} ${_m[d.month]} ${d.year}, ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  static String _n(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(1);

  Widget _tab(String label, bool on) => Expanded(
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () => setState(() => _claims = label != 'Semua'),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            padding: const EdgeInsets.symmetric(vertical: 8),
            decoration: BoxDecoration(
              color: on ? BK.card : Colors.transparent,
              borderRadius: BorderRadius.circular(BK.r8),
              boxShadow: on ? BK.elev1 : null,
            ),
            alignment: Alignment.center,
            child: Text(label, style: BKText.bodyStrong.copyWith(color: on ? BK.ink : BK.ink3)),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) => SafeArea(
        top: false,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.75),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 12),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Riwayat stempel', style: BKText.t17),
              const SizedBox(height: 2),
              Text('Saldo = total stempel setelah perubahan. Tiap ${widget.target} stempel = 1 hadiah.',
                  style: BKText.captionN.copyWith(color: BK.ink3)),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
                child: Row(children: [_tab('Semua', !_claims), _tab('Klaim hadiah', _claims)]),
              ),
              const SizedBox(height: 10),
              Flexible(
                child: FutureBuilder<List<StampHistoryEntry>>(
                  future: widget.future,
                  builder: (context, snap) {
                    if (snap.connectionState != ConnectionState.done) {
                      return const Padding(
                        padding: EdgeInsets.symmetric(vertical: 24),
                        child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
                      );
                    }
                    final all = snap.data ?? const <StampHistoryEntry>[];
                    final items = _claims ? all.where((e) => e.isClaim).toList() : all;
                    if (snap.hasError || items.isEmpty) {
                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 24),
                        child: Center(
                          child: Text(
                              snap.hasError
                                  ? 'Gagal memuat riwayat'
                                  : _claims
                                      ? 'Belum pernah klaim hadiah'
                                      : 'Belum ada riwayat stempel',
                              style: BKText.captionN.copyWith(color: BK.ink3)),
                        ),
                      );
                    }
                    return BKCard(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                      child: ListView.separated(
                        shrinkWrap: true,
                        itemCount: items.length,
                        separatorBuilder: (_, _) => const Divider(height: 1, color: BK.line),
                        itemBuilder: (_, i) {
                          final e = items[i];
                          final up = e.delta > 0;
                          final meta = [
                            if (e.createdAt != null) _fmt(e.createdAt!),
                            if (e.by.isNotEmpty) e.by,
                          ].join(' · ');
                          final ref = [
                            if (e.refLabel.isNotEmpty) e.refLabel,
                            if (e.rewardValue > 0) 'potongan Rp${rupiah(e.rewardValue)}',
                          ].join(' · ');
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 10),
                            child: Row(children: [
                              if (e.isClaim) ...[
                                const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.accent),
                                const SizedBox(width: 8),
                              ],
                              Expanded(
                                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                  Text(e.title, style: BKText.bodyStrong),
                                  if (ref.isNotEmpty) Text(ref, style: BKText.captionN.copyWith(color: BK.ink2)),
                                  if (meta.isNotEmpty) Text(meta, style: BKText.micro.copyWith(color: BK.ink3)),
                                ]),
                              ),
                              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                                Text('${up ? '+' : '−'}${_n(e.delta.abs())}',
                                    style: BKText.bodyStrong.copyWith(color: up ? BK.live : BK.crit)),
                                Text('saldo ${_n(e.balanceAfter)}', style: BKText.micro.copyWith(color: BK.ink3)),
                              ]),
                            ]),
                          );
                        },
                      ),
                    );
                  },
                ),
              ),
            ]),
          ),
        ),
      );
}
