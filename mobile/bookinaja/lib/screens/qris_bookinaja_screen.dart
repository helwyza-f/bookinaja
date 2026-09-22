import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/qris_bookinaja.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../ui/mascot.dart';

/// Pengelolaan QRIS Bookinaja platform-managed untuk tenant: ringkasan biaya,
/// rekening payout, persetujuan Terms & Conditions, dan aktivasi metode. Saldo
/// & penarikan dipisah ke layar Saldo Bookinaja agar sejalan dengan web.
class QrisBookinajaScreen extends StatefulWidget {
  const QrisBookinajaScreen({super.key});

  @override
  State<QrisBookinajaScreen> createState() => _QrisBookinajaScreenState();
}

class _QrisBookinajaScreenState extends State<QrisBookinajaScreen> {
  late final SettingsRepository _repo;

  bool _loading = true;
  String? _error;
  bool _busy = false;

  bool _active = false;
  QrisServiceTerms? _terms;
  bool _acceptChecked = false;

  final _bank = TextEditingController();
  final _accName = TextEditingController();
  final _accNumber = TextEditingController();

  static const int _mdrBps = 70; // 0,70%

  @override
  void initState() {
    super.initState();
    _repo = context.read<SettingsRepository>();
    _load();
  }

  @override
  void dispose() {
    _bank.dispose();
    _accName.dispose();
    _accNumber.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final methods = await _repo.getPaymentMethods();
      final active = methods.any((m) => m.isBookinajaManaged && m.isActive);
      final terms = await _repo.getActiveQrisTerms();
      final account = await _repo.getBookinajaPayoutAccount();
      if (!mounted) return;
      setState(() {
        _active = active;
        _terms = terms;
        _bank.text = account.bankName;
        _accName.text = account.accountName;
        _accNumber.text = account.accountNumber;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  bool get _accountComplete =>
      _bank.text.trim().isNotEmpty &&
      _accName.text.trim().isNotEmpty &&
      _accNumber.text.trim().isNotEmpty;
  bool get _consented => _terms?.accepted == true;
  bool get _canActivate => _accountComplete && _consented;

  int _estimateNet(int gross) {
    final mdr = (gross * _mdrBps / 10000).round();
    final net = gross - mdr;
    return net < 0 ? 0 : net;
  }

  Future<void> _saveAccount() async {
    setState(() => _busy = true);
    final t = BkToast.loading(context, 'Menyimpan rekening…');
    try {
      final saved = await _repo.updateBookinajaPayoutAccount(
        bankName: _bank.text.trim(),
        accountName: _accName.text.trim(),
        accountNumber: _accNumber.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _bank.text = saved.bankName;
        _accName.text = saved.accountName;
        _accNumber.text = saved.accountNumber;
      });
      t.success('Rekening payout tersimpan');
    } catch (e) {
      t.error('Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _acceptTerms() async {
    final terms = _terms;
    if (terms == null) return;
    setState(() => _busy = true);
    final t = BkToast.loading(context, 'Menyimpan persetujuan…');
    try {
      final updated = await _repo.acceptActiveQrisTerms(
        'Menyetujui ${terms.title} versi ${terms.version}',
      );
      if (!mounted) return;
      setState(() {
        _terms = updated;
        _acceptChecked = false;
      });
      t.success('Terms & Conditions disetujui');
    } catch (e) {
      t.error('Gagal menyimpan persetujuan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleActive(bool value) async {
    if (value && !_canActivate) {
      BkToast.warning(
        context,
        'Lengkapi dulu',
        subtitle: 'Rekening payout dan persetujuan T&C wajib sebelum aktivasi.',
      );
      return;
    }
    setState(() => _busy = true);
    final t = BkToast.loading(
      context,
      value ? 'Mengaktifkan…' : 'Menonaktifkan…',
    );
    try {
      await _repo.setBookinajaQrisActive(value);
      if (!mounted) return;
      setState(() => _active = value);
      t.success(
        value ? 'QRIS Bookinaja diaktifkan' : 'QRIS Bookinaja dinonaktifkan',
      );
    } catch (e) {
      t.error('Gagal mengubah status', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('QRIS Bookinaja', style: BKText.title),
      ),
      body: _loading
          ? const LoadingList()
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
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
              children: [
                _introCard(),
                const SizedBox(height: 12),
                _feeCard(),
                const SizedBox(height: 12),
                _payoutCard(),
                const SizedBox(height: 12),
                _termsCard(),
                const SizedBox(height: 12),
                _activationCard(),
              ],
            ),
    );
  }

  Widget _introCard() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'QRIS Bookinaja',
                style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800),
              ),
            ),
            _statusChip(_active),
          ],
        ),
        const SizedBox(height: 6),
        Text(
          'QR dan identitas provider dikelola Bookinaja. Pembayaran diverifikasi '
          'manual oleh tim Bookinaja, saldo masuk ke dompet Bookinaja Anda, lalu '
          'dapat ditarik ke rekening payout (payout maks. H+1 hari kerja).',
          style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
        ),
      ],
    ),
  );

  Widget _statusChip(bool on) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
    decoration: BoxDecoration(
      color: on ? BK.live.withValues(alpha: 0.14) : BK.card2,
      borderRadius: BorderRadius.circular(BK.rSm),
    ),
    child: Text(
      on ? 'Aktif' : 'Nonaktif',
      style: BKText.small.copyWith(
        color: on ? BK.live : BK.ink3,
        fontWeight: FontWeight.w700,
      ),
    ),
  );

  Widget _feeCard() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Ringkasan biaya (pilot)',
          style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 10),
        _rowKV('MDR provider', '${(_mdrBps / 100).toStringAsFixed(2)}%'),
        _rowKV('Platform fee Bookinaja', 'Rp0'),
        const Divider(height: 18, color: BK.line),
        _rowKV(
          'Contoh: bayar Rp${rupiah(100000)} → diterima',
          'Rp${rupiah(_estimateNet(100000))}',
        ),
        const SizedBox(height: 8),
        Text(
          'Saldo yang diterima adalah nominal bersih setelah MDR provider. Biaya '
          'settlement provider ditanggung Bookinaja selama pilot.',
          style: BKText.captionN.copyWith(color: BK.ink3, height: 1.4),
        ),
      ],
    ),
  );

  Widget _rowKV(String k, String v) => Padding(
    padding: const EdgeInsets.only(bottom: 6),
    child: Row(
      children: [
        Expanded(
          child: Text(k, style: BKText.bodySmN.copyWith(color: BK.ink2)),
        ),
        Text(v, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
      ],
    ),
  );

  Widget _payoutCard() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Rekening payout',
                style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
            Text(
              _accountComplete ? 'Lengkap' : 'Wajib untuk aktivasi',
              style: BKText.small.copyWith(
                color: _accountComplete ? BK.live : BK.pend,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        _field('Nama bank', _bank, hint: 'Contoh: BCA'),
        const SizedBox(height: 10),
        _field('Atas nama', _accName, hint: 'Nama pemilik rekening'),
        const SizedBox(height: 10),
        _field(
          'Nomor rekening',
          _accNumber,
          hint: 'Nomor rekening tujuan',
          keyboard: TextInputType.number,
        ),
        const SizedBox(height: 12),
        Align(
          alignment: Alignment.centerRight,
          child: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: _busy ? null : _saveAccount,
            child: const Text('Simpan rekening'),
          ),
        ),
      ],
    ),
  );

  Widget _termsCard() {
    final terms = _terms;
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Terms & Conditions',
                  style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              if (_consented)
                Text(
                  'Disetujui',
                  style: BKText.small.copyWith(
                    color: BK.live,
                    fontWeight: FontWeight.w700,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8),
          if (terms == null)
            Text(
              'Terms & Conditions belum diterbitkan. Aktivasi tersedia setelah dokumen '
              'diterbitkan tim Bookinaja.',
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
            )
          else ...[
            Text(
              '${terms.title} · versi ${terms.version}',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w600),
            ),
            if (terms.effectiveAt.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text(
                  'Berlaku sejak ${_fmtDate(terms.effectiveAt)}',
                  style: BKText.captionN.copyWith(color: BK.ink3),
                ),
              ),
            if (terms.contentText.isNotEmpty) ...[
              const SizedBox(height: 8),
              Container(
                constraints: const BoxConstraints(maxHeight: 220),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: BK.card2,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: SingleChildScrollView(
                  child: Text(
                    terms.contentText,
                    style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
                  ),
                ),
              ),
            ],
            if (!_consented) ...[
              const SizedBox(height: 10),
              InkWell(
                onTap: _busy
                    ? null
                    : () => setState(() => _acceptChecked = !_acceptChecked),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      _acceptChecked
                          ? Icons.check_box_rounded
                          : Icons.check_box_outline_blank_rounded,
                      color: _acceptChecked ? BK.accent : BK.ink3,
                      size: 22,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Saya membaca dan menyetujui Terms & Conditions QRIS Bookinaja '
                        'versi ${terms.version} atas nama tenant ini.',
                        style: BKText.bodySmN.copyWith(
                          color: BK.ink2,
                          height: 1.4,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              Align(
                alignment: Alignment.centerRight,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: (!_acceptChecked || _busy) ? null : _acceptTerms,
                  child: const Text('Setujui'),
                ),
              ),
            ],
          ],
        ],
      ),
    );
  }

  Widget _activationCard() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Aktivasi metode',
                    style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _canActivate
                        ? 'Semua syarat terpenuhi. Aktifkan untuk menampilkan ke customer.'
                        : 'Lengkapi rekening payout dan setujui T&C untuk mengaktifkan.',
                    style: BKText.captionN.copyWith(
                      color: BK.ink3,
                      height: 1.4,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Switch.adaptive(
              value: _active,
              activeThumbColor: BK.accent,
              onChanged: (_busy || (!_active && !_canActivate))
                  ? null
                  : _toggleActive,
            ),
          ],
        ),
      ],
    ),
  );

  String _fmtDate(String iso) {
    final d = DateTime.tryParse(iso);
    if (d == null) return iso;
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'Mei',
      'Jun',
      'Jul',
      'Agu',
      'Sep',
      'Okt',
      'Nov',
      'Des',
    ];
    final l = d.toLocal();
    return '${l.day} ${months[l.month - 1]} ${l.year}';
  }

  Widget _field(
    String label,
    TextEditingController controller, {
    String? hint,
    TextInputType? keyboard,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: BKText.hint.copyWith(
            fontWeight: FontWeight.w700,
            color: BK.ink2,
          ),
        ),
        const SizedBox(height: 5),
        TextField(
          controller: controller,
          keyboardType: keyboard,
          inputFormatters: keyboard == TextInputType.number
              ? [FilteringTextInputFormatter.digitsOnly]
              : null,
          onChanged: (_) => setState(() {}),
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: BKText.bodySmN,
            isDense: true,
            filled: true,
            fillColor: BK.card2,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 12,
              vertical: 12,
            ),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.accent),
            ),
          ),
        ),
      ],
    );
  }
}
