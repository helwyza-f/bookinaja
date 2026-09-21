import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/qris_bookinaja.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../ui/mascot.dart';

/// Pengelolaan QRIS Bookinaja platform-managed untuk tenant:
/// ringkasan biaya, rekening payout, persetujuan Terms & Conditions,
/// aktivasi metode, saldo payable, serta pengajuan & pembatalan penarikan.
class QrisBookinajaScreen extends StatefulWidget {
  const QrisBookinajaScreen({super.key});

  @override
  State<QrisBookinajaScreen> createState() => _QrisBookinajaScreenState();
}

class _QrisBookinajaScreenState extends State<QrisBookinajaScreen> {
  late final SettingsRepository _repo;
  Timer? _refreshTimer;
  StreamSubscription<RealtimeEvent>? _realtimeSub;

  bool _loading = true;
  String? _error;
  bool _busy = false;

  bool _active = false;
  QrisServiceTerms? _terms;
  BookinajaBalance _balance = const BookinajaBalance();
  List<BookinajaWithdrawal> _withdrawals = const [];
  List<BookinajaBalanceTransaction> _transactions = const [];
  bool _acceptChecked = false;

  final _bank = TextEditingController();
  final _accName = TextEditingController();
  final _accNumber = TextEditingController();
  final _amount = TextEditingController();
  final _note = TextEditingController();

  static const int _mdrBps = 70; // 0,70%

