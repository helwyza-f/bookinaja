import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/qris_bookinaja.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../ui/mascot.dart';

/// Saldo Bookinaja tenant: saldo payable hasil pembayaran QRIS Bookinaja
/// (setelah MDR provider), riwayat transaksi saldo, serta pengajuan &
/// pembatalan penarikan ke rekening payout. Dipisah dari layar QRIS Bookinaja
/// (yang mengatur rekening, T&C, dan aktivasi) agar sejalan dengan web.
class SaldoBookinajaScreen extends StatefulWidget {
  const SaldoBookinajaScreen({super.key});

  @override
  State<SaldoBookinajaScreen> createState() => _SaldoBookinajaScreenState();
}

class _SaldoBookinajaScreenState extends State<SaldoBookinajaScreen> {
  late final SettingsRepository _repo;
  Timer? _refreshTimer;
  StreamSubscription<RealtimeEvent>? _realtimeSub;

  bool _loading = true;
  String? _error;
  bool _busy = false;

  BookinajaBalance _balance = const BookinajaBalance();
  List<BookinajaWithdrawal> _withdrawals = const [];
  List<BookinajaBalanceTransaction> _transactions = const [];

  bool _showWithdraw = false; // form penarikan disembunyikan sampai diminta
  BookinajaAutoWithdraw _auto = const BookinajaAutoWithdraw(); // tersimpan
  BookinajaAutoWithdraw _autoDraft = const BookinajaAutoWithdraw(); // diedit

  final _amount = TextEditingController();
  final _note = TextEditingController();

