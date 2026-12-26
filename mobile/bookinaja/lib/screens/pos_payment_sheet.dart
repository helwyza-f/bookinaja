import 'dart:io';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../models/customer_payment.dart';
import '../models/pos_order.dart';
import 'customer/dynamic_qris_screen.dart';
import '../state/pos_controller.dart';
import '../state/cash_controller.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../ui/image_source_sheet.dart';
import '../utils/money_input.dart';
import '../widgets/qris_claim_sheet.dart';
import '../utils/biz_time.dart';

/// Hasil dari [PosPaymentSheet] saat pembayaran berhasil.
class PosPaymentOutcome {
  /// true = bon dibiarkan terbuka (prabayar); false = bayar & tutup.
  final bool keptOpen;
  /// Uang tunai diterima (untuk struk & kembalian); null bila non-tunai.
  final int? cashReceived;
  /// Label metode bayar terpilih (untuk baris struk).
  final String methodLabel;
  const PosPaymentOutcome({required this.keptOpen, this.cashReceived, this.methodLabel = ''});
}

/// Sheet pembayaran kasir - dipakai dua tempat dengan UI yang sama:
/// - dari **keranjang** ([orderId] == null): buat order lalu lunasi.
/// - dari **detail pesanan terbuka** ([orderId] != null): lunasi order yang ada.
///
/// Metode dibatasi ke tunai + manual (butuh/boleh bukti) - metode gateway
/// online tidak ditampilkan di kasir. Menyediakan uang-diterima (tunai) dan
/// unggah bukti (manual), plus switch "bon tetap terbuka" (prabayar).
///
/// Pop dengan [PosPaymentOutcome] saat sukses; null bila dibatalkan.
class PosPaymentSheet extends StatefulWidget {
  final int total;
  final List<PosPaymentMethod> methods;
  final String? orderId;
  /// Pesanan pakai meja → default bon tetap terbuka setelah bayar (dilacak
  /// sampai "Sudah diantar"). null = baca dari keranjang kasir.
  final bool? hasTable;
  const PosPaymentSheet({super.key, required this.total, required this.methods, this.orderId, this.hasTable});

  @override
  State<PosPaymentSheet> createState() => _PosPaymentSheetState();
}

class _PosPaymentSheetState extends State<PosPaymentSheet> {
  PosPaymentMethod? _method;
  bool _keepOpen = false;
  bool _busy = false;
  /// Pesanan yg sempat dibuatkan QR otomatis di sheet ini (bisa lunas belakangan).
  String? _qrOrderId;
  DateTime? _qrExpiresAt;
  bool _showNote = false; // catatan manual dikolaps sampai diminta
  final _cashCtrl = TextEditingController();
  final _noteCtrl = TextEditingController();
  String? _proofPath;

  late final List<PosPaymentMethod> _methods = _buildMethods(widget.methods);

  @override
  void initState() {
    super.initState();
    _method = _methods.isNotEmpty ? _methods.first : null;
    _keepOpen = widget.hasTable ?? context.read<PosController>().hasTable;
  }

  @override
  void dispose() {
    _cashCtrl.dispose();
    _noteCtrl.dispose();
    super.dispose();
  }

  // Kasir hanya menerima tunai + metode manual (butuh bukti). Pastikan tunai selalu ada.
  List<PosPaymentMethod> _buildMethods(List<PosPaymentMethod> source) {
    final list = source
        // Channel online hanya menyaring halaman bayar pelanggan; di kasir semua
        // metode manual aktif boleh dicatat (mis. pelanggan transfer di tempat).
        .where((m) => m.isAutoQris || ((m.isCash || m.isManual) && !m.isBookinajaManaged))
        .toList();
    if (!list.any((m) => m.isCash)) {
      list.insert(0, const PosPaymentMethod(code: 'cash', label: 'Tunai', category: 'cash', verificationType: 'cash'));
    }
    list.sort((a, b) => (a.isCash ? 0 : 1).compareTo(b.isCash ? 0 : 1));
    return list;
  }

  int get _cashReceived => parseThousands(_cashCtrl.text);
  int get _change => (_cashReceived - widget.total);