  @override
  void initState() {
    super.initState();
    _repo = context.read<SettingsRepository>();
    _load();
    _realtimeSub = RealtimeBus.instance.events.listen((event) {
      if (event.type.toLowerCase().startsWith('finance.')) {
        _load(silent: true);
      }
    });
    _refreshTimer = Timer.periodic(
      const Duration(seconds: 10),
      (_) => _load(silent: true),
    );
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    _realtimeSub?.cancel();
    _bank.dispose();
    _accName.dispose();
    _accNumber.dispose();
    _amount.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      // Data finansial: selalu di-refresh (berubah lewat event finance/timer).
      final balance = await _repo.getBookinajaBalance();
      final withdrawals = await _repo.getBookinajaWithdrawals();
      final transactions = await _repo.getBookinajaBalanceTransactions();
      // Pengaturan (metode/terms/rekening) hanya diambil saat full load: tak
      // berubah oleh event finance, dan me-reload teks rekening pada refresh
      // diam-diam akan MENIMPA input owner yang sedang mengetik.
      bool? active;
      QrisServiceTerms? terms;
      BookinajaPayoutAccount? account;
      if (!silent) {
        final methods = await _repo.getPaymentMethods();
        active = methods.any((m) => m.isBookinajaManaged && m.isActive);
        terms = await _repo.getActiveQrisTerms();
        account = await _repo.getBookinajaPayoutAccount();
      }
      if (!mounted) return;
      setState(() {
        _balance = balance;
        _withdrawals = withdrawals;
        _transactions = transactions;
        if (!silent) {
          _active = active!;
          _terms = terms;
          _bank.text = account!.bankName;
          _accName.text = account.accountName;
          _accNumber.text = account.accountNumber;
        }
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      if (silent) return;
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

  Future<void> _submitWithdrawal() async {
    final amount =
        int.tryParse(_amount.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
    if (amount <= 0) {
      BkToast.warning(context, 'Masukkan nominal penarikan');
      return;
    }
    if (amount > _balance.available) {
      BkToast.warning(context, 'Nominal melebihi saldo tersedia');
      return;
    }
    setState(() => _busy = true);
    final t = BkToast.loading(context, 'Mengirim pengajuan…');
    try {
      await _repo.createBookinajaWithdrawal(amount, _note.text.trim());
      _amount.clear();
      _note.clear();
      t.success('Pengajuan penarikan dikirim');
      await _load();
    } catch (e) {
      t.error('Gagal mengajukan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cancelWithdrawal(BookinajaWithdrawal w) async {
    setState(() => _busy = true);
    final t = BkToast.loading(context, 'Membatalkan…');
    try {
      await _repo.cancelBookinajaWithdrawal(w.id);
      t.success('Penarikan dibatalkan');
      await _load();
    } catch (e) {
      t.error('Gagal membatalkan', subtitle: '$e');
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
                const SizedBox(height: 18),
                _section('SALDO BOOKINAJA'),
                _balanceCard(),
                const SizedBox(height: 12),
                _transactionHistory(),
                const SizedBox(height: 12),
                _withdrawFormCard(),
                const SizedBox(height: 12),
                _withdrawHistory(),
              ],
            ),
    );
  }

  Widget _section(String label) => Padding(
    padding: const EdgeInsets.only(bottom: 9, top: 2),
    child: Text(
      label,
      style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1),
    ),
  );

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

  Widget _balanceCard() => BKCard(
    child: Row(
      children: [
        _balanceStat('Tersedia', _balance.available, BK.live),
        _vDivider(),
        _balanceStat('Dalam proses', _balance.reserved, BK.pend),
        _vDivider(),
        _balanceStat('Sudah dibayar', _balance.totalPaidOut, BK.ink),
      ],
    ),
  );

  Widget _vDivider() => Container(width: 1, height: 38, color: BK.line);

  Widget _balanceStat(String label, int value, Color color) => Expanded(
    child: Column(
      children: [
        Text(label, style: BKText.captionN.copyWith(color: BK.ink3)),
        const SizedBox(height: 4),
        Text(
          'Rp${rupiah(value)}',
          textAlign: TextAlign.center,
          style: BKText.bodyN.copyWith(
            fontWeight: FontWeight.w800,
            color: color,
          ),
        ),
      ],
    ),
  );

  Widget _withdrawFormCard() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Ajukan penarikan',
          style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 10),
        _field(
          'Nominal (Rp)',
          _amount,
          hint: '0',
          keyboard: TextInputType.number,
        ),
        const SizedBox(height: 6),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: _balance.available <= 0
                ? null
                : () => setState(() => _amount.text = '${_balance.available}'),
            child: Text(
              'Tarik semua (Rp${rupiah(_balance.available)})',
              style: BKText.bodySm.copyWith(color: BK.accent),
            ),
          ),
        ),
        const SizedBox(height: 4),
        _field(
          'Catatan (opsional)',
          _note,
          hint: 'Catatan untuk tim Bookinaja',
        ),
        const SizedBox(height: 12),
        Align(
          alignment: Alignment.centerRight,
          child: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: (_busy || _balance.available <= 0)
                ? null
                : _submitWithdrawal,
            child: const Text('Ajukan penarikan'),
          ),
        ),
      ],
    ),
  );

  Widget _transactionHistory() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Transaksi saldo',
          style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 8),
        if (_transactions.isEmpty)
          Text(
            'Belum ada pembayaran QRIS terverifikasi.',
            style: BKText.bodySmN.copyWith(color: BK.ink3),
          )
        else
          for (final item in _transactions)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          item.referenceCode,
                          style: BKText.bodySm.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          'Bruto Rp${rupiah(item.grossAmount)} · MDR Rp${rupiah(item.providerFee)}',
                          style: BKText.captionN.copyWith(color: BK.ink3),
                        ),
                        if (item.reservedAmount > 0 || item.paidOutAmount > 0)
                          Text(
                            'Ditahan Rp${rupiah(item.reservedAmount)} · dibayar Rp${rupiah(item.paidOutAmount)}',
                            style: BKText.captionN.copyWith(color: BK.ink3),
                          ),
                      ],
                    ),
                  ),
                  Text(
                    '+Rp${rupiah(item.netAmount)}',
                    style: BKText.bodySm.copyWith(
                      color: BK.live,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ],
              ),
            ),
      ],
    ),
  );

  Widget _withdrawHistory() {
    if (_withdrawals.isEmpty) {
      return BKCard(
        child: Text(
          'Belum ada pengajuan penarikan.',
          style: BKText.bodySmN.copyWith(color: BK.ink3),
        ),
      );
    }
    return Column(
      children: [
        for (final w in _withdrawals)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: BKCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Rp${rupiah(w.amount)}',
                          style: BKText.bodyLg.copyWith(
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      Text(
                        w.statusLabel,
                        style: BKText.small.copyWith(
                          color: w.isPending ? BK.pend : BK.ink3,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${w.bankName} · ${w.accountNumber} · ${w.accountName}',
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                  if (w.requestedAt.isNotEmpty)
                    Text(
                      'Diajukan ${_fmtDate(w.requestedAt)}',
                      style: BKText.captionN.copyWith(color: BK.ink3),
                    ),
                  if (w.adminNote.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        'Catatan admin: ${w.adminNote}',
                        style: BKText.captionN.copyWith(color: BK.ink2),
                      ),
                    ),
                  if (w.payoutReference.isNotEmpty)
                    Text(
                      'Ref payout: ${w.payoutReference}',
                      style: BKText.captionN.copyWith(color: BK.ink3),
                    ),
                  if (w.isPending) ...[
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerRight,
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: BK.crit,
                          side: const BorderSide(color: BK.crit),
                        ),
                        onPressed: _busy ? null : () => _cancelWithdrawal(w),
                        child: const Text('Batalkan'),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
      ],
    );
  }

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