  static const List<int> _intervalOptions = [1, 3, 7, 14, 30];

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
      final balance = await _repo.getBookinajaBalance();
      final withdrawals = await _repo.getBookinajaWithdrawals();
      final transactions = await _repo.getBookinajaBalanceTransactions();
      // Setelan auto-tarik hanya diambil saat full load (tak berubah oleh event
      // finance) agar refresh senyap tak menimpa pilihan yang sedang diubah.
      BookinajaAutoWithdraw? auto;
      if (!silent) {
        auto = await _repo.getAutoWithdrawSettings();
      }
      if (!mounted) return;
      setState(() {
        _balance = balance;
        _withdrawals = withdrawals;
        _transactions = transactions;
        if (auto != null) {
          _auto = auto;
          _autoDraft = auto;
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
      if (mounted) setState(() => _showWithdraw = false);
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
        title: const Text('Saldo Bookinaja', style: BKText.title),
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
                _balanceCard(),
                const SizedBox(height: 12),
                _autoWithdrawCard(),
                const SizedBox(height: 12),
                _withdrawSection(),
                const SizedBox(height: 18),
                _section('RIWAYAT PENARIKAN'),
                _withdrawHistory(),
                const SizedBox(height: 18),
                _section('TRANSAKSI SALDO'),
                _transactionHistory(),
              ],
            ),
    );
  }

  Widget _introCard() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Saldo Bookinaja',
          style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        Text(
          'Saldo hasil pembayaran QRIS Bookinaja setelah MDR provider. Ajukan '
          'penarikan ke rekening payout Anda; payout diproses maksimal H+1 hari '
          'kerja. Atur rekening payout di menu QRIS Bookinaja.',
          style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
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

  bool get _autoDirty =>
      _autoDraft.enabled != _auto.enabled ||
      _autoDraft.intervalDays != _auto.intervalDays ||
      _autoDraft.minAmount != _auto.minAmount;

  Future<void> _saveAuto() async {
    setState(() => _busy = true);
    final t = BkToast.loading(context, 'Menyimpan…');
    try {
      final saved = await _repo.updateAutoWithdrawSettings(
        enabled: _autoDraft.enabled,
        intervalDays: _autoDraft.intervalDays,
        minAmount: _autoDraft.minAmount,
      );
      if (!mounted) return;
      setState(() {
        _auto = saved;
        _autoDraft = saved;
      });
      t.success(
        saved.enabled ? 'Auto-tarik aktif' : 'Auto-tarik dinonaktifkan',
      );
    } catch (e) {
      t.error('Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _autoWithdrawCard() => BKCard(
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
                    'Tarik saldo otomatis',
                    style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Sistem membuat pengajuan penarikan terjadwal secara otomatis; '
                    'transfer diproses tim Bookinaja.',
                    style: BKText.captionN.copyWith(color: BK.ink3, height: 1.4),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Switch.adaptive(
              value: _autoDraft.enabled,
              activeThumbColor: BK.accent,
              onChanged: _busy
                  ? null
                  : (v) =>
                        setState(() => _autoDraft = _autoDraft.copyWith(enabled: v)),
            ),
          ],
        ),
        if (_autoDraft.enabled) ...[
          const Divider(height: 20, color: BK.line),
          Text(
            'Setiap',
            style: BKText.hint.copyWith(
              fontWeight: FontWeight.w700,
              color: BK.ink2,
            ),
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            children: [
              for (final d in _intervalOptions)
                ChoiceChip(
                  label: Text(d == 1 ? 'Tiap hari' : '$d hari'),
                  selected: _autoDraft.intervalDays == d,
                  onSelected: _busy
                      ? null
                      : (_) => setState(
                          () => _autoDraft = _autoDraft.copyWith(intervalDays: d),
                        ),
                  selectedColor: BK.accentSoft,
                  labelStyle: BKText.bodySm.copyWith(
                    color: _autoDraft.intervalDays == d ? BK.accent : BK.ink2,
                    fontWeight: FontWeight.w700,
                  ),
                  backgroundColor: BK.card2,
                  side: BorderSide(
                    color: _autoDraft.intervalDays == d ? BK.accent : BK.line,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            'Hanya tarik bila saldo minimal',
            style: BKText.hint.copyWith(
              fontWeight: FontWeight.w700,
              color: BK.ink2,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            'Rp${rupiah(_autoDraft.minAmount)}',
            style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800),
          ),
          Slider(
            value: _autoDraft.minAmount.clamp(50000, 500000).toDouble(),
            min: 50000,
            max: 500000,
            divisions: 9,
            activeColor: BK.accent,
            label: 'Rp${rupiah(_autoDraft.minAmount)}',
            onChanged: _busy
                ? null
                : (v) => setState(
                    () => _autoDraft = _autoDraft.copyWith(minAmount: v.round()),
                  ),
          ),
          if (_auto.enabled && _auto.nextRunAt.isNotEmpty) ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Text(
                'Pengajuan berikutnya dibuat otomatis pada ${_fmtDate(_auto.nextRunAt)}. '
                'Transfer diproses tim Bookinaja maksimal H+1 hari kerja setelah pengajuan.',
                style: BKText.captionN.copyWith(color: BK.ink2, height: 1.4),
              ),
            ),
          ],
        ],
        if (_autoDirty) ...[
          const SizedBox(height: 6),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: _busy ? null : _saveAuto,
              child: const Text('Simpan pengaturan'),
            ),
          ),
        ],
      ],
    ),
  );

  Widget _section(String label) => Padding(
    padding: const EdgeInsets.only(bottom: 9, top: 2),
    child: Text(
      label,
      style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1),
    ),
  );

  /// Penarikan: hanya tombol sampai owner memang ingin menarik, lalu form
  /// muncul. Menjaga layar tetap ringkas — kebanyakan kunjungan hanya melihat
  /// saldo, bukan menarik.
  Widget _withdrawSection() {
    if (!_showWithdraw) {
      return SizedBox(
        width: double.infinity,
        child: FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: BK.accent,
            padding: const EdgeInsets.symmetric(vertical: 14),
          ),
          onPressed: _balance.available <= 0
              ? null
              : () => setState(() => _showWithdraw = true),
          icon: const Icon(Icons.account_balance_outlined, size: 20),
          label: Text(
            _balance.available <= 0
                ? 'Belum ada saldo untuk ditarik'
                : 'Ajukan penarikan saldo',
          ),
        ),
      );
    }
    return _withdrawFormCard();
  }

  Widget _withdrawFormCard() => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Ajukan penarikan',
                style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
            IconButton(
              visualDensity: VisualDensity.compact,
              onPressed: _busy
                  ? null
                  : () => setState(() => _showWithdraw = false),
              icon: const Icon(Icons.close_rounded, size: 20, color: BK.ink3),
            ),
          ],
        ),
        const SizedBox(height: 4),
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

  Widget _transactionHistory() {
    if (_transactions.isEmpty) {
      return BKCard(
        child: Text(
          'Belum ada pembayaran QRIS masuk.',
          style: BKText.bodySmN.copyWith(color: BK.ink3),
        ),
      );
    }
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(
        children: [
          for (int i = 0; i < _transactions.length; i++) ...[
            if (i > 0) const Divider(height: 1, color: BK.line),
            _transactionRow(_transactions[i]),
          ],
        ],
      ),
    );
  }

  Widget _transactionRow(BookinajaBalanceTransaction item) {
    final date = item.createdAt.isNotEmpty ? _fmtDate(item.createdAt) : '';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.sourceLabel,
                  style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 2),
                Text(
                  [
                    if (date.isNotEmpty) date,
                    'biaya Rp${rupiah(item.providerFee)}',
                  ].join(' · '),
                  style: BKText.captionN.copyWith(color: BK.ink3),
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Text(
            '+Rp${rupiah(item.netAmount)}',
            style: BKText.bodySm.copyWith(
              color: BK.live,
              fontWeight: FontWeight.w800,
            ),
          ),
        ],
      ),
    );
  }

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
                      _withdrawStatusChip(w.status, w.statusLabel),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${w.bankName} · ${w.accountNumber} · ${w.accountName}',
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                  if (w.requestedAt.isNotEmpty)
                    Text(
                      'Diajukan ${_fmtDateTime(w.requestedAt)}',
                      style: BKText.captionN.copyWith(color: BK.ink3),
                    ),
                  if ((w.paidOutAt ?? '').isNotEmpty)
                    Text(
                      'Dibayar ${_fmtDateTime(w.paidOutAt!)}',
                      style: BKText.captionN.copyWith(color: BK.live),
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
                  if (w.payoutProofUrl.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: InkWell(
                        onTap: () => _openUrl(w.payoutProofUrl),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.receipt_long_outlined,
                              size: 15,
                              color: BK.accent,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              'Lihat bukti transfer',
                              style: BKText.bodySm.copyWith(
                                color: BK.accent,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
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

  Widget _withdrawStatusChip(String status, String label) {
    final (Color fg, Color bg) = switch (status.toLowerCase()) {
      'pending' => (BK.pend, BK.pend.withValues(alpha: 0.14)),
      'processing' => (BK.accent, BK.accentSoft),
      'paid_out' => (BK.live, BK.live.withValues(alpha: 0.14)),
      'rejected' => (BK.crit, BK.crit.withValues(alpha: 0.12)),
      'cancelled' => (BK.ink3, BK.card2),
      _ => (BK.ink3, BK.card2),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(BK.rSm),
      ),
      child: Text(
        label,
        style: BKText.small.copyWith(color: fg, fontWeight: FontWeight.w700),
      ),
    );
  }

  Future<void> _openUrl(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
      if (mounted) BkToast.error(context, 'Tidak bisa membuka bukti');
    }
  }

  String _fmtDateTime(String iso) {
    final d = DateTime.tryParse(iso);
    if (d == null) return iso;
    final l = d.toLocal();
    final hh = l.hour.toString().padLeft(2, '0');
    final mm = l.minute.toString().padLeft(2, '0');
    return '${_fmtDate(iso)} $hh:$mm';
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
