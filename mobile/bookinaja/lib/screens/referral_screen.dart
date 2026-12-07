import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/api_client.dart';
import '../data/pending_referral.dart';
import '../models/referral.dart';
import '../repositories/billing_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

/// "Ajak teman" (referral v2): kode & link undangan, bagikan ke WA, isi kode
/// belakangan, ubah kode sekali, dan daftar bisnis yang diajak + status bonus.
class ReferralScreen extends StatefulWidget {
  const ReferralScreen({super.key, this.initialCode});

  /// Kode dari deep link `r/KODE` - mengisi kolom "Kode undangan untuk bisnismu".
  final String? initialCode;

  @override
  State<ReferralScreen> createState() => _ReferralScreenState();
}

class _ReferralScreenState extends State<ReferralScreen> {
  ReferralSummary? _data;
  bool _loading = true;
  String? _error;
  final _claimCtrl = TextEditingController();
  bool _claiming = false;

  BillingRepository get _repo => context.read<BillingRepository>();

  @override
  void initState() {
    super.initState();
    if (widget.initialCode != null) _claimCtrl.text = widget.initialCode!;
    _load();
  }

  @override
  void dispose() {
    _claimCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final d = await _repo.getReferral();
      if (!mounted) return;
      setState(() => _data = d);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e is ApiException ? e.message : 'Gagal memuat data ajak teman');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _clean(String v) => v.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');

  String _shareText(ReferralSummary d) =>
      'Aku pakai Bookinaja buat booking online, kasir, dan laporan usaha. '
      'Coba deh, daftar lewat link ini atau pakai kode ${d.code}, '
      'kamu dapat ${d.referredMonths} bulan gratis'
      '${d.monthValueMax > 0 ? ' (senilai hingga ${_rp(d.monthValueMax * d.referredMonths)})' : ''}'
      ' saat berlangganan:\n${d.link}';