  /// Boleh konfirmasi bila metode terpilih dan - khusus tunai bayar-tutup -
  /// uang yang diketik tidak kurang dari tagihan (kosong = tak dilacak, boleh).
  bool get _canConfirm {
    if (_method == null) return false;
    if (_method!.isCash && !_keepOpen && _cashReceived > 0 && _change < 0) return false;
    return true;
  }

  Future<void> _confirm() async {
    final ctrl = context.read<PosController>();
    final cash = context.read<CashController>();
    final m = _method!;

    // QR tadi ternyata sudah dibayar pelanggan → selesaikan sbg QRIS, jangan
    // tagih ulang dgn metode lain (cegah bayar dobel / error "sudah lunas").
    if (await _qrAlreadyPaid(ctrl)) return;
    if (!mounted) return;

    // Konfirmasi lembut (bukan blokir): settle TUNAI tapi sesi kas belum dibuka
    // → penjualan tak masuk rekonsiliasi laci & tutup buku. Tawarkan buka kas
    // dulu; kasir tetap boleh lanjut tanpa kas.
    if (m.isCash && cash.sessionEnabled && cash.session == null) {
      final action = await _promptNoCashSession();
      if (!mounted || action == 'cancel') return;
      if (action == 'open') {
        final opened = await _openCashSessionFlow(cash);
        if (!mounted || !opened) return;
      }
    }

    if (m.isAutoQris) return _confirmAutoQris(ctrl);

    final orderId = widget.orderId;
    setState(() => _busy = true);
    bool ok = false;
    try {
      if (orderId != null) {
        // Settle order yang sudah ada (dari detail pesanan terbuka).
        if (m.isCash) {
          await ctrl.settleOpenCash(orderId, keepOpen: _keepOpen);
        } else {
          await ctrl.settleOpenManual(orderId, method: m.code, proofPath: _proofPath, note: _noteCtrl.text, keepOpen: _keepOpen);
        }
        ok = true;
      } else {
        // Dari keranjang: buat + lunasi (atau prabayar bila keepOpen).
        if (_keepOpen) {
          ok = m.isCash
              ? await ctrl.prepayCash(method: m.code)
              : await ctrl.prepayManual(method: m.code, proofPath: _proofPath, note: _noteCtrl.text);
        } else {
          ok = m.isCash
              ? await ctrl.payCash(method: m.code, cashReceived: _cashReceived > 0 ? _cashReceived : null)
              : await ctrl.payManual(method: m.code, proofPath: _proofPath, note: _noteCtrl.text);
        }
        // Kegagalan jalur cart tak melempar exception (ditangkap _run) -
        // ambil pesan spesifik dari controller.
        if (!ok && mounted) BkToast.error(context, ctrl.checkoutError ?? 'Pembayaran gagal');
      }
    } catch (e) {
      // Jalur settle order existing melempar exception → tampilkan pesannya.
      if (mounted) BkToast.error(context, 'Pembayaran gagal', subtitle: '$e');
    }
    // Cash drawer & sesi kas (opt-in, best-effort, tak pernah memblok checkout):
    // catat penjualan tunai bila ada shift terbuka & pop laci bila diaktifkan.
    if (ok && m.isCash) {
      cash.onCashSettled(amount: widget.total);
    }
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      Navigator.of(context).pop(PosPaymentOutcome(
        keptOpen: _keepOpen,
        cashReceived: m.isCash && _cashReceived > 0 ? _cashReceived : null,
        // Label ringkas utk struk (cash → "Tunai"), sama dgn nota cetak-ulang.
        methodLabel: resolvePaymentMethodLabel(m.code, m.label),
      ));
    }
  }

  /// Bookinaja Pay: buat QR → layar QR (polling) → lunas → tutup bon.
  Future<void> _confirmAutoQris(PosController ctrl) async {
    setState(() => _busy = true);
    String id;
    GatewayCheckout co;
    try {
      (id, co) = await ctrl.startAutoQris(orderId: widget.orderId ?? _qrOrderId, closeOnPaid: !_keepOpen);
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        BkToast.error(context, 'Gagal membuat QR', subtitle: '$e');
      }
      return;
    }
    if (!mounted) return;
    _qrOrderId = id;
    _qrExpiresAt = DateTime.tryParse(co.expiryTime)?.biz;
    // Tampil di atas kasir (dialog di tablet, sheet di HP) - paritas web.
    final qr = DynamicQrisScreen(
      initial: co,
      amount: co.amount > 0 ? co.amount : widget.total,
      title: 'Bookinaja Pay',
      statusProbe: () => ctrl.autoQrisProbe(id),
      regenerate: () async => (await ctrl.startAutoQris(orderId: id, closeOnPaid: !_keepOpen)).$2,
      kasirMode: true,
      onClaim: (ctx, pay) => showQrisClaimSheet(ctx,
          payAmount: pay,
          billAmount: co.amount > 0 ? co.amount : widget.total,
          submit: (path, note) => ctrl.claimQris(id, path, note)),
    );
    final paid = isTabletDevice(context)
        ? await showDialog<bool>(
            context: context,
            barrierDismissible: false,
            builder: (_) => Dialog(
              backgroundColor: BK.card,
              insetPadding: const EdgeInsets.all(BK.s4),
              child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 440), child: qr),
            ),
          )
        : await showModalBottomSheet<bool>(
            context: context,
            isScrollControlled: true,
            isDismissible: false,
            enableDrag: false,
            backgroundColor: BK.card,
            builder: (_) => qr,
          );
    if (!mounted) return;
    if (paid != true) {
      // Batal ditekan - pembayaran bisa saja baru masuk. Cek dulu.
      setState(() => _busy = false);
      if (await _qrAlreadyPaid(ctrl)) return;
      if (mounted) _warnOldQr();
      return;
    }
    await _finishQris(ctrl, id);
  }

  /// Cek pesanan QR sebelumnya; bila sudah lunas → tutup sebagai lunas QRIS.
  Future<bool> _qrAlreadyPaid(PosController ctrl) async {
    final id = _qrOrderId;
    if (id == null) return false;
    try {
      if (await ctrl.autoQrisProbe(id) != 'paid') return false;
    } catch (_) {
      return false;
    }
    if (!mounted) return true;
    BkToast.success(context, 'Pembayaran QRIS sudah diterima');
    await _finishQris(ctrl, id);
    return true;
  }

  void _warnOldQr() {
    final exp = _qrExpiresAt;
    final until = exp != null ? ' hingga ${exp.hour.toString().padLeft(2, '0')}:${exp.minute.toString().padLeft(2, '0')}' : '';
    BkToast.info(context, 'QR sebelumnya masih bisa dibayar$until',
        subtitle: 'Pastikan pelanggan tidak men-scan QR itu bila bayar dengan cara lain.');
  }

  Future<void> _finishQris(PosController ctrl, String id) async {
    setState(() => _busy = true);
    final ok = await ctrl.finishAutoQris(id, fromCart: widget.orderId == null, keepOpen: _keepOpen);
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      Navigator.of(context).pop(PosPaymentOutcome(keptOpen: _keepOpen, methodLabel: 'QRIS'));
    } else {
      BkToast.error(context, ctrl.checkoutError ?? 'Pembayaran tercatat, tapi bon gagal ditutup');
    }
  }

  /// Konfirmasi saat settle tunai tanpa sesi kas terbuka. 'open' | 'skip' | 'cancel'.
  Future<String> _promptNoCashSession() async {
    final res = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Kas belum dibuka'),
        content: const Text(
          'Penjualan tunai ini tak akan masuk hitungan tutup buku & rekonsiliasi '
          'laci selama kas belum dibuka. Buka kas dulu?',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, 'cancel'), child: const Text('Batal')),
          TextButton(onPressed: () => Navigator.pop(ctx, 'skip'), child: const Text('Lanjut tanpa kas')),
          FilledButton(onPressed: () => Navigator.pop(ctx, 'open'), child: const Text('Buka kas')),
        ],
      ),
    );
    return res ?? 'cancel';
  }

  /// Minta modal awal lalu buka sesi kas. Return true bila sesi terbuka.
  Future<bool> _openCashSessionFlow(CashController cash) async {
    final floatCtrl = TextEditingController();
    final raw = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Buka kas'),
        content: TextField(
          controller: floatCtrl,
          autofocus: true,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(labelText: 'Modal awal (float)', hintText: '0', prefixText: 'Rp '),
          onSubmitted: (v) => Navigator.pop(ctx, v),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Batal')),
          FilledButton(onPressed: () => Navigator.pop(ctx, floatCtrl.text), child: const Text('Buka')),
        ],
      ),
    );
    if (raw == null) return false; // batal buka
    try {
      await cash.openSession(openingFloat: parseThousands(raw));
      return cash.session != null;
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal buka kas', subtitle: '$e');
      return false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = _method;
    // Batasi tinggi sheet & pisahkan konten (scroll) dari CTA (dipatok) agar
    // tombol "Terima pembayaran" selalu terjangkau - tak ikut ter-scroll saat
    // metode banyak / field terbuka / keyboard naik.
    final maxH = MediaQuery.of(context).size.height * 0.9;
    // Keyboard: di HP (bottom sheet) kita yang mengangkat isi; di TABLET sheet
    // dirender sebagai Dialog yang sudah mengangkat sendiri - jangan dobel.
    final kbInset = isTabletDevice(context) ? 0.0 : MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: kbInset),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxH),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const SizedBox(height: 10),
          Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r4))),
          const Padding(
            padding: EdgeInsets.fromLTRB(18, 14, 18, 10),
            child: Row(children: [
              Text('Pembayaran', style: BKText.t17),
            ]),
          ),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                  decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r14)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('Total tagihan', style: BKText.caption.copyWith(fontWeight: FontWeight.w600, color: BK.ink2)),
                    const SizedBox(height: 2),
                    Text('Rp${rupiah(widget.total)}', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: BK.ink)),
                  ]),
                ),
                const SizedBox(height: 18),
                Text('METODE PEMBAYARAN', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 0.4)),
                const SizedBox(height: 10),
                _methodSelector(m),
                // Field tunai (uang diterima + kembalian) hanya relevan saat
                // bayar-tutup. Prabayar (bon tetap terbuka) mengabaikan nilai ini,
                // jadi disembunyikan agar tak menyesatkan.
                if (m != null && m.isCash && !_keepOpen) ...[const SizedBox(height: 16), ..._cashFields()],
                if (m != null && m.isManual) ...[const SizedBox(height: 16), ..._manualFields()],
                const SizedBox(height: 12),
                _keepOpenSwitch(),
              ]),
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                  onPressed: (!_canConfirm || _busy) ? null : _confirm,
                  child: _busy
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : Text(
                          m != null && m.isAutoQris
                              ? 'Tampilkan QR'
                              : _keepOpen ? 'Bayar, bon tetap buka' : 'Terima pembayaran',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }

  /// Selektor metode adaptif: ≤3 metode = tile penuh (jelas); >3 = Tunai tetap
  /// primer di atas, sisanya grid chip 2-kolom agar ringkas walau banyak.
  Widget _methodSelector(PosPaymentMethod? sel) {
    if (_methods.length <= 3) {
      return Column(
        children: [for (final method in _methods) _methodTile(method, method.code == sel?.code)],
      );
    }
    final cash = _methods.where((m) => m.isCash).toList();
    final others = _methods.where((m) => !m.isCash).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final c in cash) _methodTile(c, c.code == sel?.code),
      if (others.isNotEmpty) ...[
        const SizedBox(height: 2),
        _methodGrid(others, sel),
        const SizedBox(height: 8),
        Row(children: const [
          Icon(Icons.info_outline_rounded, size: 13, color: BK.ink3),
          SizedBox(width: 6),
          Expanded(
            child: Text('Metode non-tunai: bukti opsional · langsung lunas',
                style: BKText.smallN),
          ),
        ]),
      ],
    ]);
  }

  Widget _methodGrid(List<PosPaymentMethod> list, PosPaymentMethod? sel) {
    final rows = <Widget>[];
    for (var i = 0; i < list.length; i += 2) {
      rows.add(Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Row(children: [
          Expanded(child: _methodChip(list[i], list[i].code == sel?.code)),
          const SizedBox(width: 8),
          Expanded(
            child: i + 1 < list.length
                ? _methodChip(list[i + 1], list[i + 1].code == sel?.code)
                : const SizedBox.shrink(),
          ),
        ]),
      ));
    }
    return Column(children: rows);
  }

  /// Chip metode ringkas (grid) - ikon + nama, tanpa subtitle (helper di bawah).
  Widget _methodChip(PosPaymentMethod method, bool on) {
    return GestureDetector(
      onTap: () => setState(() => _method = method),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.4 : 1),
        ),
        child: Row(children: [
          Icon(_iconFor(method), size: 18, color: on ? BK.accent : BK.ink2),
          const SizedBox(width: 8),
          Expanded(
            child: Text(method.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyMd.copyWith(color: on ? BK.accent : BK.ink)),
          ),
          if (on) const Icon(Icons.check_circle_rounded, size: 16, color: BK.accent),
        ]),
      ),
    );
  }

  Widget _keepOpenSwitch() {
    return Container(
      decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
      child: SwitchListTile(
        value: _keepOpen,
        activeThumbColor: BK.accent,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14),
        onChanged: (v) => setState(() => _keepOpen = v),
        title: Text(_keepOpen ? 'Antar dulu, tutup nanti' : 'Bon tetap terbuka setelah bayar',
            style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
        subtitle: Text(
          _keepOpen
              ? 'Pesanan tetap terbuka sampai ditandai "Sudah diantar". Item masih bisa ditambah.'
              : 'Bayar & tutup transaksi sekarang.',
          style: BKText.hintN,
        ),
      ),
    );
  }

  Widget _methodTile(PosPaymentMethod method, bool on) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: GestureDetector(
        onTap: () => setState(() => _method = method),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          decoration: BoxDecoration(
            color: on ? BK.accentSoft : BK.bg,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.4 : 1),
          ),
          child: Row(children: [
            Icon(_iconFor(method), size: 20, color: on ? BK.accent : BK.ink2),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(method.label, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700, color: on ? BK.accent : BK.ink)),
                if (method.isAutoQris)
                  const Text('QR tampil di layar · lunas otomatis', style: BKText.smallN)
                else if (!method.isCash)
                  const Text('Bukti opsional · langsung lunas', style: BKText.smallN),
              ]),
            ),
            Icon(on ? Icons.check_circle_rounded : Icons.circle_outlined, size: 20, color: on ? BK.accent : BK.ink3),
          ]),
        ),
      ),
    );
  }

  IconData _iconFor(PosPaymentMethod m) {
    if (m.isCash) return Icons.payments_rounded;
    final key = '${m.category}${m.code}'.toLowerCase();
    if (key.contains('qris') || key.contains('qr')) return Icons.qr_code_rounded;
    if (key.contains('transfer') || key.contains('bank') || key.contains('va')) return Icons.account_balance_rounded;
    return Icons.receipt_long_rounded;
  }

  Future<void> _pickProof() async {
    final source = await pickImageSource(context, title: 'Unggah bukti bayar');
    if (source == null) return;
    final picker = ImagePicker();
    final file = await picker.pickImage(source: source, imageQuality: 70, maxWidth: 1600);
    if (file == null) return;
    setState(() => _proofPath = file.path);
  }

  List<Widget> _cashFields() {
    final change = _change;
    final selected = _cashReceived;
    return [
      Text('Uang diterima (opsional)',
          style: BKText.caption.copyWith(fontWeight: FontWeight.w700)),
      const SizedBox(height: 8),
      // Input nominal bebas - untuk uang yang tak pas dengan chip cepat (mis.
      // Rp53.000). Chip di bawah hanya jalan pintas yang mengisi field ini.
      TextField(
        controller: _cashCtrl,
        keyboardType: TextInputType.number,
        inputFormatters: const [ThousandsInputFormatter()],
        onChanged: (_) => setState(() {}),
        style: BKText.h2,
        decoration: InputDecoration(
          isDense: true,
          hintText: 'Ketik jumlah uang',
          hintStyle: BKText.bodyLg.copyWith(color: BK.ink3),
          filled: true,
          fillColor: BK.bg,
          prefixIcon: Padding(
            padding: EdgeInsets.only(left: 14, right: 6),
            child: Text('Rp', style: BKText.title.copyWith(color: BK.ink2)),
          ),
          prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent, width: 1.5)),
        ),
      ),
      const SizedBox(height: 8),
      SizedBox(
        height: 40,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: EdgeInsets.zero,
          children: [
            for (final v in _quickCash()) ...[
              _cashChip(v, selected == v),
              const SizedBox(width: 8),
            ],
          ],
        ),
      ),
      if (_cashReceived > 0) ...[
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: change >= 0 ? BK.bg : const Color(0x14D14D4D), // design-ok: aksen varian one-off
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: change >= 0 ? BK.line : BK.crit),
          ),
          child: Row(children: [
            Text(change >= 0 ? 'Kembalian' : 'Uang kurang', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w600, color: BK.ink2)),
            const Spacer(),
            Text('Rp${rupiah(change.abs())}',
                style: BKText.h2.copyWith(color: change >= 0 ? BK.ink : BK.crit)),
          ]),
        ),
      ],
      const SizedBox(height: 6),
    ];
  }

  /// Chip nominal uang diterima - tap untuk pilih, tap lagi untuk batal.
  Widget _cashChip(int value, bool on) {
    return GestureDetector(
      onTap: () => setState(() => _cashCtrl.text = on ? '' : rupiah(value)),
      child: Container(
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.4 : 1),
        ),
        child: Text('Rp${rupiah(value)}',
            style: BKText.bodyMd.copyWith(color: on ? BK.accent : BK.ink)),
      ),
    );
  }

  List<int> _quickCash() {
    final t = widget.total;
    final out = <int>{t};
    for (final step in [5000, 10000, 20000, 50000, 100000]) {
      final rounded = ((t / step).ceil()) * step;
      if (rounded > t) out.add(rounded);
    }
    final list = out.toList()..sort();
    return list.take(4).toList();
  }

  /// Bukti & catatan dikolaps: hal opsional tak lagi memakan ~200px. Default
  /// hanya sepasang chip; area besar hanya muncul saat benar-benar dipakai.
  List<Widget> _manualFields() {
    final hasProof = _proofPath != null;
    return [
      Row(children: [
        Expanded(child: hasProof ? _proofAttached() : _attachProofButton()),
        if (!_showNote && _noteCtrl.text.isEmpty) ...[
          const SizedBox(width: 8),
          _addNoteButton(),
        ],
      ]),
      if (_showNote || _noteCtrl.text.isNotEmpty) ...[
        const SizedBox(height: 10),
        TextField(
          controller: _noteCtrl,
          autofocus: _showNote && _noteCtrl.text.isEmpty,
          style: BKText.bodyLgN.copyWith(color: BK.ink),
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            isDense: true,
            hintText: 'Catatan (opsional)',
            filled: true,
            fillColor: BK.bg,
            suffixIcon: IconButton(
              icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
              onPressed: () => setState(() {
                _noteCtrl.clear();
                _showNote = false;
              }),
            ),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
          ),
        ),
      ],
    ];
  }

  Widget _attachProofButton() => OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: BK.ink2,
          side: const BorderSide(color: BK.line),
          padding: const EdgeInsets.symmetric(vertical: 12),
          alignment: Alignment.center,
        ),
        onPressed: _pickProof,
        icon: const Icon(Icons.add_a_photo_outlined, size: 17),
        label: Text('Lampirkan bukti (opsional)',
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
      );

  Widget _addNoteButton() => OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: BK.ink2,
          side: const BorderSide(color: BK.line),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        ),
        onPressed: () => setState(() => _showNote = true),
        icon: const Icon(Icons.notes_rounded, size: 16),
        label: Text('Catatan', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
      );

  /// Ringkasan bukti terlampir: thumbnail kecil + ganti + hapus (bukan preview 170px).
  Widget _proofAttached() {
    return Container(
      padding: const EdgeInsets.all(6),
      decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
      child: Row(children: [
        GestureDetector(
          onTap: _pickProof,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(BK.r8),
            child: Image.file(File(_proofPath!), width: 40, height: 40, fit: BoxFit.cover),
          ),
        ),
        const SizedBox(width: 10),
        const Expanded(
          child: Text('Bukti terlampir · ketuk untuk ganti',
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.bodySm),
        ),
        IconButton(
          visualDensity: VisualDensity.compact,
          icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
          onPressed: () => setState(() => _proofPath = null),
        ),
      ]),
    );
  }
}