  static String _rp(int n) {
    final s = n.toString();
    final b = StringBuffer();
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
      b.write(s[i]);
    }
    return 'Rp$b';
  }

  /// "Rp149.000–Rp349.000" (dinamis dari harga paket admin) × bulan bonus.
  String _bonusValue(ReferralSummary d) {
    final lo = d.monthValueMin * d.referrerMonths;
    final hi = d.monthValueMax * d.referrerMonths;
    if (hi <= 0) return '';
    return lo > 0 && lo != hi ? '${_rp(lo)}–${_rp(hi)}' : _rp(hi);
  }

  Future<void> _copy(String text, String label) async {
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) BkToast.success(context, '$label disalin');
  }

  Future<void> _shareWa(ReferralSummary d) async {
    final uri = Uri.parse('https://wa.me/?text=${Uri.encodeComponent(_shareText(d))}');
    try {
      final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!ok) await SharePlus.instance.share(ShareParams(text: _shareText(d)));
    } catch (_) {
      await SharePlus.instance.share(ShareParams(text: _shareText(d)));
    }
  }

  Future<void> _claim() async {
    final code = _clean(_claimCtrl.text);
    if (code.length < 4) return;
    setState(() => _claiming = true);
    try {
      final d = await _repo.claimReferral(code);
      if (!mounted) return;
      _claimCtrl.clear();
      // ignore: discarded_futures
      PendingReferral.clear();
      setState(() => _data = d);
      BkToast.success(context, 'Kode undangan terpasang',
          subtitle: 'Bonus aktif saat kamu berlangganan');
    } catch (e) {
      if (mounted) BkToast.error(context, e is ApiException ? e.message : 'Kode gagal dipakai');
    } finally {
      if (mounted) setState(() => _claiming = false);
    }
  }

  Future<void> _pickRewardTenant(ReferralSummary d) async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: BK.card,
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 18, 20, 4),
            child: Text('Bonus masuk ke', style: BKText.title),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text('Pilih bisnis yang langganannya diperpanjang. Bonus yang masih menunggu ikut pindah.',
                style: BKText.caption),
          ),
          for (final o in d.rewardOptions)
            ListTile(
              title: Text(o.name, style: BKText.bodyMd),
              trailing: o.id == d.rewardTenantId ? const Icon(Icons.check_circle, color: BK.accent) : null,
              onTap: () => Navigator.pop(ctx, o.id),
            ),
          const SizedBox(height: 8),
        ]),
      ),
    );
    if (picked == null || picked == d.rewardTenantId) return;
    try {
      final res = await _repo.setReferralRewardTenant(picked);
      if (!mounted) return;
      setState(() => _data = res);
      BkToast.success(context, 'Bisnis penerima bonus diperbarui');
    } catch (e) {
      if (mounted) BkToast.error(context, e is ApiException ? e.message : 'Gagal mengubah');
    }
  }

  Future<void> _changeCode(ReferralSummary d) async {
    final ctrl = TextEditingController(text: d.code);
    final next = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Ubah kode undangan'),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Hanya bisa diubah satu kali. Kode lama tetap berlaku.', style: BKText.caption),
          const SizedBox(height: 12),
          TextField(
            controller: ctrl,
            autofocus: true,
            maxLength: 16,
            textCapitalization: TextCapitalization.characters,
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[A-Za-z0-9]'))],
            decoration: const InputDecoration(labelText: 'Kode baru (4-16 huruf/angka)'),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Batal')),
          FilledButton(onPressed: () => Navigator.pop(ctx, _clean(ctrl.text)), child: const Text('Simpan')),
        ],
      ),
    );
    ctrl.dispose();
    if (next == null || next.length < 4 || next == d.code) return;
    try {
      final res = await _repo.updateReferralCode(next);
      if (!mounted) return;
      setState(() => _data = res);
      BkToast.success(context, 'Kode diperbarui');
    } catch (e) {
      if (mounted) BkToast.error(context, e is ApiException ? e.message : 'Kode gagal diubah');
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Ajak teman', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: _loading && d == null
          ? const Center(child: CircularProgressIndicator())
          : d == null
              ? Center(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text(_error ?? 'Gagal memuat', style: BKText.body),
                    const SizedBox(height: 12),
                    FilledButton(onPressed: _load, child: const Text('Coba lagi')),
                  ]),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      _hero(d),
                      const SizedBox(height: 12),
                      _codeCard(d),
                      const SizedBox(height: 12),
                      _stats(d),
                      const SizedBox(height: 12),
                      _claimCard(d),
                      const SizedBox(height: 12),
                      _howItWorks(d),
                      const SizedBox(height: 12),
                      _list(d),
                      const SizedBox(height: 24),
                    ],
                  ),
                ),
    );
  }

  Widget _hero(ReferralSummary d) => Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [BK.accentDeep, BK.accent]),
          borderRadius: BorderRadius.circular(BK.r20),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Row(children: [
            Icon(Icons.card_giftcard, color: Colors.white70, size: 16),
            SizedBox(width: 6),
            Text('AJAK TEMAN', style: TextStyle(color: Colors.white70, fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1.2)),
          ]),
          const SizedBox(height: 8),
          Text(
            d.referrerMonths == d.referredMonths
                ? 'Kalian berdua dapat ${d.referrerMonths} bulan gratis'
                : 'Kalian berdua dapat bulan gratis',
            style: const TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.w800, height: 1.2),
          ),
          const SizedBox(height: 6),
          Text(
            'Ajak pemilik usaha lain pakai Bookinaja. Begitu mereka berlangganan, langgananmu '
            'diperpanjang ${d.referrerMonths} bulan dan mereka juga dapat ${d.referredMonths} bulan gratis.',
            style: const TextStyle(color: Colors.white70, fontSize: 13, height: 1.4),
          ),
          if (_bonusValue(d).isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: .16),
                borderRadius: BorderRadius.circular(BK.rPill),
              ),
              child: Text('Bonusmu senilai ${_bonusValue(d)} per bisnis, sesuai paketmu',
                  style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
            ),
          ],
          if (!d.enabled) ...[
            const SizedBox(height: 8),
            const Text('Program sedang dijeda.', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
          ],
        ]),
      );

  Widget _codeCard(ReferralSummary d) => BKCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Expanded(child: Text('Kode undanganmu', style: BKText.title)),
            if (d.canChangeCode)
              TextButton.icon(
                onPressed: () => _changeCode(d),
                icon: const Icon(Icons.edit_outlined, size: 16),
                label: const Text('Ubah'),
              ),
          ]),
          const SizedBox(height: 8),
          InkWell(
            onTap: () => _copy(d.code, 'Kode'),
            borderRadius: BorderRadius.circular(BK.rSm),
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Row(children: [
                Expanded(
                  child: Text(d.code,
                      style: const TextStyle(
                          fontSize: 24, fontWeight: FontWeight.w800, color: BK.accent, letterSpacing: 2, fontFamily: 'monospace')),
                ),
                const Icon(Icons.copy, size: 18, color: BK.accent),
              ]),
            ),
          ),
          const SizedBox(height: 8),
          InkWell(
            onTap: () => _copy(d.link, 'Link'),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                const Icon(Icons.link, size: 16, color: BK.ink3),
                const SizedBox(width: 6),
                Expanded(child: Text(d.link, style: BKText.bodySm, overflow: TextOverflow.ellipsis)),
              ]),
            ),
          ),
          if (d.isOwnerMode && d.rewardOptions.length > 1) ...[
            const SizedBox(height: 6),
            InkWell(
              onTap: () => _pickRewardTenant(d),
              borderRadius: BorderRadius.circular(BK.rSm),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  border: Border.all(color: BK.line),
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Row(children: [
                  const Icon(Icons.storefront_outlined, size: 18, color: BK.ink3),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      const Text('Bonus masuk ke', style: BKText.hint),
                      Text(
                        d.rewardOptions
                            .firstWhere((o) => o.id == d.rewardTenantId,
                                orElse: () => (id: '', name: 'Pilih bisnis'))
                            .name,
                        style: BKText.bodyMd,
                      ),
                    ]),
                  ),
                  const Icon(Icons.expand_more, color: BK.ink3),
                ]),
              ),
            ),
          ],
          const SizedBox(height: 10),
          Row(children: [
            Expanded(
              child: FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: BK.live, padding: const EdgeInsets.symmetric(vertical: 13)),
                onPressed: () => _shareWa(d),
                icon: const Icon(Icons.chat_outlined, size: 18),
                label: const Text('Bagikan ke WA', style: TextStyle(fontWeight: FontWeight.w700)),
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton(
              style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 13, horizontal: 14)),
              onPressed: () => SharePlus.instance.share(ShareParams(text: _shareText(d))),
              child: const Icon(Icons.share_outlined, size: 18),
            ),
          ]),
        ]),
      );

  Widget _stats(ReferralSummary d) {
    Widget tile(String label, int value, {String? hint}) => Expanded(
          child: BKCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: BKText.caption),
              const SizedBox(height: 4),
              Text('$value', style: BKText.h2),
              if (hint != null) Text(hint, style: BKText.hint),
            ]),
          ),
        );
    return Column(children: [
      Row(children: [
        tile('Bisnis diajak', d.totalReferred),
        const SizedBox(width: 10),
        tile('Sudah berlangganan', d.totalSubscribed),
      ]),
      const SizedBox(height: 10),
      Row(children: [
        tile('Bulan gratis didapat', d.monthsEarned),
        const SizedBox(width: 10),
        tile('Bulan menunggu', d.monthsPending,
            hint: d.monthsPending > 0 ? 'Ditambah saat kamu berlangganan' : 'Sisa kuota ${d.quotaRemaining} bln'),
      ]),
    ]);
  }

  Widget _claimCard(ReferralSummary d) => BKCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Kode undangan untuk bisnismu', style: BKText.title),
          const SizedBox(height: 6),
          if (d.referredByName != null)
            Text('Kamu diundang oleh ${d.referredByName}. Bonus ${d.referredMonths} bulan diberikan otomatis '
                'di pembayaran langganan pertamamu.', style: BKText.body)
          else if (d.canClaim) ...[
            Text('Lupa isi kode saat daftar? Masukkan kode dari bisnis yang mengajakmu, '
                'kamu dapat bonus ${d.referredMonths} bulan saat berlangganan.', style: BKText.body),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(
                child: TextField(
                  controller: _claimCtrl,
                  maxLength: 16,
                  textCapitalization: TextCapitalization.characters,
                  inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[A-Za-z0-9]'))],
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(hintText: 'Contoh: WHITEBOX', counterText: '', isDense: true),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: _claiming || _clean(_claimCtrl.text).length < 4 ? null : _claim,
                child: _claiming
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Text('Pakai'),
              ),
            ]),
          ] else
            const Text('Program sedang dijeda.', style: BKText.body),
        ]),
      );

  Widget _howItWorks(ReferralSummary d) {
    Widget step(String n, String title, String sub) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            CircleAvatar(
              radius: 12,
              backgroundColor: BK.accentSoft,
              child: Text(n, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: BK.accent)),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyMd),
                Text(sub, style: BKText.caption),
              ]),
            ),
          ]),
        );
    return BKCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Cara kerjanya', style: BKText.title),
        const SizedBox(height: 10),
        step('1', 'Bagikan kode', 'Teman daftar lewat link atau ketik kodemu.'),
        step('2', 'Teman berlangganan', 'Hadiah aktif di pembayaran langganan pertama mereka.'),
        step('3', 'Kalian berdua dapat bonus',
            'Kamu +${d.referrerMonths} bln, mereka +${d.referredMonths} bln. Belum berlangganan? Bonusmu disimpan sampai kamu bayar.'),
        Text('Maks ${d.yearlyCap} bulan hadiah per 12 bulan. Bonus pengajak hanya untuk owner baru, '
            'bisnis tambahan dari owner yang sama tidak dihitung lagi.', style: BKText.hint),
      ]),
    );
  }

  Widget _list(ReferralSummary d) => BKCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Bisnis yang kamu ajak', style: BKText.title),
          const SizedBox(height: 8),
          if (d.items.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Center(child: Text('Belum ada. Bagikan kodemu ke sesama pemilik usaha.', style: BKText.caption)),
            )
          else
            for (final it in d.items)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(it.name, style: BKText.bodyMd, overflow: TextOverflow.ellipsis),
                      if (it.joinedAt != null)
                        Text(
                            'Bergabung ${it.joinedAt!.day}/${it.joinedAt!.month}/${it.joinedAt!.year}'
                            '${d.rewardOptions.length > 1 && it.viaName.isNotEmpty ? ' · bonus ke ${it.viaName}' : ''}',
                            style: BKText.hint),
                    ]),
                  ),
                  _badge(it),
                ]),
              ),
        ]),
      );

  Widget _badge(ReferredBusiness it) {
    final (String text, Color fg, Color bg) = switch (it.creditStatus) {
      'applied' => ('+${it.creditMonths} bln didapat', BK.live, BK.liveSoft),
      'pending' => ('+${it.creditMonths} bln menunggu', BK.pend, BK.pendSoft),
      'capped' => ('Kuota penuh', BK.ink3, BK.card2),
      'repeat' => ('Bisnis tambahan', BK.ink3, BK.card2),
      _ => (it.subscriptionStatus == 'trial' ? 'Masih trial' : 'Belum berlangganan', BK.ink3, BK.card2),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.r20)),
      child: Text(text, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: fg)),
    );
  }
}
