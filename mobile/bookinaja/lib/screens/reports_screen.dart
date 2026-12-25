import 'dart:math' as math;
import '../widgets/floating_nav_host.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/booking.dart';
import '../models/permissions.dart';
import '../models/report.dart';
import '../models/inventory.dart';
import '../repositories/reports_repository.dart';
import '../repositories/cash_repository.dart';
import '../repositories/inventory_repository.dart';
import '../state/auth_controller.dart';
import '../state/cash_controller.dart';
import '../state/inventory_controller.dart';
import '../state/async_value.dart';
import '../state/report_period.dart';
import '../state/reports_controller.dart';
import '../ui/stat_list_card.dart';
import '../ui/filter_controls.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/range_calendar_sheet.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../ui/receipt_actions.dart' show loadReceiptSettings;
import '../utils/report_section_export.dart';
import '../utils/z_report_print.dart';
import 'booking_detail.dart';
import 'kasir_order_detail.dart';
import 'customer_detail.dart';
import '../models/customer.dart';
import 'rekap_kas_screen.dart';
import 'monthly_recap_screen.dart';

/// Modul Laporan v3 - tiga lapis: Home (ringkasan + daftar laporan) → Detail per
/// laporan (hero + ledger). Periode pindah ke header (bukan chip melayang); tiap
/// laporan memakai kontrol waktu sesuai jenisnya. Rekap Kas & Shift punya layar
/// sendiri (riwayat sesi → Z-report).
class ReportsScreen extends StatelessWidget {
  const ReportsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    // Di pos-only, tab Laporan selalu tampil (biar nav seimbang). Staff tanpa
    // izin laporan/analitik dapat state "belum punya izin" - bukan 403.
    final auth = context.watch<AuthController>();
    if (!auth.canAny(const [Perm.reportsCashier, Perm.reportsBooking])) {
      return const _ReportsLocked();
    }
    // Izin laporan penjualan per kanal saja → hanya Penjualan/Transaksi/Uang
    // Masuk, tanpa laba/biaya. Kanal booking/kasir dari izin + mode workspace.
    final full = auth.can(Perm.reportsFinance);
    final canBooking = auth.bookingEnabled && (full || auth.can(Perm.reportsBooking));
    final canPos = auth.posModeActive && (full || auth.can(Perm.reportsCashier));
    return ChangeNotifierProvider(
      create: (ctx) => ReportsController(ctx.read<ReportsRepository>(),
          fullReports: full, canBooking: canBooking, canPos: canPos),
      child: const _Home(),
    );
  }
}

/// State terkunci: tab Laporan ditampilkan demi keseimbangan nav, tapi staff
/// belum punya izin. Arahkan minta owner mengaktifkan izin.
class _ReportsLocked extends StatelessWidget {
  const _ReportsLocked();

  @override
  Widget build(BuildContext context) {
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          centerTitle: false,
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          titleSpacing: 16,
          title: Text('Laporan', style: BKText.h2.copyWith(fontWeight: FontWeight.w900)),
        ),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(32),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Mascot(pose: MascotPose.locked, size: 140),
                const SizedBox(height: 16),
                Text('Laporan terkunci', style: BKText.title, textAlign: TextAlign.center),
                const SizedBox(height: 8),
                Text(
                  'Kamu belum punya izin untuk melihat Laporan. Minta owner mengaktifkan izin "Lihat laporan" untuk peranmu.',
                  style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
                  textAlign: TextAlign.center,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Format berkas export per-laporan.
enum _Fmt { pdf, xlsx }

/// Kontrol waktu laporan: [range] = preset/rentang; [now] = posisi saat ini
/// (Piutang tak bergantung periode).
enum _PeriodMode { range, now }

/// Jenis laporan yang bisa dibuka dari Home.
enum ReportKind { sales, cashIn, promo, terlaris, kas, transaksi, piutang, biaya, pelanggan, pembatalan, labarugi, okupansi, dihapus, stok }

extension _KindMeta on ReportKind {
  String get label => switch (this) {
    ReportKind.sales => 'Laporan Penjualan',
    ReportKind.cashIn => 'Uang Masuk',
    ReportKind.promo => 'Promo & Voucher',
    ReportKind.terlaris => 'Terlaris',
    ReportKind.kas => 'Rekap Kas & Shift',
    ReportKind.transaksi => 'Transaksi',
    ReportKind.piutang => 'Piutang',
    ReportKind.biaya => 'Biaya',
    ReportKind.pelanggan => 'Pelanggan',
    ReportKind.pembatalan => 'Pembatalan & Refund',
    ReportKind.labarugi => 'Laba & Rugi',
    ReportKind.okupansi => 'Okupansi',
    ReportKind.dihapus => 'Transaksi Dihapus',
    ReportKind.stok => 'Stok',
  };
  String get subtitle => switch (this) {
    ReportKind.sales => 'Omzet, metode, tren & terlaris',
    ReportKind.cashIn => 'Pembayaran diterima per tanggal bayar',
    ReportKind.promo => 'Potongan, pemakaian & promo teratas',
    ReportKind.terlaris => 'Produk & layanan paling laku',
    ReportKind.kas => 'Riwayat tutup buku per sesi & selisih',
    ReportKind.transaksi => 'Semua nota & status bayar',
    ReportKind.piutang => 'Nota belum lunas',
    ReportKind.biaya => 'Pengeluaran operasional',
    ReportKind.pelanggan => 'Pembeli teratas & frekuensi',
    ReportKind.pembatalan => 'Batal, no-show & perlu refund',
    ReportKind.labarugi => 'Pendapatan − biaya & margin',
    ReportKind.okupansi => 'Pemakaian resource & meja',
    ReportKind.dihapus => 'Jejak audit: siapa, kapan & alasan',
    ReportKind.stok => 'Sisa, nilai stok & status',
  };
  IconData get icon => switch (this) {
    ReportKind.sales => Icons.insights_rounded,
    ReportKind.cashIn => Icons.south_rounded,
    ReportKind.promo => Icons.sell_rounded,
    ReportKind.terlaris => Icons.local_fire_department_rounded,
    ReportKind.kas => Icons.point_of_sale_rounded,
    ReportKind.transaksi => Icons.receipt_long_rounded,
    ReportKind.piutang => Icons.hourglass_bottom_rounded,
    ReportKind.biaya => Icons.payments_rounded,
    ReportKind.pelanggan => Icons.people_alt_rounded,
    ReportKind.pembatalan => Icons.event_busy_rounded,
    ReportKind.labarugi => Icons.account_balance_wallet_rounded,
    ReportKind.okupansi => Icons.grid_view_rounded,
    ReportKind.dihapus => Icons.delete_sweep_rounded,
    ReportKind.stok => Icons.inventory_2_outlined,
  };
  // Stok = posisi saat ini (bukan periode), sama seperti piutang.
  _PeriodMode get periodMode =>
      (this == ReportKind.piutang || this == ReportKind.stok) ? _PeriodMode.now : _PeriodMode.range;
}

// ============================ HOME ============================

/// Home Laporan: periode di header → hero laba + grid KPI → daftar laporan.
class _Home extends StatelessWidget {
  const _Home();

  void _open(BuildContext context, ReportsController c, ReportKind kind) {
    if (kind == ReportKind.kas) {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const RekapKasScreen()));
      return;
    }
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => ReportDetailScreen(controller: c, kind: kind),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<ReportsController>();
    final auth = context.watch<AuthController>();
    // Kas opt-in independen dari mode (booking_only pun bisa aktifkan sesi/laci
    // kas), jadi tampilkan tile Kas bila ADA aktivitas POS ATAU fitur kas aktif -
    // bukan hanya hasPosActivity (dulu menyembunyikan Kas di tenant booking_only
    // yang mengaktifkan kas).
    final cash = context.watch<CashController>();
    final limited = !c.fullReports;
    final kinds = limited
        ? const [ReportKind.sales, ReportKind.cashIn, ReportKind.transaksi]
        : <ReportKind>[
      // Terlaris disatukan ke dalam Laporan Penjualan (section Produk/Layanan).
      ReportKind.sales,
      ReportKind.cashIn,
      ReportKind.promo,
      // Hanya bila laci/sesi kas diaktifkan (opt-in) - tanpa itu selalu kosong.
      if (cash.anyFeatureOn) ReportKind.kas,
      ReportKind.transaksi,
      ReportKind.piutang,
      ReportKind.biaya,
      ReportKind.pelanggan,
      ReportKind.pembatalan,
      ReportKind.labarugi,
      // Okupansi hanya punya sumbu data bila ada booking (resource) atau POS
      // (meja). Di mode tanpa keduanya tile ini yatim → sembunyikan. Selaras
      // dengan _OkupansiSection: showResource=bookingEnabled, showTable=hasPosActivity.
      if (auth.bookingEnabled || auth.hasPosActivity) ReportKind.okupansi,
      // Audit transaksi dihapus - hanya untuk yang dipercaya menghapus (owner/
      // staf berizin), selaras gating endpoint /reports/deleted.
      if (auth.canAny(const ['bookings.delete', 'orders.delete'])) ReportKind.dihapus,
      // Laporan stok - muncul saat modul dinyalakan + izin baca (gate plan saat dibuka).
      if (context.watch<InventoryController>().enabled && auth.can(Perm.inventoryRead)) ReportKind.stok,
    ];
    final bottomPad = FloatingNavScope.reserveOf(context) + MediaQuery.of(context).padding.bottom + 16;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        elevation: 0,
        titleSpacing: 16,
        title: Text('Laporan', style: BKText.h2.copyWith(fontWeight: FontWeight.w900)),
        actions: [
          if (!limited) Padding(
            padding: const EdgeInsets.only(right: 12),
            child: _RecapButton(
              onTap: () => Navigator.of(context)
                  .push(MaterialPageRoute(builder: (_) => const MonthlyRecapScreen())),
            ),
          ),
        ],
        bottom: _PeriodHeader(controller: c),
      ),
      body: RefreshIndicator(
        color: BK.accent,
        onRefresh: c.refresh,
        child: c.overview.when(
          loading: () => const _ReportsSkeleton(),
          error: (e) => _errorView(context, '$e', c.refresh),
          data: (b) => _MaxW(
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 4, 16, bottomPad),
              children: [
                if (c.selectable) ...[_ChannelBar(controller: c), const SizedBox(height: 12)],
                _RingkasanHeader(bundle: b, prev: c.prevSummary, showLaba: c.showProfit),
                const SizedBox(height: 18),
                _sectionLabel('LAPORAN'),
                const SizedBox(height: 10),
                for (final k in kinds) ...[
                  _ReportMenuTile(kind: k, onTap: () => _open(context, c, k)),
                  const SizedBox(height: 8),
                ],
              ],
            ),
          ),
        ),
      ),
    ),
    );
  }
}

/// Baris menu laporan di Home: ikon + judul + subtitle + chevron.
class _ReportMenuTile extends StatelessWidget {
  final ReportKind kind;
  final VoidCallback onTap;
  const _ReportMenuTile({required this.kind, required this.onTap});

  /// Subtitle mode-aware: okupansi menyebut hanya sumbu yang relevan dengan
  /// mode aktif (resource untuk booking, meja untuk POS) agar tak menjanjikan
  /// data yang takkan ada.
  String _subtitle(BuildContext context) {
    if (kind != ReportKind.okupansi) return kind.subtitle;
    final auth = context.watch<AuthController>();
    final res = auth.bookingEnabled;
    final meja = auth.hasPosActivity;
    if (res && meja) return 'Pemakaian resource & meja';
    if (res) return 'Pemakaian resource';
    if (meja) return 'Pemakaian meja';
    return kind.subtitle;
  }

  @override
  Widget build(BuildContext context) {
    return BKCard(
      padding: EdgeInsets.zero,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            Container(
              width: 40, height: 40,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
              child: Icon(kind.icon, color: BK.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(kind.label, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 2),
                Text(_subtitle(context), style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}

// ============================ DETAIL ============================

/// Detail satu laporan (hero + ledger). Memakai instance [ReportsController]
/// yang sama dengan Home (cache periode & data dibagi) lewat provider .value.
class ReportDetailScreen extends StatelessWidget {
  final ReportsController controller;
  final ReportKind kind;
  const ReportDetailScreen({super.key, required this.controller, required this.kind});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider<ReportsController>.value(
      value: controller,
      child: _Detail(kind: kind),
    );
  }
}

class _Detail extends StatefulWidget {
  final ReportKind kind;
  const _Detail({required this.kind});
  @override
  State<_Detail> createState() => _DetailState();
}

class _DetailState extends State<_Detail> {
  bool _printing = false;
  bool _exporting = false;
  String? _lastRangeKey;
  /// Laporan penjualan yang punya filter kanal (Semua/Booking/Kasir).
  bool get _channelKind =>
      kind == ReportKind.sales || kind == ReportKind.cashIn || kind == ReportKind.transaksi;

  ReportKind get kind => widget.kind;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _load();
    });
  }

  /// Muat data khusus laporan ini (overview sudah dimuat controller).
  void _load() {
    final c = context.read<ReportsController>();
    switch (kind) {
      case ReportKind.sales:
        c.ensureSales();
        c.ensureBreakdown(); // drill-down kanal/kasir/jam
        // Ringkasan kini juga tampilkan Layanan terlaris (resource booking) →
        // muat resource-mix bila mode punya booking.
        if (context.read<AuthController>().bookingEnabled && !c.cashierOnly) c.ensureResourceMix();
        break;
      case ReportKind.terlaris:
        final auth = context.read<AuthController>();
        if (auth.hasPosActivity) c.ensureSales();
        if (auth.bookingEnabled && !c.cashierOnly) c.ensureResourceMix();
        break;
      case ReportKind.pelanggan:
        c.ensureCustomers();
        break;
      case ReportKind.transaksi:
        c.ensureTxnFilterOptions(); // kasir & metode yang dipakai (filter dinamis)
        break;
      case ReportKind.labarugi:
        c.ensureProfitLoss();
        break;
      case ReportKind.piutang:
        c.ensureAging(); // umur piutang server-side (akurat lintas halaman) + per pelanggan
        break;
      case ReportKind.pembatalan:
        c.ensureCancellations();
        break;
      case ReportKind.okupansi:
        c.ensureUtilization();
        break;
      case ReportKind.dihapus:
        c.ensureDeleted();
        break;
      default:
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<ReportsController>();
    final auth = context.watch<AuthController>();
    if (kind.periodMode == _PeriodMode.range && _lastRangeKey != c.loadKey) {
      _lastRangeKey = c.loadKey;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _load();
      });
    }
    final bottomPad = FloatingNavScope.reserveOf(context) + MediaQuery.of(context).padding.bottom + 16;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        elevation: 0,
        centerTitle: false,
        titleSpacing: 8,
        title: Text(
            _channelKind && c.channel != 'all' ? '${kind.label} ${c.channel == 'pos' ? 'Kasir' : 'Booking'}' : kind.label,
            style: BKText.title),
        actions: [
          if (kind == ReportKind.sales)
            IconButton(
              tooltip: 'Cetak Z-report',
              icon: _printing
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.print_outlined, color: BK.ink2, size: 20),
              onPressed: _printing ? null : _printZReport,
            ),
          IconButton(
            tooltip: 'Export ${kind.label} (PDF/Excel)',
            icon: _exporting
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.ios_share_rounded, color: BK.ink2, size: 20),
            onPressed: _exporting ? null : _export,
          ),
        ],
        bottom: kind.periodMode == _PeriodMode.range ? _PeriodHeader(controller: c) : const _NowHeader(),
      ),
      body: RefreshIndicator(
        color: BK.accent,
        onRefresh: c.refresh,
        child: c.overview.when(
          loading: () => const _ReportsSkeleton(),
          error: (e) => _errorView(context, '$e', c.refresh),
          data: (b) => _MaxW(
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 4, 16, bottomPad),
              children: [
                if (_channelKind && c.selectable) ...[_ChannelBar(controller: c), const SizedBox(height: 12)],
                _DetailHero(kind: kind, bundle: b, prev: c.prevSummary, sales: c.sales),
                if (kind != ReportKind.stok) const SizedBox(height: 16),
                ..._sectionFor(context, c, auth, b),
              ],
            ),
          ),
        ),
      ),
    ),
    );
  }

  List<Widget> _sectionFor(BuildContext context, ReportsController c, AuthController auth, ReportBundle b) {
    switch (kind) {
      case ReportKind.sales:
        return [_SalesSection(sales: c.sales, auth: auth, bundle: b)];
      case ReportKind.cashIn:
        return const [_CashInSection()];
      case ReportKind.promo:
        return [_PromoReportSection(bundle: b)];
      case ReportKind.terlaris:
        return [_TerlarisSection(controller: c, auth: auth)];
      case ReportKind.transaksi:
        return [_TxnSection(controller: c)];
      case ReportKind.piutang:
        return [_PiutangSection(bundle: b, controller: c)];
      case ReportKind.biaya:
        return [_BiayaSection(bundle: b)];
      case ReportKind.pelanggan:
        return [_CustomersSection(customers: c.customers)];
      case ReportKind.pembatalan:
        return [_PembatalanSection(controller: c)];
      case ReportKind.labarugi:
        return [_LabaRugiSection(controller: c)];
      case ReportKind.okupansi:
        return [_OkupansiSection(controller: c, auth: auth)];
      case ReportKind.dihapus:
        return [_DihapusSection(controller: c)];
      case ReportKind.stok:
        return [const _StokSection()];
      case ReportKind.kas:
        return const [];
    }
  }

  /// Export laporan ini ke PDF/Excel. Memuat data bila perlu, lalu menawarkan
  /// pilihan format lewat sheet.
  Future<void> _export() async {
    if (_exporting) return;
    final c = context.read<ReportsController>();
    final repo = context.read<ReportsRepository>();
    final auth = context.read<AuthController>();
    final b = c.overview.data;
    if (b == null) {
      BkToast.info(context, 'Data belum siap', subtitle: 'Tunggu laporan selesai dimuat lalu coba lagi.');
      return;
    }
    final fmt = await _pickFormat(kind.label);
    if (fmt == null || !mounted) return;
    setState(() => _exporting = true);
    BkToast.info(context, 'Menyiapkan ${fmt == _Fmt.pdf ? 'PDF' : 'Excel'}…',
        subtitle: '${kind.label} · ${c.range.label}');
    try {
      final doc = await _buildSectionDoc(c, repo, auth, b, kind);
      if (!mounted) return;
      if (!doc.hasData) {
        BkToast.info(context, 'Tidak ada data', subtitle: '${kind.label} kosong pada periode ini.');
        return;
      }
      fmt == _Fmt.pdf ? await exportSectionPdf(context, doc) : await exportSectionXlsx(context, doc);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal export', subtitle: '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  Future<_Fmt?> _pickFormat(String sectionLabel) {
    return showModalBottomSheet<_Fmt>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 40, height: 4,
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
              ),
              Text('Export $sectionLabel',
                  style: BKText.title),
              const SizedBox(height: 2),
              Text('Pilih format berkas',
                  style: BKText.bodySm.copyWith(fontWeight: FontWeight.w500, color: BK.ink3)),
              const SizedBox(height: 14),
              _fmtTile(ctx, _Fmt.pdf, Icons.picture_as_pdf_rounded, BK.crit, 'PDF', 'Rapi & siap cetak/bagikan'),
              const SizedBox(height: 10),
              _fmtTile(ctx, _Fmt.xlsx, Icons.grid_on_rounded, BK.live, 'Excel (.xlsx)', 'Bisa diolah ulang di spreadsheet'),
            ],
          ),
        ),
      ),
    );
  }

  Widget _fmtTile(BuildContext ctx, _Fmt fmt, IconData icon, Color color, String title, String subtitle) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(ctx).pop(fmt),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: Row(
          children: [
            Container(
              width: 42, height: 42,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(BK.rSm)),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 2),
                  Text(subtitle, style: BKText.hintN),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          ],
        ),
      ),
    );
  }

  /// Bangun dokumen export untuk sebuah section dari data yang tersedia +
  /// tarik data tambahan bila perlu (transaksi/piutang → semua halaman).
  Future<ReportExportDoc> _buildSectionDoc(
    ReportsController c,
    ReportsRepository repo,
    AuthController auth,
    ReportBundle b,
    ReportKind s,
  ) async {
    final biz = auth.workspace?.name ?? '';
    ReportExportDoc doc(List<ReportTable> tables) => ReportExportDoc(
          businessName: biz,
          sectionLabel: s.label,
          // Label absolut; laporan posisi-kini (piutang/stok) = "Per <tanggal>".
          periodLabel: s.periodMode == _PeriodMode.now ? 'Per ${_todayLabel()}' : c.range.exportLabel,
          tables: tables,
        );

    String d(DateTime? x) {
      if (x == null) return '';
      final l = x.toLocal();
      String two(int n) => n.toString().padLeft(2, '0');
      return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
    }

    switch (s) {
      case ReportKind.sales:
      case ReportKind.terlaris:
        await c.ensureSales();
        if (auth.bookingEnabled && !c.cashierOnly) await c.ensureResourceMix();
        final sd = c.sales.data;
        final hybrid = b.bookingRevenue > 0 || b.posRevenue > 0;
        // Produk terlaris (POS) & layanan terbooking, urut jumlah terbanyak.
        final produk = List<ProductLine>.from(sd?.products ?? const [])
          ..sort((x, y) => x.qty != y.qty ? y.qty.compareTo(x.qty) : y.revenue.compareTo(x.revenue));
        final layanan = List<ProductLine>.from(c.resourceMix.data ?? const [])
          ..sort((x, y) => x.qty != y.qty ? y.qty.compareTo(x.qty) : y.revenue.compareTo(x.revenue));
        // Pemakaian promo per kode (potongan & jumlah transaksi) - best-effort.
        List<PromoUsageRow> promo = const [];
        if (b.promoOrders > 0) {
          try {
            promo = await repo.promoUsage(from: c.range.from, to: c.range.to);
          } catch (_) {}
        }
        return doc([
          // Ringkasan: nilai pra-format (campur Rp & jumlah) → kolom teks kanan.
          ReportTable(
            title: 'Ringkasan',
            columns: const [ReportColumn('Metrik'), ReportColumn('Nilai', numeric: true)],
            rows: [
              ['Omzet bersih', 'Rp ${rupiah(b.omzet)}'],
              ['Diterima', 'Rp ${rupiah(b.diterima)}'],
              ['Jumlah transaksi', '${b.transaksi}'],
              if (b.aov != null) ['Rata-rata per nota', 'Rp ${rupiah(b.aov!)}'],
              if (hybrid) ['Omzet Booking', 'Rp ${rupiah(b.bookingRevenue)}'],
              if (hybrid) ['Omzet Kasir', 'Rp ${rupiah(b.posRevenue)}'],
            ],
          ),
          // Rincian omzet: penjualan kotor → potongan (negatif) → omzet bersih.
          if (b.hasReconciliation)
            ReportTable(
              title: 'Rincian Omzet',
              columns: const [ReportColumn('Pos'), ReportColumn('Nilai', numeric: true, money: true)],
              rows: [
                ['Penjualan kotor (sebelum diskon)', b.grossTotal],
                if (b.promoDiscount > 0) ['Diskon promo', -b.promoDiscount],
                if (b.rewardDiscount > 0) ['Diskon reward membership', -b.rewardDiscount],
                if (b.pointsDiscount > 0) ['Tukar poin loyalti', -b.pointsDiscount],
                if (b.otherDiscount > 0) ['Potongan lainnya', -b.otherDiscount],
                if (b.ruleAdjust != 0)
                  [b.ruleAdjust < 0 ? 'Aturan harga (happy hour)' : 'Aturan harga (peak)', b.ruleAdjust],
                if (b.noshowForfeit > 0) ['Hangus (batal / tidak hadir), sisa tak ditagih', -b.noshowForfeit],
                ['Omzet bersih', b.omzet],
              ],
            ),
          if (promo.isNotEmpty)
            ReportTable(
              title: 'Pemakaian Promo',
              columns: const [
                ReportColumn('Kode'), ReportColumn('Nama'),
                ReportColumn('Transaksi', numeric: true), ReportColumn('Potongan', numeric: true, money: true),
              ],
              rows: [for (final p in promo) [p.code, p.name, p.orders, p.discountTotal]],
            ),
          if (sd != null && sd.methods.isNotEmpty)
            ReportTable(
              title: 'Penerimaan per Metode',
              columns: const [ReportColumn('Metode'), ReportColumn('Transaksi', numeric: true), ReportColumn('Jumlah', numeric: true, money: true)],
              rows: [for (final m in sd.methods) [m.label, m.count, m.amount]],
            ),
          if (produk.isNotEmpty)
            ReportTable(
              title: 'Produk Terlaris (omzet sebelum diskon)',
              columns: const [ReportColumn('Produk'), ReportColumn('Kategori'), ReportColumn('Qty', numeric: true), ReportColumn('Omzet', numeric: true, money: true)],
              rows: [for (final p in produk) [p.name, p.category, p.qty, p.revenue]],
            ),
          if (layanan.isNotEmpty)
            ReportTable(
              title: 'Layanan Terbooking',
              columns: const [ReportColumn('Layanan'), ReportColumn('Booking', numeric: true), ReportColumn('Omzet', numeric: true, money: true)],
              rows: [for (final p in layanan) [p.name, p.qty, p.revenue]],
            ),
          if (sd != null && sd.series.length > 1)
            ReportTable(
              title: 'Tren Harian',
              columns: const [ReportColumn('Tanggal'), ReportColumn('Omzet', numeric: true, money: true), ReportColumn('Diterima', numeric: true, money: true), ReportColumn('Transaksi', numeric: true)],
              rows: [for (final t in sd.series) [d(t.day).substring(0, 10), t.revenue, t.received, t.txn]],
            ),
        ]);
      case ReportKind.cashIn:
        final ci = await repo.cashInAll(from: c.range.from, to: c.range.to);
        return doc([
          ReportTable(
            title: 'Ringkasan',
            columns: const [ReportColumn('Metrik'), ReportColumn('Nilai', numeric: true, money: true)],
            rows: [
              ['Total uang masuk', ci.total],
              ['Dari booking', ci.bookingTotal],
              ['Dari kasir', ci.posTotal],
              ['Untuk jadwal setelah periode', ci.futureTotal],
            ],
          ),
          ReportTable(
            title: 'Per Metode Bayar',
            columns: const [ReportColumn('Metode'), ReportColumn('Transaksi', numeric: true), ReportColumn('Jumlah', numeric: true, money: true)],
            rows: [for (final m in ci.methods) [m.label, m.count, m.amount]],
          ),
          ReportTable(
            title: 'Rincian Pembayaran',
            columns: const [
              ReportColumn('Waktu bayar'), ReportColumn('Jenis'), ReportColumn('Ref'), ReportColumn('Pelanggan'),
              ReportColumn('Metode'), ReportColumn('Jadwal'), ReportColumn('Jumlah', numeric: true, money: true),
            ],
            rows: [
              for (final r in ci.rows)
                [d(r.date), r.scopeLabel, r.ref, r.customer, r.method, d(r.schedule), r.amount],
            ],
          ),
        ]);
      case ReportKind.promo:
        List<PromoUsageRow> pu = const [];
        try {
          pu = await repo.promoUsage(from: c.range.from, to: c.range.to);
        } catch (_) {}
        return doc([
          ReportTable(
            title: 'Ringkasan Promo',
            columns: const [ReportColumn('Metrik'), ReportColumn('Nilai', numeric: true)],
            rows: [
              ['Total potongan promo', 'Rp ${rupiah(b.promoDiscount)}'],
              ['Transaksi berpromo', '${b.promoOrders}'],
              ['Jumlah promo terpakai', '${pu.length}'],
            ],
          ),
          ReportTable(
            title: 'Pemakaian Promo per Kode',
            columns: const [
              ReportColumn('Kode'), ReportColumn('Nama'),
              ReportColumn('Transaksi', numeric: true), ReportColumn('Potongan', numeric: true, money: true),
              ReportColumn('Omzet bersih', numeric: true, money: true),
            ],
            rows: [for (final p in pu) [p.code, p.name, p.orders, p.discountTotal, p.netTotal]],
          ),
        ]);
      case ReportKind.piutang:
        // Posisi saat ini (sama dgn web): umur piutang, per pelanggan, nota belum lunas.
        await c.ensureAging();
        final ag = c.aging.data;
        final allOpen = await repo.allTransactions(from: DateTime(2000), to: DateTime.now());
        final unpaid = allOpen.where((t) => t.outstanding > 0).toList();
        return doc([
          ReportTable(
            title: 'Umur Piutang',
            columns: const [ReportColumn('Umur'), ReportColumn('Nota', numeric: true), ReportColumn('Sisa', numeric: true, money: true)],
            rows: [
              ['0–7 hari', ag?.count0 ?? 0, ag?.amt0 ?? 0],
              ['8–30 hari', ag?.count1 ?? 0, ag?.amt1 ?? 0],
              ['>30 hari', ag?.count2 ?? 0, ag?.amt2 ?? 0],
            ],
          ),
          ReportTable(
            title: 'Per Pelanggan',
            columns: const [
              ReportColumn('Pelanggan'), ReportColumn('Telepon'), ReportColumn('Nota', numeric: true),
              ReportColumn('Sisa', numeric: true, money: true), ReportColumn('Sisa DP', numeric: true, money: true), ReportColumn('Nota tertua'),
            ],
            rows: [for (final r in c.receivablesByCustomer) [r.label, r.phone, r.count, r.value, r.extra, d(r.date)]],
          ),
          ReportTable(
            title: 'Nota Belum Lunas',
            columns: const [
              ReportColumn('Tanggal'), ReportColumn('Kanal'), ReportColumn('Ref'), ReportColumn('Pelanggan'), ReportColumn('Status'),
              ReportColumn('Total', numeric: true, money: true), ReportColumn('Dibayar', numeric: true, money: true), ReportColumn('Sisa', numeric: true, money: true),
            ],
            rows: [
              for (final t in unpaid)
                [d(t.date), t.channel, t.ref, t.customer, _payLabel(t.paymentStatus), t.total, t.paid, t.outstanding],
            ],
          ),
        ]);
      case ReportKind.transaksi:
        final rows = await repo.allTransactions(from: c.range.from, to: c.range.to);
        return doc([
          ReportTable(
            title: 'Transaksi',
            columns: const [
              ReportColumn('Tanggal'), ReportColumn('Kanal'), ReportColumn('Ref'), ReportColumn('Pelanggan'),
              ReportColumn('Resource'), ReportColumn('Kasir'), ReportColumn('Item', numeric: true), ReportColumn('Metode'), ReportColumn('Status'),
              ReportColumn('Total', numeric: true, money: true), ReportColumn('Dibayar', numeric: true, money: true), ReportColumn('Sisa', numeric: true, money: true),
            ],
            rows: [
              for (final t in rows)
                [d(t.date), t.channel, t.ref, t.customer, t.resource == '-' ? '' : t.resource, t.kasir, t.itemCount, t.methodLabelOrCode, _payLabel(t.paymentStatus), t.total, t.paid, t.outstanding],
            ],
          ),
        ]);
      case ReportKind.biaya:
        return doc([
          ReportTable(
            title: 'Biaya Operasional',
            columns: const [
              ReportColumn('Tanggal'), ReportColumn('Ref'), ReportColumn('Judul'),
              ReportColumn('Kategori'), ReportColumn('Vendor'), ReportColumn('Jumlah', numeric: true, money: true),
            ],
            rows: [for (final e in b.expenses) [d(e.date), e.ref, e.title, e.category, e.vendor, e.amount]],
          ),
        ]);
      case ReportKind.pelanggan:
        await c.ensureCustomers();
        final cs = c.customers.data ?? const [];
        return doc([
          ReportTable(
            title: 'Pelanggan',
            columns: const [
              ReportColumn('Nama'), ReportColumn('Telepon'), ReportColumn('Kunjungan', numeric: true),
              ReportColumn('Belanja', numeric: true, money: true), ReportColumn('Terakhir'),
            ],
            rows: [for (final r in cs) [r.name, r.phone, r.visits, r.spent, d(r.lastVisit)]],
          ),
        ]);
      case ReportKind.kas:
        // Sama dgn export di layar Rekap Kas & web: sesi kas bulan berjalan.
        final month = DateTime(c.range.to.year, c.range.to.month, 1);
        final sessions = await context.read<CashRepository>().sessions(
            month: '${month.year}-${month.month.toString().padLeft(2, '0')}');
        return cashSessionsDoc(businessName: biz, month: month, rows: sessions);
      case ReportKind.pembatalan:
        await c.ensureCancellations();
        final cd = c.cancellations.data;
        return doc([
          ReportTable(
            title: 'Pembatalan & Refund',
            columns: const [
              ReportColumn('Tanggal'), ReportColumn('Jenis'), ReportColumn('Ref'), ReportColumn('Pelanggan'),
              ReportColumn('Alasan'), ReportColumn('Total', numeric: true, money: true), ReportColumn('Dibayar', numeric: true, money: true),
            ],
            rows: [
              for (final r in (cd?.rows ?? const <CancellationRow>[]))
                [d(r.date), _cancKindLabel(r.kind), r.ref, r.customer, r.reason, r.total, r.paid],
            ],
          ),
        ]);
      case ReportKind.labarugi:
        await c.ensureProfitLoss();
        final pl = c.profitLoss.data ?? const ProfitLoss();
        return doc([
          ReportTable(
            title: 'Laba & Rugi',
            columns: const [ReportColumn('Pos'), ReportColumn('Nilai', numeric: true, money: true)],
            rows: [
              ['Penjualan kotor', pl.grossSales],
              ['Diskon & potongan', -pl.discounts],
              ['Penjualan bersih', pl.netSales],
              ['HPP', -pl.cogs],
              ['Laba kotor', pl.grossProfit],
              ['Biaya operasional', -pl.expenses],
              ['Susut stok', -pl.shrinkage],
              ['Laba bersih', pl.netProfit],
              ['Sudah diterima', pl.received],
              ['Piutang (belum diterima)', pl.outstanding],
            ],
          ),
          ReportTable(
            title: 'Biaya per Kategori',
            columns: const [ReportColumn('Kategori'), ReportColumn('Jumlah', numeric: true, money: true)],
            rows: [for (final e in pl.expenseByCategory) [e.key, e.value]],
          ),
          ReportTable(
            title: 'Tren 6 Bulan',
            columns: const [
              ReportColumn('Bulan'), ReportColumn('Penjualan bersih', numeric: true, money: true),
              ReportColumn('HPP', numeric: true, money: true), ReportColumn('Biaya', numeric: true, money: true),
              ReportColumn('Laba bersih', numeric: true, money: true),
            ],
            rows: [for (final t in pl.trend) [t.month, t.netSales, t.cogs, t.expenses, t.netProfit]],
          ),
        ]);
      case ReportKind.okupansi:
        await c.ensureUtilization();
        final u = c.utilization.data;
        return doc([
          ReportTable(
            title: 'Okupansi Resource',
            columns: const [ReportColumn('Resource'), ReportColumn('Booking', numeric: true), ReportColumn('Jam', numeric: true), ReportColumn('Omzet', numeric: true, money: true)],
            rows: [for (final e in (u?.byResource ?? const <UtilResourceLine>[])) [e.name, e.bookings, e.hours, e.revenue]],
          ),
          ReportTable(
            title: 'Okupansi Meja',
            columns: const [ReportColumn('Meja'), ReportColumn('Order', numeric: true), ReportColumn('Omzet', numeric: true, money: true)],
            rows: [for (final e in (u?.byTable ?? const <UtilTableLine>[])) [e.label, e.orders, e.revenue]],
          ),
        ]);
      case ReportKind.dihapus:
        await c.ensureDeleted();
        final dd = c.deleted.data;
        return doc([
          ReportTable(
            title: 'Transaksi Dihapus',
            columns: const [
              ReportColumn('Dihapus'), ReportColumn('Kanal'), ReportColumn('Ref'), ReportColumn('Pelanggan'),
              ReportColumn('Status'), ReportColumn('Dihapus oleh'), ReportColumn('Alasan'),
              ReportColumn('Total', numeric: true, money: true), ReportColumn('Dibayar', numeric: true, money: true),
            ],
            rows: [
              for (final r in (dd?.rows ?? const <DeletedTxnRow>[]))
                [d(r.deletedAt), r.isPos ? 'Kasir' : 'Booking', r.ref, r.customer, r.status, r.deletedBy, r.deletedReason, r.total, r.paid],
            ],
          ),
        ]);
      case ReportKind.stok:
        final invRepo = context.read<InventoryRepository>();
        final items = await invRepo.items(trackedOnly: true);
        List<RecipeMenu> menus = const [];
        List<OpnameView> history = const [];
        try {
          menus = await invRepo.recipeMenus();
        } catch (_) {}
        try {
          history = await invRepo.opnameHistory();
        } catch (_) {}
        String fnum(double x) => x == x.roundToDouble() ? x.toStringAsFixed(0) : x.toStringAsFixed(2);
        return doc([
          ReportTable(
            title: 'Stok',
            columns: const [
              ReportColumn('Item'), ReportColumn('Kategori'), ReportColumn('Status'),
              ReportColumn('Sisa', numeric: true), ReportColumn('Satuan'),
              ReportColumn('Harga beli', numeric: true, money: true),
              ReportColumn('Nilai stok', numeric: true, money: true),
            ],
            rows: [
              for (final it in items)
                [
                  it.name,
                  it.category,
                  _stokStatusLabel(it.status),
                  it.stockQty,
                  it.unit,
                  it.costPrice,
                  (it.stockQty * it.costPrice).round(),
                ],
            ],
          ),
          if (menus.isNotEmpty)
            ReportTable(
              title: 'HPP & Margin Menu',
              columns: const [
                ReportColumn('Menu'),
                ReportColumn('Harga jual', numeric: true, money: true),
                ReportColumn('HPP/porsi', numeric: true, money: true),
                ReportColumn('Margin', numeric: true, money: true),
                ReportColumn('Margin %', numeric: true),
                ReportColumn('Porsi', numeric: true),
              ],
              rows: [
                for (final m in menus)
                  [m.name, m.itemPrice, m.hppPerPortion, m.margin, m.marginPct, m.portions < 0 ? 0 : m.portions],
              ],
            ),
          for (final v in history)
            if (v.session != null)
              ReportTable(
                title: 'Opname ${d(v.session!.closedAt ?? v.session!.startedAt)}'
                    '${v.session!.closedByName.isNotEmpty ? ' · ${v.session!.closedByName}' : ''}',
                columns: const [
                  ReportColumn('Item'),
                  ReportColumn('Sistem', numeric: true),
                  ReportColumn('Fisik', numeric: true),
                  ReportColumn('Selisih', numeric: true),
                  ReportColumn('Satuan'),
                ],
                rows: [
                  for (final l in v.lines.where((e) => (e.variance ?? 0) != 0))
                    [l.itemName, fnum(l.systemQty), fnum(l.countedQty ?? 0), fnum(l.variance ?? 0), l.unit],
                ],
              ),
        ]);
    }
  }

  Future<void> _printZReport() async {
    final c = context.read<ReportsController>();
    if (_printing) return;
    final bizName = context.read<AuthController>().workspace?.name ?? '';
    setState(() => _printing = true);
    try {
      await c.ensureSales();
      final data = c.sales.data;
      if (data == null) {
        if (mounted) BkToast.error(context, 'Data belum siap');
        return;
      }
      final rs = mounted ? await loadReceiptSettings(context) : null;
      final ok = await printZReport(
        businessName: bizName,
        dateLabel: c.range.label,
        methods: data.methods,
        totalReceived: data.totalReceived,
        products: data.products,
        totalItems: data.totalItems,
        receipt: rs,
      );
      if (!mounted) return;
      ok
          ? BkToast.success(context, 'Laporan tercetak')
          : BkToast.error(context, 'Printer belum terhubung',
              subtitle: 'Sambungkan printer thermal lalu coba lagi.');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mencetak', subtitle: '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _printing = false);
    }
  }
}

// ============================ DETAIL HERO & NOW HEADER ============================

const _kMon = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
String _monShort(int m) => (m >= 1 && m <= 12) ? _kMon[m] : '';

/// Hero angka utama per jenis laporan (dibangun dari ringkasan/overview).
class _DetailHero extends StatelessWidget {
  final ReportKind kind;
  final ReportBundle bundle;
  final ReportBundle? prev;
  final AsyncValue<SalesData> sales;
  const _DetailHero({required this.kind, required this.bundle, required this.prev, required this.sales});

  @override
  Widget build(BuildContext context) {
    final b = bundle;
    switch (kind) {
      case ReportKind.sales:
        return _hero('Omzet', 'Rp ${rupiah(b.omzet)}',
            'Diterima Rp ${rupiah(b.diterima)} · ${b.transaksi} transaksi',
            ReportBundle.deltaPct(b.omzet, prev?.omzet ?? 0));
      case ReportKind.cashIn:
        // Data dimuat di _CashInSection → hero dirender di sana.
        return const SizedBox.shrink();
      case ReportKind.promo:
        return _hero('Potongan promo', 'Rp ${rupiah(b.promoDiscount)}',
            '${b.promoOrders} transaksi berpromo periode ini',
            ReportBundle.deltaPct(b.promoDiscount, prev?.promoDiscount ?? 0));
      case ReportKind.terlaris:
        final items = sales.data?.totalItems;
        return _hero('Item terjual', items == null ? '-' : '$items item',
            'Produk & layanan terlaris periode ini', null);
      case ReportKind.transaksi:
        final aov = b.aov;
        return _hero('Transaksi', '${b.transaksi} nota',
            aov == null ? 'Total Rp ${rupiah(b.omzet)}' : 'Rp ${rupiah(b.omzet)} · rata Rp ${rupiah(aov)}',
            ReportBundle.deltaPct(b.transaksi, prev?.transaksi ?? 0));
      case ReportKind.piutang:
        final aging = context.watch<ReportsController>().aging.data;
        // Posisi saat ini (semua nota belum lunas), bukan per periode - sama
        // dgn bucket umur & daftar pelanggan di bawahnya (= web).
        return _hero('Total piutang', aging == null ? '…' : 'Rp ${rupiah(aging.totalAmount)}',
            aging == null ? 'Nota belum lunas' : '${aging.totalCount} nota belum lunas', null);
      case ReportKind.biaya:
        return _hero(
            'Total biaya',
            'Rp ${rupiah(b.biaya)}',
            b.biayaStok > 0
                ? '${b.expenses.length} pengeluaran · termasuk belanja stok Rp ${rupiah(b.biayaStok)}'
                : '${b.expenses.length} pengeluaran',
            ReportBundle.deltaPct(b.biaya, prev?.biaya ?? 0));
      case ReportKind.pelanggan:
        final list = context.watch<ReportsController>().customers.data;
        final spent = list?.fold<int>(0, (t, c) => t + c.spent);
        return _hero('Pelanggan', '${b.customersCount}',
            spent == null ? 'Pembeli tercatat periode ini' : 'Total belanja Rp ${rupiah(spent)}', null);
      case ReportKind.pembatalan:
        final cd = context.watch<ReportsController>().cancellations.data;
        if (cd == null) return _hero('Pembatalan & Refund', '…', 'Batal, no-show & perlu refund', null);
        return _hero('Pembatalan & Refund', '${cd.cancelledCount + cd.noshowCount} nota',
            '${cd.cancelledCount} batal · ${cd.noshowCount} no-show · perlu refund Rp ${rupiah(cd.refundValue)}', null);
      case ReportKind.labarugi:
        final pl = context.watch<ReportsController>().profitLoss.data;
        if (pl == null) return _hero('Laba bersih', '…', 'Menghitung HPP & biaya', null);
        return _hero(pl.netProfit >= 0 ? 'Laba bersih' : 'Rugi bersih',
            '${pl.netProfit < 0 ? '−' : ''}Rp ${rupiah(pl.netProfit.abs())}',
            'Penjualan bersih Rp ${rupiah(pl.netSales)} · margin ${pl.pctOf(pl.netProfit)}%', null);
      case ReportKind.okupansi:
        final u = context.watch<ReportsController>().utilization.data;
        if (u == null) return _hero('Okupansi', '…', 'Resource & meja paling terpakai', null);
        final hours = u.byResource.fold<double>(0, (t, r) => t + r.hours);
        final bookings = u.byResource.fold<int>(0, (t, r) => t + r.bookings);
        final orders = u.byTable.fold<int>(0, (t, r) => t + r.orders);
        final bi = u.booking;
        if (bi != null && u.byResource.isNotEmpty && bi.resources.isNotEmpty) {
          return _hero('Rata-rata terisi', '${_fmt1(bi.overallPct)}%',
              '${_fmt1(bi.bookedHours)} jam terpakai dari ${_fmt1(bi.openHours * bi.resources.length)} jam buka · ${bi.valid} booking', null);
        }
        return u.byResource.isNotEmpty
            ? _hero('Okupansi', '${hours.toStringAsFixed(hours % 1 == 0 ? 0 : 1)} jam',
                '$bookings booking di ${u.byResource.length} resource', null)
            : _hero('Okupansi', '$orders order', '${u.byTable.length} meja terpakai', null);
      case ReportKind.dihapus:
        final dd = context.watch<ReportsController>().deleted.data;
        if (dd == null) return _hero('Transaksi Dihapus', '…', 'Siapa menghapus, kapan & alasannya', null);
        return _hero('Transaksi Dihapus', '${dd.entries} nota',
            'Nilai Rp ${rupiah(dd.totalValue)} · siapa menghapus, kapan & alasannya', null);
      case ReportKind.stok:
        // Data stok dimuat di _StokSection → hero dirender di sana (angka nyata).
        return const SizedBox.shrink();
      case ReportKind.kas:
        return const SizedBox.shrink();
    }
  }

  Widget _hero(String cap, String big, String sub, double? delta) => reportHeroCard(cap, big, sub, delta);
}

/// Header waktu untuk laporan tanpa periode (Piutang) - posisi saat ini.
class _NowHeader extends StatelessWidget implements PreferredSizeWidget {
  const _NowHeader();
  @override
  Size get preferredSize => const Size.fromHeight(40);
  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    String two(int n) => n.toString().padLeft(2, '0');
    return _MaxW(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 2, 18, 12),
        child: Row(children: [
          const Icon(Icons.schedule_rounded, size: 15, color: BK.ink3),
          const SizedBox(width: 6),
          Text('Posisi per ${now.day} ${_monShort(now.month)} · ${two(now.hour)}:${two(now.minute)}',
              style: BKText.bodySm.copyWith(color: BK.ink3, fontWeight: FontWeight.w600)),
        ]),
      ),
    );
  }
}

Widget _errorView(BuildContext context, String msg, Future<void> Function() retry) {
  return ListView(
    children: [
      const SizedBox(height: 40),
      StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat laporan',
        hint: msg,
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: retry,
          child: const Text('Coba lagi'),
        ),
      ),
    ],
  );
}

// ============================ PERIOD HEADER ============================

/// Pembungkus konten laporan. Lebar-penuh (padding standar) - selaras dengan
/// Dashboard & Kasir yang juga lebar-penuh; header & body pakai ini agar sejajar.
class _MaxW extends StatelessWidget {
  final Widget child;
  const _MaxW({required this.child});
  @override
  Widget build(BuildContext context) => child;
}

/// Kontrol periode sebagai BAR HEADER (AppBar bottom): pil label (buka pemilih
/// preset/rentang) + panah maju/mundur. Bukan lagi kartu melayang di atas hero;
/// jadi bagian chrome header, ter-center ke lebar maks konten.
class _PeriodHeader extends StatelessWidget implements PreferredSizeWidget {
  final ReportsController controller;
  const _PeriodHeader({required this.controller});

  @override
  Size get preferredSize => const Size.fromHeight(52);

  static const _presets = [
    ReportPeriod.today,
    ReportPeriod.yesterday,
    ReportPeriod.week,
    ReportPeriod.days30,
    ReportPeriod.thisMonth,
  ];

  Future<void> _pickCustom(BuildContext context) async {
    final now = DateTime.now();
    final picked = await showRangeCalendarSheet(
      context,
      firstDate: DateTime(now.year - 3),
      lastDate: DateTime(now.year + 1, now.month, now.day), // boleh lihat omzet event mendatang
      initial: DateTimeRange(start: controller.range.from, end: controller.range.to),
    );
    if (picked != null) controller.setCustom(picked.start, picked.end);
  }

  Future<void> _openMenu(BuildContext context) async {
    final sel = await showModalBottomSheet<ReportPeriod>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Container(
              width: 40, height: 4,
              margin: const EdgeInsets.only(bottom: 8),
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
            ),
            for (final p in _presets)
              ListTile(
                dense: true,
                title: Text(p.label, style: BKText.bodyMd),
                trailing: controller.range.preset == p ? const Icon(Icons.check_rounded, color: BK.accent, size: 20) : null,
                onTap: () => Navigator.of(ctx).pop(p),
              ),
            ListTile(
              dense: true,
              leading: const Icon(Icons.calendar_today_rounded, size: 18, color: BK.ink2),
              title: const Text('Rentang khusus…', style: BKText.bodyMd),
              trailing: controller.range.preset == ReportPeriod.custom ? const Icon(Icons.check_rounded, color: BK.accent, size: 20) : null,
              onTap: () => Navigator.of(ctx).pop(ReportPeriod.custom),
            ),
          ]),
        ),
      ),
    );
    if (sel == null) return;
    if (sel == ReportPeriod.custom) {
      if (context.mounted) await _pickCustom(context);
    } else {
      controller.setPreset(sel);
    }
  }

  @override
  Widget build(BuildContext context) {
    final range = controller.range;
    return _MaxW(
      child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 2, 16, 10),
      child: Row(children: [
        Expanded(
          child: InkWell(
            borderRadius: BorderRadius.circular(BK.rPill),
            onTap: () => _openMenu(context),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
              decoration: BoxDecoration(
                color: BK.card,
                borderRadius: BorderRadius.circular(BK.rPill),
                border: Border.all(color: BK.line),
              ),
              child: Row(children: [
                const Icon(Icons.calendar_today_rounded, size: 15, color: BK.ink3),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(range.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                ),
                const SizedBox(width: 4),
                const Icon(Icons.expand_more_rounded, size: 18, color: BK.ink3),
              ]),
            ),
          ),
        ),
        const SizedBox(width: 8),
        _navBtn(Icons.chevron_left_rounded, controller.goPrev),
        _navBtn(Icons.chevron_right_rounded, controller.canGoNext ? controller.goNext : null),
      ]),
    ),
    );
  }

  Widget _navBtn(IconData icon, VoidCallback? onTap) => Container(
        margin: const EdgeInsets.only(left: 4),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r10),
          border: Border.all(color: BK.line),
        ),
        child: IconButton(
          onPressed: onTap,
          icon: Icon(icon, color: onTap == null ? BK.ink3 : BK.ink, size: 20),
          visualDensity: VisualDensity.compact,
        ),
      );
}

// ============================ TERLARIS (ADAPTIF MODE) ============================

/// Terlaris: adaptif menurut app_mode. Kasir → Produk; booking → Layanan;
/// hibrida → tab dua-duanya. Produk dari sales insight; Layanan dari resource-mix.
class _TerlarisSection extends StatefulWidget {
  final ReportsController controller;
  final AuthController auth;
  const _TerlarisSection({required this.controller, required this.auth});
  @override
  State<_TerlarisSection> createState() => _TerlarisSectionState();
}

class _TerlarisSectionState extends State<_TerlarisSection> {
  int _tab = 0; // 0 = produk, 1 = layanan

  @override
  void initState() {
    super.initState();
    // Tanpa POS tapi ada booking → mulai di tab Layanan.
    if (!widget.auth.hasPosActivity && widget.auth.bookingEnabled && !context.read<ReportsController>().cashierOnly) _tab = 1;
  }

  @override
  Widget build(BuildContext context) {
    final showProduk = widget.auth.hasPosActivity && !context.watch<ReportsController>().bookingOnly;
    // Laporan kasir: data booking disembunyikan (backend sudah membatasi ke POS).
    final showLayanan = widget.auth.bookingEnabled && !context.watch<ReportsController>().cashierOnly;
    final both = showProduk && showLayanan;
    final tab = both ? _tab : (showProduk ? 0 : 1);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (both) ...[
        _segTabs(),
        const SizedBox(height: 14),
      ],
      _sectionLabel(tab == 0 ? 'PRODUK TERLARIS' : 'LAYANAN TERLARIS'),
      const SizedBox(height: 4),
      Text('Jumlah terjual & omzet (sebelum diskon)', style: BKText.hintN),
      const SizedBox(height: 8),
      if (tab == 0) _produk() else _layanan(),
    ]);
  }

  Widget _segTabs() {
    Widget seg(String label, int i) => Expanded(
          child: GestureDetector(
            onTap: () => setState(() => _tab = i),
            child: Container(
              padding: const EdgeInsets.symmetric(vertical: 8),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: _tab == i ? BK.card : Colors.transparent,
                borderRadius: BorderRadius.circular(BK.r8),
              ),
              child: Text(label,
                  style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: _tab == i ? BK.ink : BK.ink3)),
            ),
          ),
        );
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
      child: Row(children: [seg('Produk', 0), seg('Layanan', 1)]),
    );
  }

  // Urut "terlaris" = jumlah terjual terbanyak; omzet jadi pemecah seri.
  int _byQtyThenRevenue(ProductLine a, ProductLine b) =>
      a.qty != b.qty ? b.qty.compareTo(a.qty) : b.revenue.compareTo(a.revenue);

  Widget _produk() {
    return widget.controller.sales.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (d) {
        final items = List<ProductLine>.from(d.products)..sort(_byQtyThenRevenue);
        final top = items.take(50).toList();
        if (top.isEmpty) return _empty('Belum ada produk terjual pada periode ini.');
        if (d.options.isEmpty) return _rankCard(top, 'pcs');
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _rankCard(top, 'pcs'),
          const SizedBox(height: 18),
          _sectionLabel('PILIHAN OPSI'),
          const SizedBox(height: 4),
          Text('Porsi per pilihan & total tambahan harga', style: BKText.hintN),
          const SizedBox(height: 8),
          _optionCard(d.options),
        ]);
      },
    );
  }

  Widget _layanan() {
    return widget.controller.resourceMix.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (list) {
        final items = List<ProductLine>.from(list)..sort(_byQtyThenRevenue);
        final top = items.take(50).toList();
        if (top.isEmpty) return _empty('Belum ada booking layanan pada periode ini.');
        return _rankCard(top, 'booking');
      },
    );
  }

  Widget _optionCard(List<OptionMixLine> items) {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(children: [
        for (int i = 0; i < items.length; i++) ...[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 11),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(items[i].name, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w600)),
                  Text(items[i].group, style: BKText.smallN),
                ]),
              ),
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                RichText(
                  text: TextSpan(children: [
                    TextSpan(text: '${items[i].qty}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                    TextSpan(text: ' porsi', style: BKText.smallN),
                  ]),
                ),
                if (items[i].extra > 0)
                  Text('+Rp ${rupiah(items[i].extra)}',
                      style: BKText.bodySm.copyWith(color: BK.ink2, fontWeight: FontWeight.w600)),
              ]),
            ]),
          ),
          if (i < items.length - 1) const Divider(height: 1, color: BK.line),
        ],
      ]),
    );
  }

  Widget _rankCard(List<ProductLine> items, String unit) {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(children: [
        for (int i = 0; i < items.length; i++) ...[
          _row(i + 1, items[i], unit),
          if (i < items.length - 1) const Divider(height: 1, color: BK.line),
        ],
      ]),
    );
  }

  // Satu baris menampilkan qty terjual (angka utama) + omzet (penyerta), tanpa
  // toggle - pembaca langsung lihat laku berapa & hasil berapa sekaligus.
  Widget _row(int rank, ProductLine p, String unit) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
          SizedBox(
            width: 22,
            child: Text('$rank', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: BK.ink3)),
          ),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w600)),
              if (p.category.isNotEmpty && p.category != 'lainnya' && p.category != 'layanan')
                Text(p.category, style: BKText.smallN),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            RichText(
              text: TextSpan(children: [
                TextSpan(text: '${p.qty}',
                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                TextSpan(text: ' $unit', style: BKText.smallN),
              ]),
            ),
            const SizedBox(height: 2),
            Text('Rp ${rupiah(p.revenue)}',
                style: BKText.bodySm.copyWith(color: BK.ink2, fontWeight: FontWeight.w600)),
          ]),
        ]),
      );
}

// ============================ RINGKASAN HEADER ============================

class _RingkasanHeader extends StatelessWidget {
  final ReportBundle bundle;
  final ReportBundle? prev;
  final bool showLaba;
  const _RingkasanHeader({required this.bundle, this.prev, this.showLaba = true});

  @override
  Widget build(BuildContext context) {
    final b = bundle;
    return Column(
      children: [
        if (showLaba) ...[
          _labaHero(b, prev),
          const SizedBox(height: 12),
        ],
        Row(children: [
          Expanded(child: _kpi('Omzet', 'Rp ${rupiah(b.omzet)}', BK.accent, Icons.trending_up_rounded,
              _delta(b.omzet, prev?.omzet, true))),
          const SizedBox(width: 10),
          Expanded(child: _kpi('Diterima', 'Rp ${rupiah(b.diterima)}', BK.live, Icons.check_circle_outline,
              _delta(b.diterima, prev?.diterima, true))),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: _kpi('Piutang', 'Rp ${rupiah(b.piutang)}', BK.pend, Icons.hourglass_bottom_rounded,
              _delta(b.piutang, prev?.piutang, false))),
          const SizedBox(width: 10),
          Expanded(child: _kpi('Transaksi', '${b.transaksi}', BK.ink, Icons.receipt_long_rounded,
              _delta(b.transaksi, prev?.transaksi, true))),
        ]),
        if (prev != null) ...[
          const SizedBox(height: 10),
          _CompareCard(current: b, prev: prev!, showProfit: showLaba),
        ],
      ],
    );
  }

  _DeltaChip? _delta(int cur, int? prevVal, bool higherIsBetter) {
    if (prevVal == null) return null;
    final pct = ReportBundle.deltaPct(cur, prevVal);
    if (pct == null) return null;
    return _DeltaChip(pct: pct, higherIsBetter: higherIsBetter);
  }

  Widget _kpi(String label, String value, Color color, IconData icon, _DeltaChip? delta) {
    return BKCard(
      padding: const EdgeInsets.all(13),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Label + delta di baris atas (delta menepi kanan) → baris nilai bebas
          // selebar kartu, tak lagi berebut ruang dengan badge %.
          Row(children: [
            Icon(icon, size: 16, color: color),
            const SizedBox(width: 6),
            Expanded(
              child: Text(label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.caption.copyWith(fontWeight: FontWeight.w600)),
            ),
            if (delta != null) ...[const SizedBox(width: 6), delta],
          ]),
          const SizedBox(height: 8),
          // Nilai pakai lebar penuh; FittedBox menyusutkan font (bukan memotong)
          // untuk angka besar → tak pernah "Rp 1.510...".
          SizedBox(
            width: double.infinity,
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(value, maxLines: 1, style: BKText.title),
            ),
          ),
        ],
      ),
    );
  }

  Widget _labaHero(ReportBundle b, ReportBundle? prev) {
    final positive = b.laba >= 0;
    final delta = prev == null ? null : ReportBundle.deltaPct(b.laba, prev.laba);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: BK.heroGradient,
        ),
        borderRadius: BorderRadius.circular(BK.radius),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            const Icon(Icons.account_balance_wallet_outlined, color: Colors.white70, size: 18),
            const SizedBox(width: 7),
            Text(positive ? 'Laba kotor' : 'Rugi',
                style: BKText.bodySm.copyWith(color: Colors.white70)),
            const Spacer(),
            if (delta != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                    color: Colors.white24, borderRadius: BorderRadius.circular(BK.r20)),
                child: Text(
                  '${delta >= 0 ? '▲' : '▼'} ${delta.abs().toStringAsFixed(0)}%',
                  style: BKText.small.copyWith(color: Colors.white),
                ),
              ),
          ]),
          const SizedBox(height: 8),
          Text('Rp ${rupiah(b.laba)}',
              style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text('Diterima Rp ${rupiah(b.diterima)} − Biaya Rp ${rupiah(b.biayaOperasional)}',
              style: BKText.hintN.copyWith(color: Colors.white70)),
        ],
      ),
    );
  }
}

/// Kartu komparasi periode ini vs periode lalu (dapat dilipat). Data prev sudah
/// tersedia dari respons (prev_summary), jadi tanpa request tambahan.
class _CompareCard extends StatefulWidget {
  final ReportBundle current;
  final ReportBundle prev;
  final bool showProfit;
  const _CompareCard({required this.current, required this.prev, required this.showProfit});

  @override
  State<_CompareCard> createState() => _CompareCardState();
}

class _CompareCardState extends State<_CompareCard> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final c = widget.current;
    final p = widget.prev;
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(children: [
        InkWell(
          onTap: () => setState(() => _open = !_open),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 11),
            child: Row(children: [
              const Icon(Icons.compare_arrows_rounded, size: 18, color: BK.ink2),
              const SizedBox(width: 10),
              const Expanded(
                child: Text('Bandingkan dengan periode lalu',
                    style: BKText.bodyMd),
              ),
              Icon(_open ? Icons.expand_less_rounded : Icons.expand_more_rounded, size: 20, color: BK.ink3),
            ]),
          ),
        ),
        if (_open) ...[
          const Divider(height: 1, color: BK.line),
          _row('Omzet', c.omzet, p.omzet, true, money: true),
          _row('Diterima', c.diterima, p.diterima, true, money: true),
          if (widget.showProfit) ...[
            _row('Laba kotor', c.laba, p.laba, true, money: true),
            _row('Biaya', c.biayaOperasional, p.biayaOperasional, false, money: true),
          ],
          _row('Transaksi', c.transaksi, p.transaksi, true),
          if (c.customersCount > 0 || p.customersCount > 0)
            _row('Pelanggan', c.customersCount, p.customersCount, true),
        ],
      ]),
    );
  }

  Widget _row(String label, int cur, int prev, bool higherIsBetter, {bool money = false}) {
    final pct = ReportBundle.deltaPct(cur, prev);
    String fmt(int v) => money ? 'Rp ${rupiah(v)}' : '$v';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: Row(children: [
        Expanded(
          flex: 3,
          child: Text(label, style: BKText.bodySm),
        ),
        Expanded(
          flex: 3,
          child: Text(fmt(cur),
              textAlign: TextAlign.right,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
        ),
        Expanded(
          flex: 3,
          child: Text(fmt(prev),
              textAlign: TextAlign.right,
              style: BKText.captionN),
        ),
        SizedBox(
          width: 52,
          child: Align(
            alignment: Alignment.centerRight,
            child: pct == null
                ? const Text('-', style: BKText.smallN)
                : _DeltaChip(pct: pct, higherIsBetter: higherIsBetter),
          ),
        ),
      ]),
    );
  }
}

class _DeltaChip extends StatelessWidget {
  final double pct;
  final bool higherIsBetter;
  const _DeltaChip({required this.pct, required this.higherIsBetter});

  @override
  Widget build(BuildContext context) {
    final up = pct >= 0;
    final good = up == higherIsBetter;
    final color = good ? BK.live : BK.crit;
    return Text(
      '${up ? '▲' : '▼'}${pct.abs().toStringAsFixed(0)}%',
      style: BKText.micro.copyWith(color: color),
    );
  }
}

// ============================ SECTIONS ============================

/// Penjualan: omzet per kanal + penerimaan per metode + produk terjual.
class _SalesSection extends StatefulWidget {
  final AsyncValue<SalesData> sales;
  final AuthController auth;
  final ReportBundle bundle; // omzet per kanal (booking/pos) dari overview
  const _SalesSection({required this.sales, required this.auth, required this.bundle});

  @override
  State<_SalesSection> createState() => _SalesSectionState();
}

class _SalesSectionState extends State<_SalesSection> {

  @override
  Widget build(BuildContext context) {
    return widget.sales.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (d) {
        // Laporan Penjualan (satu layar). Alur baca atas→bawah: berapa omzet
        // (hero) → kenapa segitu (Rincian omzet) → dari mana (kanal/metode) →
        // kapan (tren) → siapa yang jual (per kasir/jam) → apa yang laku
        // (terlaris). Section seragam: label + kartu, jeda 20.
        final showChannels = widget.auth.bookingEnabled && widget.auth.hasPosActivity &&
            context.watch<ReportsController>().channel == 'all';
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (widget.bundle.hasReconciliation) ...[
              _SalesBreakdownCard(bundle: widget.bundle),
              const SizedBox(height: 20),
            ],
            if (showChannels && (widget.bundle.bookingRevenue + widget.bundle.posRevenue) > 0) ...[
              _sectionLabel('OMZET PER KANAL'),
              const SizedBox(height: 8),
              Builder(builder: (_) {
                final booking = widget.bundle.bookingRevenue;
                final pos = widget.bundle.posRevenue;
                final total = booking + pos;
                return BKCard(
                  child: Column(children: [
                    _barRow('Booking', booking, total, BK.accent),
                    const SizedBox(height: 12),
                    _barRow('Kasir', pos, total, BK.pend),
                  ]),
                );
              }),
              const SizedBox(height: 20),
            ],
            _sectionLabel('PENERIMAAN PER METODE'),
            const SizedBox(height: 8),
            if (d.methods.isEmpty)
              _empty('Belum ada penerimaan pada periode ini.')
            else
              BKCard(
                child: Column(children: [
                  for (final m in d.methods) ...[
                    _barRow(m.label, m.amount, d.totalReceived, BK.live),
                    if (m != d.methods.last) const SizedBox(height: 12),
                  ],
                ]),
              ),
            const SizedBox(height: 20),
            if (d.series.length > 1) ...[
              _sectionLabel('TREN HARIAN'),
              const SizedBox(height: 8),
              BKCard(child: _TrendChart(series: d.series)),
              const SizedBox(height: 20),
            ],
            // Omzet per kasir & per jam (server-side, akurat seluruh periode).
            _BreakdownSection(breakdown: context.watch<ReportsController>().breakdown),
            // Terlaris mode-aware (Produk kasir + Layanan/resource booking).
            _TerlarisSection(
              controller: context.watch<ReportsController>(),
              auth: widget.auth,
            ),
          ],
        );
      },
    );
  }
}

/// Rincian omzet: satu kartu yang menurunkan **penjualan kotor → potongan →
/// penyesuaian aturan harga → omzet bersih** (omzet bersih ditonjolkan). Baris
/// "Diskon promo" bisa dibuka untuk melihat rincian per kode (dari
/// `/reports/promo-usage`); tiap kode & "transaksi berdiskon" dapat ditelusuri.
/// Menggabungkan bekas kartu Rekonsiliasi + section Pemakaian Promo agar tak
/// ada angka diskon yang muncul dua kali.
class _SalesBreakdownCard extends StatefulWidget {
  final ReportBundle bundle;
  const _SalesBreakdownCard({required this.bundle});
  @override
  State<_SalesBreakdownCard> createState() => _SalesBreakdownCardState();
}

class _SalesBreakdownCardState extends State<_SalesBreakdownCard> {
  Future<List<PromoUsageRow>>? _promoFuture;
  String? _key;
  bool _promoOpen = false;

  /// Baris nilai: label (+ hint opsional) di kiri, nominal di kanan.
  Widget _row(String label, int value,
      {bool minus = false, Color? color, String? hint, bool indent = false}) {
    final sign = value == 0 ? '' : (minus || value < 0 ? '− ' : '');
    return Padding(
      padding: EdgeInsets.fromLTRB(indent ? 14 : 0, 5, 0, 5),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: (indent ? BKText.bodySm : BKText.bodyMd).copyWith(color: indent ? BK.ink2 : BK.ink)),
            if (hint != null) Text(hint, style: BKText.hintN),
          ]),
        ),
        Text('${sign}Rp ${rupiah(value.abs())}',
            style: (indent ? BKText.bodySm : BKText.bodyMd)
                .copyWith(fontWeight: FontWeight.w800, color: color ?? BK.ink)),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final b = widget.bundle;
    final r = context.watch<ReportsController>().range;
    if (b.promoOrders > 0 && _key != r.key) {
      _key = r.key;
      _promoFuture = context.read<ReportsRepository>().promoUsage(from: r.from, to: r.to);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _sectionLabel('RINCIAN OMZET'),
      const SizedBox(height: 4),
      Text('Dari penjualan kotor ke omzet bersih', style: BKText.hintN),
      const SizedBox(height: 8),
      BKCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _row('Penjualan kotor', b.grossTotal, hint: 'Qty × harga item, sebelum diskon'),
          if (b.discountTotal > 0 || b.ruleAdjust != 0 || b.noshowForfeit > 0) const Divider(height: 14, color: BK.line),
          if (b.promoDiscount > 0) _promoLine(b, r),
          if (b.rewardDiscount > 0) _row('Diskon reward membership', b.rewardDiscount, minus: true, color: BK.live),
          if (b.pointsDiscount > 0) _row('Tukar poin loyalti', b.pointsDiscount, minus: true, color: BK.live),
          if (b.otherDiscount > 0) _row('Potongan lainnya', b.otherDiscount, minus: true, color: BK.live),
          if (b.ruleAdjust != 0)
            _row(b.ruleAdjust < 0 ? 'Aturan harga (happy hour)' : 'Aturan harga (peak)', b.ruleAdjust,
                color: b.ruleAdjust < 0 ? BK.live : BK.ink),
          if (b.noshowForfeit > 0)
            _row('Hangus (batal / tidak hadir)', b.noshowForfeit,
                minus: true, hint: '${b.noshowOrders} booking · hanya uang yang dibayar diakui'),
          // Omzet bersih = angka hero di atas. Ditampilkan sebagai baris total
          // biasa (bukan bilah tersorot) agar tak menduakan hero.
          const Divider(height: 16, color: BK.line),
          Row(children: [
            Expanded(child: Text('Omzet bersih', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700))),
            Text('Rp ${rupiah(b.omzet)}',
                style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          ]),
        ]),
      ),
    ]);
  }

  /// Baris "Diskon promo" yang bisa dibuka → rincian per kode (inline).
  Widget _promoLine(ReportBundle b, dynamic r) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      InkWell(
        borderRadius: BorderRadius.circular(BK.r8),
        onTap: () => setState(() => _promoOpen = !_promoOpen),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Text('Diskon promo', style: BKText.bodyMd),
                  const SizedBox(width: 4),
                  Icon(_promoOpen ? Icons.expand_less_rounded : Icons.expand_more_rounded, size: 18, color: BK.ink3),
                ]),
                Text('${b.promoOrders} transaksi · ketuk untuk rincian', style: BKText.hintN),
              ]),
            ),
            Text('− Rp ${rupiah(b.promoDiscount)}',
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: BK.live)),
          ]),
        ),
      ),
      if (_promoOpen)
        FutureBuilder<List<PromoUsageRow>>(
          future: _promoFuture,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) {
              return const Padding(padding: EdgeInsets.only(left: 14, top: 2, bottom: 6), child: _CardLoading(lines: 1));
            }
            final rows = snap.data ?? const <PromoUsageRow>[];
            if (rows.isEmpty) return const SizedBox.shrink();
            // Batasi inline ke beberapa teratas (sudah terurut potongan terbesar
            // dari server) agar kartu tak membengkak saat promonya banyak;
            // selebihnya dibuka di layar daftar lengkap.
            const maxInline = 5;
            final shown = rows.take(maxInline).toList();
            final rest = rows.length - shown.length;
            return Column(children: [
              for (final p in shown)
                InkWell(
                  borderRadius: BorderRadius.circular(BK.r8),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => _TxnDrillScreen(
                      title: 'Promo ${p.name}',
                      fetch: (repo) => repo.drillTransactions(from: r.from, to: r.to, promoId: p.id, promo: p.code),
                    ),
                  )),
                  child: _row('${p.name}  ·  ${p.orders} transaksi', p.discountTotal,
                      minus: true, color: BK.live, indent: true),
                ),
              if (rest > 0)
                InkWell(
                  borderRadius: BorderRadius.circular(BK.r8),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => _PromoUsageListScreen(rows: rows, from: r.from, to: r.to),
                  )),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 7, 0, 5),
                    child: Row(children: [
                      Text('+$rest promo lainnya',
                          style: BKText.bodySm.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                      const SizedBox(width: 2),
                      const Icon(Icons.chevron_right_rounded, size: 16, color: BK.accent),
                    ]),
                  ),
                ),
            ]);
          },
        ),
    ]);
  }
}

/// Daftar lengkap pemakaian promo per kode (dibuka dari "+N promo lainnya" di
/// Rincian Omzet). Tiap baris → transaksi yang memakai kode itu.
class _PromoUsageListScreen extends StatelessWidget {
  final List<PromoUsageRow> rows;
  final DateTime from;
  final DateTime to;
  const _PromoUsageListScreen({required this.rows, required this.from, required this.to});

  @override
  Widget build(BuildContext context) {
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('Pemakaian Promo', style: BKText.title),
        ),
        body: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            _sectionLabel('PER KODE', count: rows.length),
            const SizedBox(height: 8),
            BKCard(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
              child: Column(children: [
                for (int i = 0; i < rows.length; i++) ...[
                  InkWell(
                    onTap: () => Navigator.of(context).push(MaterialPageRoute(
                      builder: (_) => _TxnDrillScreen(
                        title: 'Promo ${rows[i].name}',
                        fetch: (repo) => repo.drillTransactions(from: from, to: to, promoId: rows[i].id, promo: rows[i].code),
                      ),
                    )),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 11),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(rows[i].name, style: BKText.bodyStrong),
                            Text('Kode ${rows[i].code} · ${rows[i].orders} transaksi', style: BKText.hintN),
                          ]),
                        ),
                        Text('− Rp ${rupiah(rows[i].discountTotal)}',
                            style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.live)),
                      ]),
                    ),
                  ),
                  if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
                ],
              ]),
            ),
          ],
        ),
      ),
    );
  }
}

/// Isi laporan "Promo & Voucher": daftar pemakaian promo per kode pada periode
/// (dari `/reports/promo-usage`) + bar proporsi potongan. Hero menampilkan total
/// potongan & transaksi berpromo. Ketuk baris → transaksi promo itu (kunci id).
class _PromoReportSection extends StatefulWidget {
  final ReportBundle bundle;
  const _PromoReportSection({required this.bundle});
  @override
  State<_PromoReportSection> createState() => _PromoReportSectionState();
}

class _PromoReportSectionState extends State<_PromoReportSection> {
  Future<List<PromoUsageRow>>? _future;
  Future<List<TxnRow>>? _txnFuture;
  String? _key;

  @override
  Widget build(BuildContext context) {
    final r = context.watch<ReportsController>().range;
    if (_key != r.key) {
      _key = r.key;
      final repo = context.read<ReportsRepository>();
      _future = repo.promoUsage(from: r.from, to: r.to);
      _txnFuture = repo.drillTransactions(from: r.from, to: r.to, discount: 'promo');
    }
    return FutureBuilder<List<PromoUsageRow>>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) return const _CardLoading(lines: 4);
        if (snap.hasError) return _sectionError('${snap.error}');
        final rows = snap.data ?? const <PromoUsageRow>[];
        if (rows.isEmpty) {
          return _empty('Belum ada pemakaian promo pada periode ini.');
        }
        final maxD = rows.fold<int>(0, (m, e) => e.discountTotal > m ? e.discountTotal : m);
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _sectionLabel('PEMAKAIAN PROMO', count: rows.length),
          const SizedBox(height: 4),
          Text('Ketuk promo untuk lihat transaksinya', style: BKText.hintN),
          const SizedBox(height: 8),
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
            child: Column(children: [
              for (int i = 0; i < rows.length; i++) ...[
                _row(context, rows[i], maxD, r),
                if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
              ],
            ]),
          ),
          const SizedBox(height: 20),
          _txnList(context, r),
        ]);
      },
    );
  }

  /// Daftar transaksi yang memakai promo (inline, cap 15 → layar penuh).
  Widget _txnList(BuildContext context, dynamic r) {
    return FutureBuilder<List<TxnRow>>(
      future: _txnFuture,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) return const _CardLoading(lines: 3);
        final rows = snap.data ?? const <TxnRow>[];
        if (rows.isEmpty) return const SizedBox.shrink();
        const maxInline = 15;
        final shown = rows.take(maxInline).toList();
        final more = rows.length > shown.length;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _sectionLabel('TRANSAKSI BERPROMO', count: rows.length),
          const SizedBox(height: 8),
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
            child: Column(children: [
              for (int i = 0; i < shown.length; i++) ...[
                _TxnRowTile(shown[i]),
                if (i < shown.length - 1) const Divider(height: 1, color: BK.line),
              ],
            ]),
          ),
          if (more)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(0, 36)),
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                  builder: (_) => _TxnDrillScreen(
                    title: 'Transaksi berpromo',
                    fetch: (repo) => repo.drillTransactions(from: r.from, to: r.to, discount: 'promo'),
                  ),
                )),
                icon: const Icon(Icons.receipt_long_rounded, size: 16),
                label: Text('Lihat semua ${rows.length} transaksi'),
              ),
            ),
        ]);
      },
    );
  }

  Widget _row(BuildContext context, PromoUsageRow p, int maxD, dynamic r) {
    final frac = maxD > 0 ? (p.discountTotal / maxD).clamp(0.0, 1.0) : 0.0;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r8),
      onTap: () => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => _TxnDrillScreen(
          title: 'Promo ${p.name}',
          fetch: (repo) => repo.drillTransactions(from: r.from, to: r.to, promoId: p.id, promo: p.code),
        ),
      )),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w700)),
                Text('Kode ${p.code} · ${p.orders} transaksi', style: BKText.hintN),
              ]),
            ),
            const SizedBox(width: 10),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text('− Rp ${rupiah(p.discountTotal)}',
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.live)),
              const SizedBox(height: 2),
              Text('omzet Rp ${rupiah(p.netTotal)}', style: BKText.smallN),
            ]),
          ]),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(BK.r4),
            child: LinearProgressIndicator(
              value: frac,
              minHeight: 5,
              backgroundColor: BK.card2,
              valueColor: const AlwaysStoppedAnimation<Color>(BK.live),
            ),
          ),
        ]),
      ),
    );
  }
}

/// Layar drill transaksi terfilter (dari breakdown/okupansi). Baris → detail nota.
class _TxnDrillScreen extends StatefulWidget {
  final String title;
  final Future<List<TxnRow>> Function(ReportsRepository repo) fetch;
  const _TxnDrillScreen({required this.title, required this.fetch});
  @override
  State<_TxnDrillScreen> createState() => _TxnDrillScreenState();
}

class _TxnDrillScreenState extends State<_TxnDrillScreen> {
  late Future<List<TxnRow>> _future;
  @override
  void initState() {
    super.initState();
    _future = widget.fetch(context.read<ReportsRepository>());
  }

  @override
  Widget build(BuildContext context) {
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text(widget.title, style: BKText.title),
        ),
        body: FutureBuilder<List<TxnRow>>(
          future: _future,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) {
              return const Padding(padding: EdgeInsets.all(16), child: _CardLoading(lines: 4));
            }
            if (snap.hasError) return _errorView(context, '${snap.error}', () async => setState(() => _future = widget.fetch(context.read<ReportsRepository>())));
            final rows = snap.data ?? const <TxnRow>[];
            if (rows.isEmpty) {
              return Padding(padding: const EdgeInsets.all(16), child: _empty('Tak ada transaksi untuk filter ini.'));
            }
            return ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              children: [
                _sectionLabel('TRANSAKSI', count: rows.length),
                const SizedBox(height: 8),
                BKCard(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                  child: Column(children: [
                    for (int i = 0; i < rows.length; i++) ...[
                      _TxnRowTile(rows[i]),
                      if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
                    ],
                  ]),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Layar drill biaya terfilter kategori. Baris → bottom-sheet detail biaya.
class _ExpenseDrillScreen extends StatefulWidget {
  final String title;
  final Future<List<ExpenseRow>> Function(ReportsRepository repo) fetch;
  const _ExpenseDrillScreen({required this.title, required this.fetch});
  @override
  State<_ExpenseDrillScreen> createState() => _ExpenseDrillScreenState();
}

class _ExpenseDrillScreenState extends State<_ExpenseDrillScreen> {
  late Future<List<ExpenseRow>> _future;
  @override
  void initState() {
    super.initState();
    _future = widget.fetch(context.read<ReportsRepository>());
  }

  @override
  Widget build(BuildContext context) {
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text(widget.title, style: BKText.title),
        ),
        body: FutureBuilder<List<ExpenseRow>>(
          future: _future,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) {
              return const Padding(padding: EdgeInsets.all(16), child: _CardLoading(lines: 4));
            }
            if (snap.hasError) return _errorView(context, '${snap.error}', () async => setState(() => _future = widget.fetch(context.read<ReportsRepository>())));
            final rows = snap.data ?? const <ExpenseRow>[];
            if (rows.isEmpty) {
              return Padding(padding: const EdgeInsets.all(16), child: _empty('Tak ada biaya untuk kategori ini.'));
            }
            final total = rows.fold<int>(0, (s, e) => s + e.amount);
            return ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              children: [
                _sectionLabel('BIAYA', count: rows.length),
                const SizedBox(height: 8),
                BKCard(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                  child: Column(children: [
                    for (int i = 0; i < rows.length; i++) ...[
                      _ExpenseRowTile(rows[i]),
                      if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
                    ],
                  ]),
                ),
                const SizedBox(height: 12),
                Text('Total Rp ${rupiah(total)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Drill-down Laporan Penjualan: omzet per kasir & jam ramai (Fase 2).
/// Sumber: /reports/sales-breakdown (server-side). Section otomatis sembunyi
/// bila data tak relevan (mis. per-kasir hanya '-' pada tenant booking_only).
class _BreakdownSection extends StatelessWidget {
  final AsyncValue<SalesBreakdown> breakdown;
  const _BreakdownSection({required this.breakdown});

  @override
  Widget build(BuildContext context) {
    final b = breakdown.data;
    if (b == null) return const SizedBox.shrink(); // loading/error → diam
    // Per-kasir bermakna hanya bila ada kasir nyata (bukan hanya '-' booking).
    final staff = b.byStaff.where((e) => e.label != '-' && e.revenue > 0).toList();
    final hours = b.byHour.where((e) => e.revenue > 0).toList();
    final staffTotal = staff.fold<int>(0, (s, e) => s + e.revenue);
    if (staff.isEmpty && hours.isEmpty) return const SizedBox.shrink();
    final r = context.read<ReportsController>().range;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (staff.isNotEmpty) ...[
          _sectionLabel('OMZET PER KASIR'),
          const SizedBox(height: 8),
          BKCard(
            child: Column(children: [
              for (final e in staff) ...[
                InkWell(
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => _TxnDrillScreen(
                      title: 'Kasir: ${e.label}',
                      fetch: (repo) => repo.drillTransactions(from: r.from, to: r.to, kasir: e.label),
                    ),
                  )),
                  child: _barRow(e.label, e.revenue, staffTotal, BK.accent),
                ),
                if (e != staff.last) const SizedBox(height: 12),
              ],
            ]),
          ),
          const SizedBox(height: 20),
        ],
        if (hours.isNotEmpty) ...[
          _sectionLabel('JAM RAMAI'),
          const SizedBox(height: 4),
          Text('Ketuk batang untuk lihat transaksinya', style: BKText.hintN),
          const SizedBox(height: 8),
          BKCard(
            child: _HourlyChart(
              hours: b.byHour,
              maxV: b.maxHourRevenue,
              onTap: (h) => Navigator.of(context).push(MaterialPageRoute(
                builder: (_) => _TxnDrillScreen(
                  title: 'Jam $h:00',
                  fetch: (repo) => repo.drillTransactions(from: r.from, to: r.to, hour: h),
                ),
              )),
            ),
          ),
          const SizedBox(height: 20),
        ],
      ],
    );
  }
}

/// Bar chart omzet per jam (0–23). Menampilkan hanya jam dengan transaksi agar
/// tak penuh 24 batang kosong; label jam di batang tertinggi.
class _HourlyChart extends StatelessWidget {
  final List<BreakdownLine> hours;
  final int maxV;
  final void Function(String hour)? onTap;
  const _HourlyChart({required this.hours, required this.maxV, this.onTap});

  @override
  Widget build(BuildContext context) {
    final active = hours.where((e) => e.revenue > 0).toList()
      ..sort((a, b) => int.parse(a.label).compareTo(int.parse(b.label)));
    if (active.isEmpty) return _empty('Belum ada transaksi pada periode ini.');
    return SizedBox(
      height: 130,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          for (final h in active)
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: onTap == null ? null : () => onTap!(h.label),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      Container(
                        height: maxV > 0 ? (h.revenue / maxV * 96).clamp(3.0, 96.0) : 3,
                        decoration: BoxDecoration(
                          color: BK.pend.withValues(alpha: 0.9),
                          borderRadius: const BorderRadius.vertical(top: Radius.circular(BK.r4)),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(h.label,
                          style: const TextStyle(fontSize: 9, color: BK.ink3)),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Bar chart tren harian sederhana (inline, tanpa lib berat).
class _TrendChart extends StatelessWidget {
  final List<TimePoint> series;
  const _TrendChart({required this.series});

  @override
  Widget build(BuildContext context) {
    final maxV = series.fold<int>(0, (m, p) => p.revenue > m ? p.revenue : m);
    return SizedBox(
      height: 120,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          for (int i = 0; i < series.length; i++)
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 1.5),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    Container(
                      height: maxV > 0 ? (series[i].revenue / maxV * 96).clamp(2.0, 96.0) : 2,
                      decoration: BoxDecoration(
                        color: BK.accent.withValues(alpha: 0.85),
                        borderRadius: const BorderRadius.vertical(top: Radius.circular(BK.r4)),
                      ),
                    ),
                    const SizedBox(height: 4),
                    if (series.length <= 14)
                      Text('${series[i].day.day}',
                          style: const TextStyle(fontSize: 9, color: BK.ink3)),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Baris label + bar proporsional + nilai rupiah.
Widget _barRow(String label, int value, int total, Color color) {
  final frac = total > 0 ? (value / total).clamp(0.0, 1.0) : 0.0;
  final pct = total > 0 ? (value / total * 100).round() : 0;
  return Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Row(children: [
        Expanded(
          child: Text(label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w600)),
        ),
        Text('Rp ${rupiah(value)}',
            style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
        const SizedBox(width: 6),
        Text('$pct%', style: BKText.smallN),
      ]),
      const SizedBox(height: 6),
      ClipRRect(
        borderRadius: BorderRadius.circular(BK.r6),
        child: LinearProgressIndicator(
          value: frac,
          minHeight: 7,
          backgroundColor: BK.card2,
          valueColor: AlwaysStoppedAnimation(color),
        ),
      ),
    ],
  );
}

/// Transaksi: header "N dari total", filter, load-more, baris tappable.
class _TxnSection extends StatelessWidget {
  final ReportsController controller;
  const _TxnSection({required this.controller});

  @override
  Widget build(BuildContext context) {
    final c = controller;
    return c.txns.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (page) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _filterBar(context, c),
            const SizedBox(height: 10),
            Text('Menampilkan ${page.rows.length} dari ${page.total}',
                style: BKText.caption.copyWith(fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            if (page.rows.isEmpty)
              _empty('Belum ada transaksi pada periode ini.')
            else
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                child: Column(children: [
                  for (int i = 0; i < page.rows.length; i++) ...[
                    _TxnRowTile(page.rows[i]),
                    if (i < page.rows.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
            if (page.hasMore) ...[
              const SizedBox(height: 12),
              Center(
                child: OutlinedButton(
                  onPressed: c.loadingMore ? null : c.loadMoreTxns,
                  style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
                  child: c.loadingMore
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : Text('Muat ${page.total - page.rows.length} lagi'),
                ),
              ),
            ],
          ],
        );
      },
    );
  }

  Widget _filterBar(BuildContext context, ReportsController c) {
    final f = c.txnFilter;
    final opts = c.txnFilterOptions;
    final hasExtra = opts.kasir.isNotEmpty || opts.methods.isNotEmpty;
    return Column(children: [
      _filterRow1(c, f),
      if (hasExtra) ...[
        const SizedBox(height: 8),
        Row(children: [
          if (opts.kasir.isNotEmpty)
            Expanded(
              child: _filterMenu<String?>(
                label: f.kasir ?? 'Semua kasir',
                value: f.kasir,
                items: {null: 'Semua kasir', for (final k in opts.kasir) k: k},
                onSelected: (v) => c.setTxnFilter(f.copyWith(kasir: v)),
              ),
            ),
          if (opts.kasir.isNotEmpty && opts.methods.isNotEmpty) const SizedBox(width: 8),
          if (opts.methods.isNotEmpty)
            Expanded(
              child: _filterMenu<String?>(
                label: f.method == null ? 'Semua metode' : (opts.methods[f.method] ?? f.method!),
                value: f.method,
                items: {null: 'Semua metode', ...opts.methods},
                onSelected: (v) => c.setTxnFilter(f.copyWith(method: v)),
              ),
            ),
        ]),
      ],
    ]);
  }

  Widget _filterRow1(ReportsController c, TxnFilter f) {
    return Row(children: [
      Expanded(
        child: _filterMenu<String?>(
          label: f.statusLabel,
          value: f.status,
          items: const {null: 'Semua status', 'settled': 'Lunas', 'partial': 'DP', 'unpaid': 'Belum bayar'},
          onSelected: (v) => c.setTxnFilter(f.copyWith(status: v)),
        ),
      ),
      // Kanal booking/kasir kini lewat _ChannelBar di atas laporan.
    ]);
  }

  Widget _filterMenu<T>({
    required String label,
    required T value,
    required Map<T, String> items,
    required ValueChanged<T> onSelected,
  }) {
    return PopupMenuButton<T>(
      initialValue: value,
      onSelected: onSelected,
      itemBuilder: (_) => [
        for (final e in items.entries) PopupMenuItem(value: e.key, child: Text(e.value)),
      ],
      child: Container(
        height: 38,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r8),
          border: Border.all(color: BK.line),
        ),
        child: Row(children: [
          Expanded(
            child: Text(label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodySm.copyWith(color: BK.ink)),
          ),
          const Icon(Icons.expand_more_rounded, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }
}

/// Piutang: order/booking belum lunas (outstanding>0). Total dari ringkasan.
/// Ringkasan umur piutang (aging) - dihitung client-side dari tanggal tiap nota
/// belum lunas. Bucket standar: 0–7, 8–30, dan >30 hari. Catatan: hanya menakar
/// baris yang sudah termuat (halaman aktif); untuk aging seluruh piutang lintas
/// halaman perlu agregasi server (Fase berikutnya).
class _Aging {
  final int count0, count1, count2; // jumlah nota per bucket
  final int amt0, amt1, amt2; // total sisa per bucket
  const _Aging(this.count0, this.count1, this.count2, this.amt0, this.amt1, this.amt2);

  static _Aging of(List<TxnRow> unpaid) {
    final now = DateTime.now();
    int c0 = 0, c1 = 0, c2 = 0, a0 = 0, a1 = 0, a2 = 0;
    for (final t in unpaid) {
      final days = t.date == null ? 0 : now.difference(t.date!).inDays;
      if (days <= 7) {
        c0++;
        a0 += t.outstanding;
      } else if (days <= 30) {
        c1++;
        a1 += t.outstanding;
      } else {
        c2++;
        a2 += t.outstanding;
      }
    }
    return _Aging(c0, c1, c2, a0, a1, a2);
  }
}

class _AgingBuckets extends StatelessWidget {
  final _Aging aging;
  const _AgingBuckets({required this.aging});

  @override
  Widget build(BuildContext context) {
    final total = aging.amt0 + aging.amt1 + aging.amt2;
    final buckets = [
      ('0–7 hari', aging.count0, aging.amt0, BK.live),
      ('8–30 hari', aging.count1, aging.amt1, BK.pend),
      ('>30 hari', aging.count2, aging.amt2, BK.crit),
    ];
    // Satu kartu: bar proporsi + 3 baris (label · nota · nominal rata kanan) -
    // nominal tak pernah terpotong seperti grid 3 kolom sebelumnya.
    return BKCard(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 6),
      child: Column(children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(99),
          child: SizedBox(
            height: 6,
            child: total <= 0
                ? Container(color: BK.line)
                : Row(children: [
                    for (final b in buckets)
                      if (b.$3 > 0) Expanded(flex: b.$3, child: Container(color: b.$4)),
                  ]),
          ),
        ),
        const SizedBox(height: 8),
        for (final b in buckets)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 7),
            child: Row(children: [
              Container(width: 8, height: 8, decoration: BoxDecoration(color: b.$4, shape: BoxShape.circle)),
              const SizedBox(width: 8),
              Text(b.$1, style: BKText.body),
              const SizedBox(width: 6),
              Text('· ${b.$2} nota', style: BKText.hintN),
              const Spacer(),
              Text('Rp ${rupiah(b.$3)}',
                  style: BKText.bodyStrong.copyWith(color: b.$3 == 0 ? BK.ink3 : BK.ink)),
            ]),
          ),
      ]),
    );
  }
}

class _PiutangSection extends StatelessWidget {
  final ReportBundle bundle;
  final ReportsController controller;
  const _PiutangSection({required this.bundle, required this.controller});

  @override
  Widget build(BuildContext context) {
    return controller.txns.when(
      loading: () => const _CardLoading(lines: 3),
      error: (e) => _sectionError('$e'),
      data: (page) {
        final unpaid = page.rows.where((t) => t.outstanding > 0).toList();
        // Utamakan aging server (akurat seluruh piutang); fallback ke hitung
        // client dari halaman termuat bila endpoint belum tersedia/ter-deploy.
        final srv = controller.aging.data;
        final aging = srv != null
            ? _Aging(srv.count0, srv.count1, srv.count2, srv.amt0, srv.amt1, srv.amt2)
            : _Aging.of(unpaid);
        final agingHasData = srv != null ? srv.totalCount > 0 : unpaid.isNotEmpty;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (agingHasData) ...[
              _sectionLabel('UMUR PIUTANG'),
              const SizedBox(height: 8),
              _AgingBuckets(aging: aging),
            ],
            if (controller.receivablesByCustomer.isNotEmpty) ...[
              const SizedBox(height: 16),
              _DebtorList(rows: controller.receivablesByCustomer),
            ],
          ],
        );
      },
    );
  }
}

/// Biaya: daftar + breakdown kategori + rasio biaya:omzet.
String _cancKindLabel(String kind) => switch (kind) {
      'no_show' => 'No-show',
      'refund' => 'Perlu refund',
      _ => 'Dibatalkan',
    };
Color _cancKindColor(String kind) => switch (kind) {
      'no_show' => BK.pend,
      'refund' => BK.accent,
      _ => BK.crit,
    };

/// Laporan Pembatalan & Refund (Fase 3): ringkasan per jenis + daftar nota batal/
/// no-show/perlu-refund. Baris tap → detail nota (booking/kasir).
class _PembatalanSection extends StatelessWidget {
  final ReportsController controller;
  const _PembatalanSection({required this.controller});

  @override
  Widget build(BuildContext context) {
    return controller.cancellations.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (d) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            StatListCard([
              StatRow('Dibatalkan', '${d.cancelledCount} · Rp${rupiah(d.cancelledValue)}', dot: BK.crit),
              StatRow('No-show', '${d.noshowCount} · Rp${rupiah(d.noshowValue)}', dot: BK.pend),
              StatRow('Perlu refund', '${d.refundCount} · Rp${rupiah(d.refundValue)}', dot: BK.accent,
                  valueColor: d.refundCount > 0 ? BK.accent : null),
            ]),
            if (controller.cancelReasons.isNotEmpty) ...[
              const SizedBox(height: 18),
              _sectionLabel('ALASAN'),
              const SizedBox(height: 8),
              _InsightBars(
                rows: controller.cancelReasons,
                color: BK.crit,
                suffix: (r) => '${r.count}× · Rp ${rupiah(r.value)}',
              ),
            ],
            if (controller.noShowCustomers.isNotEmpty) ...[
              const SizedBox(height: 18),
              _sectionLabel('PELANGGAN NO-SHOW', count: controller.noShowCustomers.length),
              const SizedBox(height: 8),
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                child: Column(children: [
                  for (int i = 0; i < controller.noShowCustomers.length; i++) ...[
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(controller.noShowCustomers[i].label,
                                maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
                            const SizedBox(height: 2),
                            Text(
                                '${controller.noShowCustomers[i].count}× no-show · terakhir ${_fmtDate(controller.noShowCustomers[i].date)}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: BKText.hintN),
                          ]),
                        ),
                        if (controller.noShowCustomers[i].phone.isNotEmpty)
                          Text(controller.noShowCustomers[i].phone, style: BKText.hintN),
                      ]),
                    ),
                    if (i < controller.noShowCustomers.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
            ],
            const SizedBox(height: 18),
            _sectionLabel('DAFTAR', count: d.rows.length),
            const SizedBox(height: 8),
            if (d.rows.isEmpty)
              _empty('Tak ada pembatalan pada periode ini.')
            else
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                child: Column(children: [
                  for (int i = 0; i < d.rows.length; i++) ...[
                    _CancRowTile(d.rows[i]),
                    if (i < d.rows.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
          ],
        );
      },
    );
  }
}

class _CancRowTile extends StatelessWidget {
  final CancellationRow r;
  const _CancRowTile(this.r);

  @override
  Widget build(BuildContext context) {
    final color = _cancKindColor(r.kind);
    return InkWell(
      onTap: () => _openCancellation(context, r),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.r10)),
            child: Icon(
              r.kind == 'no_show' ? Icons.person_off_outlined : (r.kind == 'refund' ? Icons.reply_rounded : Icons.close_rounded),
              size: 18,
              color: color,
            ),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r.customer.isEmpty || r.customer == '-' ? (r.isPos ? 'Order kasir' : 'Booking') : r.customer,
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text('${_cancKindLabel(r.kind)}${r.reason.isEmpty ? '' : ' · ${r.reason}'} · ${_fmtDate(r.date)}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp ${rupiah(r.total)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
            if (r.kind == 'refund' && r.paid > 0)
              Text('refund Rp ${rupiah(r.paid)}', style: BKText.hintN.copyWith(color: BK.accent)),
          ]),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }
}

void _openCancellation(BuildContext context, CancellationRow r) {
  if (r.id.isEmpty) return;
  if (r.isPos) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => KasirOrderDetailScreen(orderId: r.id)));
    return;
  }
  Navigator.of(context).push(MaterialPageRoute(
    builder: (_) => BookingDetailScreen(
      booking: Booking(
        id: r.id,
        code: r.id.length >= 8 ? r.id.substring(0, 8).toUpperCase() : r.id,
        customer: r.customer == '-' ? '' : r.customer,
        resource: r.resource == '-' ? '' : r.resource,
        time: '',
        status: BookingStatus.pending,
        total: r.total,
        paid: r.paid,
        payStatus: '',
      ),
    ),
  ));
}

/// Transaksi Dihapus - laporan audit soft-delete: ringkasan (jumlah, nilai, uang
/// terbayar yang perlu ditinjau untuk refund) + daftar nota dengan siapa/kapan/
/// alasan. Rentang mem-filter KAPAN dihapus (bukan kapan transaksi terjadi).
class _DihapusSection extends StatelessWidget {
  final ReportsController controller;
  const _DihapusSection({required this.controller});

  @override
  Widget build(BuildContext context) {
    return controller.deleted.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (d) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            StatListCard([
              StatRow('Booking', '${d.bookingCount} nota', dot: BK.accent),
              StatRow('Kasir', '${d.posCount} nota', dot: BK.ink3),
              StatRow('Sudah dibayar', 'Rp${rupiah(d.paidValue)}', dot: BK.pend,
                  sub: 'Uang masuk yang perlu ditinjau refund', valueColor: d.paidValue > 0 ? BK.pend : null),
            ]),
            if (d.paidValue > 0) ...[
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.r10),
                ),
                child: Row(children: [
                  const Icon(Icons.info_outline_rounded, size: 18, color: BK.accent),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Ada uang yang sudah masuk pada nota yang dihapus. Menghapus TIDAK me-refund otomatis, kembalikan manual bila perlu.',
                      style: BKText.hintN,
                    ),
                  ),
                ]),
              ),
            ],
            if (controller.deletedByStaff.isNotEmpty) ...[
              const SizedBox(height: 18),
              _sectionLabel('PER STAF'),
              const SizedBox(height: 8),
              _InsightBars(
                rows: controller.deletedByStaff,
                color: BK.ink3,
                suffix: (r) =>
                    '${r.count} nota · Rp ${rupiah(r.value)}${r.extra > 0 ? ' · dibayar Rp ${rupiah(r.extra)}' : ''}',
              ),
            ],
            const SizedBox(height: 18),
            _sectionLabel('DAFTAR', count: d.rows.length),
            const SizedBox(height: 8),
            if (d.rows.isEmpty)
              _empty('Tak ada transaksi dihapus pada periode ini.')
            else
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                child: Column(children: [
                  for (int i = 0; i < d.rows.length; i++) ...[
                    _DeletedRowTile(d.rows[i]),
                    if (i < d.rows.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
          ],
        );
      },
    );
  }
}

class _DeletedRowTile extends StatelessWidget {
  final DeletedTxnRow r;
  const _DeletedRowTile(this.r);

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: () => _openDeleted(context, r),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(color: BK.crit.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.r10)),
            child: Icon(r.isPos ? Icons.point_of_sale_rounded : Icons.event_note_rounded, size: 18, color: BK.crit),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r.customer.isEmpty || r.customer == '-' ? (r.isPos ? 'Order kasir' : 'Booking') : r.customer,
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(
                'oleh ${r.deletedBy.isEmpty ? '-' : r.deletedBy} · ${_fmtDate(r.deletedAt)}${r.deletedReason.isEmpty ? '' : ' · ${r.deletedReason}'}',
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: BKText.hintN,
              ),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp ${rupiah(r.total)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
            if (r.paid > 0)
              Text('dibayar Rp ${rupiah(r.paid)}', style: BKText.hintN.copyWith(color: BK.accent)),
          ]),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }
}

void _openDeleted(BuildContext context, DeletedTxnRow r) {
  if (r.id.isEmpty) return;
  if (r.isPos) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => KasirOrderDetailScreen(orderId: r.id)));
    return;
  }
  Navigator.of(context).push(MaterialPageRoute(
    builder: (_) => BookingDetailScreen(
      booking: Booking(
        id: r.id,
        code: r.id.length >= 8 ? r.id.substring(0, 8).toUpperCase() : r.id,
        customer: r.customer == '-' ? '' : r.customer,
        resource: r.resource == '-' ? '' : r.resource,
        time: '',
        status: BookingStatus.pending,
        total: r.total,
        paid: r.paid,
        payStatus: r.paymentStatus,
      ),
    ),
  ));
}

String _stokStatusLabel(String s) => switch (s) {
      'out' => 'Habis',
      'low' => 'Menipis',
      'ok' => 'Aman',
      _ => 'Tak dilacak',
    };

/// Laporan Stok (posisi kini): ringkasan (jumlah item, menipis/habis, nilai stok)
/// + daftar item terlacak dengan status. Data dari modul inventory.
class _StokSection extends StatefulWidget {
  const _StokSection();
  @override
  State<_StokSection> createState() => _StokSectionState();
}

class _StokSectionState extends State<_StokSection> {
  late Future<(List<InventoryItem>, List<RecipeMenu>, List<OpnameView>)> _future;

  @override
  void initState() {
    super.initState();
    _future = _load();
  }

  Future<(List<InventoryItem>, List<RecipeMenu>, List<OpnameView>)> _load() async {
    final repo = context.read<InventoryRepository>();
    final items = await repo.items(trackedOnly: true);
    // menus & history best-effort (jangan gagalkan section bila salah satu error).
    List<RecipeMenu> menus = const [];
    List<OpnameView> history = const [];
    try {
      menus = await repo.recipeMenus();
    } catch (_) {}
    try {
      history = await repo.opnameHistory();
    } catch (_) {}
    return (items, menus, history);
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<(List<InventoryItem>, List<RecipeMenu>, List<OpnameView>)>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const _CardLoading(lines: 4);
        }
        if (snap.hasError) {
          // Modul mati (409) atau tak berizin → pesan ramah, bukan crash.
          return _empty('Modul stok belum aktif atau tak tersedia.');
        }
        final (items, recipeMenus, opnameHistory) =
            snap.data ?? (<InventoryItem>[], <RecipeMenu>[], <OpnameView>[]);
        final low = items.where((e) => e.status == 'low').length;
        final out = items.where((e) => e.status == 'out').length;
        final value = items.fold<int>(0, (s, e) => s + ((e.stockQty > 0 ? e.stockQty : 0) * e.costPrice).round());
        // HPP & untung: menu ber-resep + produk jual dilacak ber-harga beli
        // (paritas /admin/reports/stock web).
        final marginRows = <(String, int, int)>[
          for (final m in recipeMenus) (m.name, m.itemPrice, m.hppPerPortion),
          for (final it in items.where((e) => e.hasMargin)) (it.name, it.price.round(), it.costPrice.round()),
        ]..sort((a, b) => a.$1.toLowerCase().compareTo(b.$1.toLowerCase()));

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            reportHeroCard('Nilai stok', 'Rp ${rupiah(value)}',
                '${items.length} item dilacak · $low menipis · $out habis', null),
            const SizedBox(height: 16),
            const SizedBox(height: 18),
            _sectionLabel('DAFTAR', count: items.length),
            const SizedBox(height: 8),
            if (items.isEmpty)
              _empty('Belum ada item dilacak. Nyalakan "Lacak stok" di Menu.')
            else
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                child: Column(children: [
                  for (int i = 0; i < items.length; i++) ...[
                    _stokRow(items[i]),
                    if (i < items.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
            if (marginRows.isNotEmpty) ...[
              const SizedBox(height: 18),
              _sectionLabel('HPP & UNTUNG MENU', count: marginRows.length),
              const SizedBox(height: 8),
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                child: Column(children: [
                  for (int i = 0; i < marginRows.length; i++) ...[
                    _marginRow(marginRows[i]),
                    if (i < marginRows.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
            ],
            if (opnameHistory.isNotEmpty) ...[
              const SizedBox(height: 18),
              _sectionLabel('RIWAYAT OPNAME', count: opnameHistory.length),
              const SizedBox(height: 8),
              for (final v in opnameHistory) _opnameCard(v),
            ],
          ],
        );
      },
    );
  }

  // Baris HPP & margin per menu ber-resep.
  Widget _marginRow((String, int, int) r) {
    final (name, price, hpp) = r;
    final margin = price - hpp;
    final marginPos = margin >= 0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text('Jual Rp${rupiah(price)} · HPP Rp${rupiah(hpp)}', style: BKText.hintN),
          ]),
        ),
        const SizedBox(width: 8),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('Rp${rupiah(margin)}',
              style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: marginPos ? BK.live : BK.crit)),
          if (price > 0)
            Text('${(margin / price * 100).round()}%', style: BKText.hintN.copyWith(color: marginPos ? BK.live : BK.crit)),
        ]),
      ]),
    );
  }

  // Kartu satu sesi opname (audit): tanggal, aktor, ringkasan selisih.
  Widget _opnameCard(OpnameView v) {
    final s = v.session;
    if (s == null) return const SizedBox.shrink();
    final adjusted = v.lines.where((l) => (l.variance ?? 0) != 0).toList();
    String fmtDate(DateTime? d) {
      if (d == null) return '';
      const bl = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      return '${d.day} ${bl[d.month]} ${d.year} · ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    }

    String fmtNum(double x) => x == x.roundToDouble() ? x.toStringAsFixed(0) : x.toStringAsFixed(2);

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: BKCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text(fmtDate(s.closedAt ?? s.startedAt), style: BKText.bodyStrong)),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: (adjusted.isEmpty ? BK.live : BK.pend).withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(BK.r20),
              ),
              child: Text(adjusted.isEmpty ? 'Cocok semua' : '${adjusted.length} selisih',
                  style: BKText.small.copyWith(color: adjusted.isEmpty ? BK.live : BK.pend, fontWeight: FontWeight.w800)),
            ),
          ]),
          if (s.closedByName.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text('oleh ${s.closedByName}', style: BKText.hintN),
          ],
          if (adjusted.isNotEmpty) ...[
            const SizedBox(height: 10),
            for (final l in adjusted)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(children: [
                  Expanded(child: Text(l.itemName, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyN.copyWith(color: BK.ink))),
                  Text('${fmtNum(l.systemQty)} → ${fmtNum(l.countedQty ?? 0)} ${l.unit}', style: BKText.hintN),
                  const SizedBox(width: 8),
                  Text('${(l.variance ?? 0) > 0 ? '+' : '−'}${fmtNum((l.variance ?? 0).abs())}',
                      style: BKText.bodySm.copyWith(
                        fontWeight: FontWeight.w800,
                        color: (l.variance ?? 0) > 0 ? BK.accent : BK.crit,
                      )),
                ]),
              ),
          ],
        ]),
      ),
    );
  }

  Widget _stokRow(InventoryItem it) {
    final (Color color, String label) = switch (it.status) {
      'out' => (BK.crit, 'Habis'),
      'low' => (BK.pend, 'Menipis'),
      _ => (BK.live, 'Aman'),
    };
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(it.name, style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Row(children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.r20)),
                child: Text(label, style: BKText.small.copyWith(color: color, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 8),
              Text(it.category, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
            ]),
          ]),
        ),
        const SizedBox(width: 8),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text(it.qtyLabel, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          if (it.costPrice > 0)
            Text('Rp${rupiah(((it.stockQty > 0 ? it.stockQty : 0) * it.costPrice).round())}', style: BKText.hintN),
        ]),
      ]),
    );
  }
}

/// Laba & Rugi ringkas (Fase 3, mobile-only dari data overview): pendapatan
/// diterima − biaya = laba kotor, margin, plus biaya per kategori (dari halaman
/// biaya termuat). Catatan: laba berbasis kas DITERIMA, bukan akrual (piutang
/// belum masuk). Per-kategori biaya lintas halaman menyusul (server-side).
class _LabaRugiSection extends StatelessWidget {
  final ReportsController controller;
  const _LabaRugiSection({required this.controller});

  @override
  Widget build(BuildContext context) {
    return controller.profitLoss.when(
      loading: () => const _CardLoading(lines: 6),
      error: (e) => _sectionError('$e'),
      data: (pl) {
        Widget line(String label, int value, {bool bold = false, Color? color, String? hint}) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 9),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(label, style: bold ? BKText.bodyStrong : BKText.bodyMdN),
                    if (hint != null) Text(hint, style: BKText.hintN),
                  ]),
                ),
                Text('${value < 0 ? '− ' : ''}Rp ${rupiah(value.abs())}',
                    style: (bold ? BKText.bodyStrong : BKText.bodyMd).copyWith(
                        fontWeight: FontWeight.w800, color: color ?? (value < 0 ? BK.crit : BK.ink))),
              ]),
            );
        const div = Divider(height: 1, color: BK.line);
        final rng = controller.range;
        final maxTrend = pl.trend.fold<int>(1, (m, t) => [m, t.netSales, t.netProfit.abs()].reduce((a, b) => a > b ? a : b));
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!pl.inventoryEnabled || pl.itemsWithoutCost > 0) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.r10)),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Icon(Icons.info_outline_rounded, size: 18, color: BK.pend),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      !pl.inventoryEnabled
                          ? 'Modul stok belum aktif, jadi HPP belum dihitung. Aktifkan stok & isi harga beli agar margin akurat.'
                          : '${pl.itemsWithoutCost} item terjual belum punya harga beli, HPP-nya dihitung Rp 0.',
                      style: BKText.hintN,
                    ),
                  ),
                ]),
              ),
              const SizedBox(height: 12),
            ],
            BKCard(
              child: Column(children: [
                line('Penjualan kotor', pl.grossSales),
                div,
                line('Diskon & potongan', -pl.discounts),
                div,
                line('Penjualan bersih', pl.netSales, bold: true),
                div,
                line('HPP (harga pokok)', -pl.cogs),
                div,
                line('Laba kotor', pl.grossProfit, bold: true, hint: 'margin ${pl.pctOf(pl.grossProfit)}%'),
                div,
                line('Biaya operasional', -pl.expenses),
                if (pl.shrinkage != 0) ...[div, line('Susut stok', -pl.shrinkage)],
                div,
                line(pl.netProfit >= 0 ? 'Laba bersih' : 'Rugi bersih', pl.netProfit,
                    bold: true,
                    color: pl.netProfit >= 0 ? BK.live : BK.crit,
                    hint: 'margin ${pl.pctOf(pl.netProfit)}%'),
              ]),
            ),
            const SizedBox(height: 8),
            Text('Sudah diterima Rp ${rupiah(pl.received)} · piutang Rp ${rupiah(pl.outstanding)}',
                style: BKText.hintN),
            if (pl.expenseByCategory.isNotEmpty) ...[
              const SizedBox(height: 20),
              _sectionLabel('BIAYA PER KATEGORI'),
              const SizedBox(height: 8),
              BKCard(
                child: Column(children: [
                  for (final e in pl.expenseByCategory) ...[
                    InkWell(
                      onTap: () => Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => _ExpenseDrillScreen(
                          title: e.key,
                          fetch: (repo) => repo.drillExpenses(from: rng.from, to: rng.to, category: e.key),
                        ),
                      )),
                      child: _barRow(e.key, e.value, pl.expenses, BK.crit),
                    ),
                    if (e != pl.expenseByCategory.last) const SizedBox(height: 12),
                  ],
                ]),
              ),
            ],
            if (pl.trend.isNotEmpty) ...[
              const SizedBox(height: 20),
              _sectionLabel('TREN 6 BULAN'),
              const SizedBox(height: 8),
              BKCard(
                child: Column(children: [
                  SizedBox(
                    height: 130,
                    child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                      for (final t in pl.trend)
                        Expanded(
                          child: Column(mainAxisAlignment: MainAxisAlignment.end, children: [
                            Row(crossAxisAlignment: CrossAxisAlignment.end, mainAxisAlignment: MainAxisAlignment.center, children: [
                              Container(width: 10, height: 2 + 100 * t.netSales / maxTrend, color: BK.accent),
                              const SizedBox(width: 3),
                              Container(
                                  width: 10,
                                  height: 2 + 100 * t.netProfit.abs() / maxTrend,
                                  color: t.netProfit >= 0 ? BK.live : BK.crit),
                            ]),
                            const SizedBox(height: 4),
                            Text(_monShort(int.tryParse(t.month.length >= 7 ? t.month.substring(5, 7) : '') ?? 0),
                                style: BKText.hintN),
                          ]),
                        ),
                    ]),
                  ),
                  const SizedBox(height: 8),
                  Row(children: [
                    Container(width: 8, height: 8, color: BK.accent),
                    const SizedBox(width: 4),
                    Text('Penjualan bersih', style: BKText.hintN),
                    const SizedBox(width: 12),
                    Container(width: 8, height: 8, color: BK.live),
                    const SizedBox(width: 4),
                    Text('Laba bersih', style: BKText.hintN),
                  ]),
                ]),
              ),
            ],
          ],
        );
      },
    );
  }
}

/// Okupansi/Utilisasi (Fase 3): pemakaian resource (booking) & meja (POS).
/// Mode-aware: resource hanya bila bookingEnabled, meja hanya bila POS aktif.
class _OkupansiSection extends StatelessWidget {
  final ReportsController controller;
  final AuthController auth;
  const _OkupansiSection({required this.controller, required this.auth});

  @override
  Widget build(BuildContext context) {
    return controller.utilization.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (u) {
        final showResource = auth.bookingEnabled && u.byResource.isNotEmpty;
        final showTable = auth.hasPosActivity && u.byTable.isNotEmpty;
        if (!showResource && !showTable) {
          return _empty('Belum ada pemakaian pada periode ini.');
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (auth.bookingEnabled && u.booking != null) ...[
              _BookingInsightBlock(data: u.booking!, controller: controller),
              const SizedBox(height: 20),
            ] else if (showResource) ...[
              _sectionLabel('PER RESOURCE', count: u.byResource.length),
              const SizedBox(height: 8),
              BKCard(
                child: Column(children: [
                  for (final e in u.byResource) ...[
                    InkWell(
                      onTap: () {
                        final r = controller.range;
                        Navigator.of(context).push(MaterialPageRoute(
                          builder: (_) => _TxnDrillScreen(
                            title: e.name,
                            fetch: (repo) => repo.drillTransactions(from: r.from, to: r.to, resource: e.name),
                          ),
                        ));
                      },
                      child: _utilRow(e.name, '${e.bookings} booking · ${e.hours} jam', e.bookings, u.maxBookings, e.revenue, BK.accent),
                    ),
                    if (e != u.byResource.last) const SizedBox(height: 12),
                  ],
                ]),
              ),
              const SizedBox(height: 20),
            ],
            if (showTable) ...[
              _sectionLabel('PER MEJA', count: u.byTable.length),
              const SizedBox(height: 8),
              BKCard(
                child: Column(children: [
                  for (final e in u.byTable) ...[
                    _utilRow(e.label, '${e.orders} order', e.orders, u.maxOrders, e.revenue, BK.pend),
                    if (e != u.byTable.last) const SizedBox(height: 12),
                  ],
                ]),
              ),
            ],
          ],
        );
      },
    );
  }
}

String _fmt1(double v) {
  final r = (v * 10).round() / 10;
  return r % 1 == 0 ? r.toStringAsFixed(0) : r.toStringAsFixed(1).replaceAll('.', ',');
}

/// Laporan Booking: ringkasan + funnel status, tingkat terisi per resource
/// (jam terpakai vs jam buka), dan heatmap jam main.
class _BookingInsightBlock extends StatelessWidget {
  final BookingInsightData data;
  final ReportsController controller;
  const _BookingInsightBlock({required this.data, required this.controller});

  static const _days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  static const _order = [1, 2, 3, 4, 5, 6, 0];

  Widget _stat(String label, String value, String sub) => Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: BKText.hintN),
          const SizedBox(height: 2),
          Text(value, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
          Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final d = data;
    final funnel = <(String, int, Color)>[
      ('Selesai', d.completed, BK.live),
      ('Berjalan', d.active, BK.accent),
      ('Akan datang', d.upcoming, BK.pend),
      ('Batal', d.cancelled, BK.crit),
      ('No-show', d.noShow, BK.ink3),
    ];
    final rows = [...d.resources]..sort((a, b) {
        final c = b.pct.compareTo(a.pct);
        return c != 0 ? c : b.hours.compareTo(a.hours);
      });
    var maxCell = 0, minH = 24, maxH = -1;
    for (final row in d.heatmap) {
      for (var h = 0; h < 24; h++) {
        if (row[h] > 0) {
          if (row[h] > maxCell) maxCell = row[h];
          if (h < minH) minH = h;
          if (h > maxH) maxH = h;
        }
      }
    }
    var peakD = 0, peakH = 0, peakN = 0;
    for (var dd = 0; dd < 7; dd++) {
      for (var h = 0; h < 24; h++) {
        if (d.heatmap[dd][h] > peakN) {
          peakN = d.heatmap[dd][h];
          peakD = dd;
          peakH = h;
        }
      }
    }

    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _sectionLabel('RINGKASAN BOOKING'),
      const SizedBox(height: 8),
      BKCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            _stat('Total booking', '${d.total}', '${d.valid} terlaksana/terjadwal'),
            _stat('Rata-rata nilai', 'Rp ${rupiah(d.avgValue)}', 'per booking'),
          ]),
          const SizedBox(height: 12),
          Row(children: [
            _stat('Jam terjual', '${_fmt1(d.hoursSold)} jam', 'rata-rata ${_fmt1(d.avgDuration)} jam'),
            _stat('Dipesan', '${_fmt1(d.avgLeadDays)} hari', 'sebelum main'),
          ]),
          if (d.total > 0) ...[
            const SizedBox(height: 14),
            ClipRRect(
              borderRadius: BorderRadius.circular(BK.r6),
              child: SizedBox(
                height: 8,
                child: Row(children: [
                  for (final f in funnel)
                    if (f.$2 > 0) Expanded(flex: f.$2, child: Container(color: f.$3)),
                ]),
              ),
            ),
            const SizedBox(height: 8),
            Wrap(spacing: 12, runSpacing: 4, children: [
              for (final f in funnel)
                Row(mainAxisSize: MainAxisSize.min, children: [
                  Container(width: 8, height: 8, decoration: BoxDecoration(color: f.$3, shape: BoxShape.circle)),
                  const SizedBox(width: 4),
                  Text('${f.$1} ${f.$2}', style: BKText.hintN),
                ]),
            ]),
            if (d.cancelRatePct > 0) ...[
              const SizedBox(height: 6),
              Text('Batal + no-show ${_fmt1(d.cancelRatePct)}% dari semua booking.', style: BKText.hintN),
            ],
          ],
        ]),
      ),
      const SizedBox(height: 20),
      _sectionLabel('TINGKAT TERISI', count: rows.length),
      const SizedBox(height: 4),
      Text('Jam terpakai vs jam buka (${_fmt1(d.openHours)} jam / ${d.days} hari per resource).', style: BKText.hintN),
      const SizedBox(height: 8),
      BKCard(
        child: Column(children: [
          for (final e in rows) ...[
            InkWell(
              onTap: () {
                final r = controller.range;
                Navigator.of(context).push(MaterialPageRoute(
                  builder: (_) => _TxnDrillScreen(
                    title: e.name,
                    fetch: (repo) => repo.drillTransactions(from: r.from, to: r.to, resource: e.name),
                  ),
                ));
              },
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(e.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700))),
                  Text('${_fmt1(e.pct)}%', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w900)),
                ]),
                const SizedBox(height: 2),
                Text('${e.bookings} booking · ${_fmt1(e.hours)} jam · Rp ${rupiah(e.revenue)}', style: BKText.hintN),
                const SizedBox(height: 6),
                ClipRRect(
                  borderRadius: BorderRadius.circular(BK.r6),
                  child: LinearProgressIndicator(
                    value: (e.pct / 100).clamp(0.0, 1.0),
                    minHeight: 7,
                    backgroundColor: BK.card2,
                    valueColor: AlwaysStoppedAnimation(e.pct >= 60 ? BK.live : e.pct >= 25 ? BK.accent : BK.pend),
                  ),
                ),
              ]),
            ),
            if (e != rows.last) const SizedBox(height: 12),
          ],
        ]),
      ),
      ..._BookingMoreBlocks.build(d),
      if (maxCell > 0) ...[
        const SizedBox(height: 20),
        _sectionLabel('JAM RAMAI'),
        const SizedBox(height: 4),
        Text('Paling ramai: ${_days[peakD]} ${peakH.toString().padLeft(2, '0')}.00 (jam main terisi).', style: BKText.hintN),
        const SizedBox(height: 8),
        BKCard(
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const SizedBox(width: 30),
                for (var h = minH; h <= maxH; h++)
                  SizedBox(width: 24, child: Text(h.toString().padLeft(2, '0'), textAlign: TextAlign.center, style: BKText.hintN.copyWith(fontSize: 9))),
              ]),
              const SizedBox(height: 2),
              for (final dd in _order)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Row(children: [
                    SizedBox(width: 30, child: Text(_days[dd], style: BKText.hintN.copyWith(fontSize: 10))),
                    for (var h = minH; h <= maxH; h++)
                      Container(
                        width: 22,
                        height: 20,
                        margin: const EdgeInsets.symmetric(horizontal: 1),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(4),
                          color: d.heatmap[dd][h] > 0
                              ? BK.accent.withValues(alpha: 0.15 + 0.85 * d.heatmap[dd][h] / maxCell)
                              : BK.card2,
                        ),
                      ),
                  ]),
                ),
            ]),
          ),
        ),
      ],
    ]);
  }
}

/// Blok laporan Booking lanjutan: jadwal ke depan & tunggakan, asal booking +
/// lead time, pelanggan baru/kembali + reward, pendapatan tambahan.
class _BookingMoreBlocks {
  static Widget _split(List<(String, num, Color)> parts) {
    final total = parts.fold<num>(0, (t, p) => t + p.$2);
    if (total == 0) return Text('Belum ada data.', style: BKText.hintN);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(BK.r6),
        child: SizedBox(
          height: 8,
          child: Row(children: [
            for (final p in parts)
              if (p.$2 > 0) Expanded(flex: p.$2.round(), child: Container(color: p.$3)),
          ]),
        ),
      ),
      const SizedBox(height: 8),
      Wrap(spacing: 12, runSpacing: 4, children: [
        for (final p in parts)
          Row(mainAxisSize: MainAxisSize.min, children: [
            Container(width: 8, height: 8, decoration: BoxDecoration(color: p.$3, shape: BoxShape.circle)),
            const SizedBox(width: 4),
            Text('${p.$1} ${p.$2} (${(p.$2 * 100 / total).round()}%)', style: BKText.hintN),
          ]),
      ]),
    ]);
  }

  static Widget _kv(String label, String value, [String? sub]) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(label, style: BKText.bodyMd.copyWith(color: BK.ink2))),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(value, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
            if (sub != null) Text(sub, style: BKText.hintN),
          ]),
        ]),
      );

  static List<Widget> build(BookingInsightData d) {
    final p = d.pipeline, s = d.sources, c = d.customers, e = d.extras;
    String rp(String k, Map<String, dynamic> m) => 'Rp ${rupiah(d.n(m, k).round())}';
    final out = <Widget>[];
    if (p.isNotEmpty) {
      out.addAll([
        const SizedBox(height: 20),
        _sectionLabel('JADWAL KE DEPAN'),
        const SizedBox(height: 4),
        Text('Booking yang sudah masuk mulai hari ini (tak ikut filter periode).', style: BKText.hintN),
        const SizedBox(height: 8),
        BKCard(
          child: Column(children: [
            _kv('7 hari ke depan', '${d.n(p, 'next7_count')} booking', rp('next7_value', p)),
            _kv('30 hari ke depan', '${d.n(p, 'next30_count')} booking', rp('next30_value', p)),
            _kv('Sudah dibayar (DP)', rp('next30_paid', p)),
            _kv('Sisa akan ditagih', rp('next30_due', p)),
          ]),
        ),
      ]);
      if (d.n(p, 'overdue_count') > 0) {
        out.addAll([
          const SizedBox(height: 12),
          BKCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const Icon(Icons.warning_amber_rounded, size: 18, color: BK.pend),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('${d.n(p, 'overdue_count')} booking lewat belum lunas · sisa ${rp('overdue_due', p)}',
                      style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
                ),
              ]),
              const SizedBox(height: 8),
              for (final o in d.overdue)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${o['customer'] ?? '-'}', maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w600)),
                        Text('${o['resource'] ?? '-'} · ${_shortDate('${o['start_time'] ?? ''}')}', style: BKText.hintN),
                      ]),
                    ),
                    Text('Rp ${rupiah((num.tryParse('${o['balance_due'] ?? 0}') ?? 0).round())}',
                        style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: BK.pend)),
                  ]),
                ),
            ]),
          ),
        ]);
      }
    }
    if (s.isNotEmpty) {
      out.addAll([
        const SizedBox(height: 20),
        _sectionLabel('ASAL BOOKING'),
        const SizedBox(height: 8),
        BKCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            _split([('Online', d.n(s, 'online'), BK.accent), ('Admin', d.n(s, 'admin'), BK.ink3)]),
            const SizedBox(height: 14),
            Text('Dipesan berapa lama sebelum main', style: BKText.hintN.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            _split([
              ('Hari H', d.n(s, 'same_day'), BK.crit),
              ('1–3 hr', d.n(s, 'days_1_3'), BK.pend),
              ('4–7 hr', d.n(s, 'days_4_7'), BK.accent),
              ('>7 hr', d.n(s, 'over_7'), BK.live),
            ]),
          ]),
        ),
      ]);
    }
    if (c.isNotEmpty && e.isNotEmpty) {
      out.addAll([
        const SizedBox(height: 20),
        _sectionLabel('PELANGGAN & TAMBAHAN'),
        const SizedBox(height: 8),
        BKCard(
          child: Column(children: [
            _kv('Pelanggan booking', '${d.n(c, 'unique')}', '${d.n(c, 'new')} baru · ${d.n(c, 'returning')} kembali'),
            _kv('Repeat rate', '${_fmt1(d.n(c, 'repeat_rate_pct').toDouble())}%'),
            _kv('Reward ditukar', '${d.n(c, 'rewards_redeemed')}',
                d.n(c, 'rewards_value') > 0 ? rp('rewards_value', c) : null),
            const Divider(height: 16),
            _kv('Add-on', rp('addon_revenue', e), '${d.n(e, 'addon_bookings')} booking (${_fmt1(d.n(e, 'addon_attach_pct').toDouble())}%)'),
            _kv('Perpanjangan', '${d.n(e, 'extend_bookings')} booking', '+${_fmt1(d.n(e, 'extend_hours').toDouble())} jam'),
            _kv('Menu/F&B selama sesi', rp('fnb_revenue', e), '${d.n(e, 'fnb_bookings')} booking (${_fmt1(d.n(e, 'fnb_attach_pct').toDouble())}%)'),
          ]),
        ),
      ]);
    }
    return out;
  }

  static String _shortDate(String iso) {
    final t = DateTime.tryParse(iso)?.toLocal();
    if (t == null) return '-';
    const m = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${t.day} ${m[t.month - 1]}';
  }
}

/// Baris okupansi: nama + sub (jumlah/jam) + bar proporsional + omzet.
Widget _utilRow(String label, String sub, int value, int maxV, int revenue, Color color) {
  final frac = maxV > 0 ? (value / maxV).clamp(0.0, 1.0) : 0.0;
  return Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Row(children: [
        Expanded(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700))),
        Text('Rp ${rupiah(revenue)}', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
      ]),
      const SizedBox(height: 2),
      Text(sub, style: BKText.hintN),
      const SizedBox(height: 6),
      ClipRRect(
        borderRadius: BorderRadius.circular(BK.r6),
        child: LinearProgressIndicator(
          value: frac,
          minHeight: 7,
          backgroundColor: BK.card2,
          valueColor: AlwaysStoppedAnimation(color),
        ),
      ),
    ],
  );
}

class _BiayaSection extends StatelessWidget {
  final ReportBundle bundle;
  const _BiayaSection({required this.bundle});

  @override
  Widget build(BuildContext context) {
    final b = bundle;
    final byCat = <String, int>{};
    for (final e in b.expenses) {
      final k = e.category.isEmpty ? 'Lainnya' : e.category;
      byCat[k] = (byCat[k] ?? 0) + e.amount;
    }
    final cats = byCat.entries.toList()..sort((a, z) => z.value.compareTo(a.value));
    final ratio = b.omzet > 0 ? (b.biaya / b.omzet * 100).round() : null;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (ratio != null) ...[
          BKCard(
            child: Row(children: [
              const Icon(Icons.pie_chart_outline_rounded, size: 18, color: BK.crit),
              const SizedBox(width: 10),
              Expanded(
                child: Text('Rasio biaya terhadap omzet',
                    style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w600, color: BK.ink2)),
              ),
              Text('$ratio%',
                  style: BKText.title.copyWith(fontWeight: FontWeight.w900, color: BK.crit)),
            ]),
          ),
          const SizedBox(height: 16),
        ],
        if (cats.isNotEmpty) ...[
          _sectionLabel('PER KATEGORI'),
          const SizedBox(height: 8),
          BKCard(
            child: Column(children: [
              for (final c in cats) ...[
                _barRow(c.key, c.value, b.biaya, BK.crit),
                if (c != cats.last) const SizedBox(height: 12),
              ],
            ]),
          ),
          const SizedBox(height: 20),
        ],
        _sectionLabel('DAFTAR BIAYA', count: b.expenses.length),
        const SizedBox(height: 8),
        if (b.expenses.isEmpty)
          _empty('Belum ada biaya tercatat pada periode ini.')
        else
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
            child: Column(children: [
              for (int i = 0; i < b.expenses.length; i++) ...[
                _ExpenseRowTile(b.expenses[i]),
                if (i < b.expenses.length - 1) const Divider(height: 1, color: BK.line),
              ],
            ]),
          ),
      ],
    );
  }
}

/// Pelanggan: top customer by belanja.
class _CustomersSection extends StatelessWidget {
  final AsyncValue<List<CustomerRow>> customers;
  const _CustomersSection({required this.customers});

  @override
  Widget build(BuildContext context) {
    return customers.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (list) {
        if (list.isEmpty) return _empty('Belum ada pelanggan tercatat.');
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _sectionLabel('TOP PELANGGAN', count: list.length),
            const SizedBox(height: 8),
            BKCard(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
              child: Column(children: [
                for (int i = 0; i < list.length; i++) ...[
                  _customerTile(context, i + 1, list[i]),
                  if (i < list.length - 1) const Divider(height: 1, color: BK.line),
                ],
              ]),
            ),
          ],
        );
      },
    );
  }

  // Drill-down pelanggan: seed dari CustomerRow → CustomerDetailScreen refetch
  // profil kaya + ledger poin + riwayat (loyaltyPoints/notes/history diisi server).
  Widget _customerTile(BuildContext context, int rank, CustomerRow c) => InkWell(
        onTap: () => Navigator.of(context).push(MaterialPageRoute(
          builder: (_) => CustomerDetailScreen(
            customer: Customer(
              id: c.id,
              name: c.name,
              phone: c.phone,
              tier: c.tier,
              sessions: c.visits,
              spend: c.spent,
              lastVisit: c.lastVisit,
            ),
          ),
        )),
        child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
            child: Text('$rank',
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(c.name.isEmpty ? 'Tanpa nama' : c.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text('${c.visits} kunjungan${c.phone.isEmpty ? '' : ' · ${c.phone}'}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 8),
          Text('Rp ${rupiah(c.spent)}',
              style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
        ]),
      ),
      );
}

// ============================ SHARED SMALL WIDGETS ============================

Widget _sectionLabel(String text, {int? count}) {
  return Row(children: [
    Text(text,
        style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
    if (count != null) ...[
      const SizedBox(width: 8),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r20)),
        child: Text('$count',
            style: BKText.small.copyWith(color: BK.ink3)),
      ),
    ],
  ]);
}

Widget _empty(String msg) {
  return BKCard(
    child: Row(children: [
      const Icon(Icons.inbox_outlined, color: BK.ink3, size: 20),
      const SizedBox(width: 10),
      Expanded(child: Text(msg, style: BKText.bodyMdN.copyWith(color: BK.ink3))),
    ]),
  );
}

Widget _sectionError(String msg) {
  return BKCard(
    child: Row(children: [
      const Icon(Icons.wifi_off_rounded, color: BK.crit, size: 20),
      const SizedBox(width: 10),
      Expanded(child: Text(msg, maxLines: 3, overflow: TextOverflow.ellipsis, style: BKText.bodyMdN)),
    ]),
  );
}

class _CardLoading extends StatelessWidget {
  final int lines;
  const _CardLoading({this.lines = 3});
  @override
  Widget build(BuildContext context) {
    return BKCard(
      child: Column(children: [
        for (int i = 0; i < lines; i++) ...[
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 10),
            child: Row(children: [
              Expanded(child: BKSkeleton(width: 120, height: 12)),
              SizedBox(width: 10),
              BKSkeleton(width: 60, height: 12),
            ]),
          ),
          if (i < lines - 1) const Divider(height: 1, color: BK.line),
        ],
      ]),
    );
  }
}

String _fmtDate(DateTime? d) {
  if (d == null) return '';
  const months = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  final hh = d.hour.toString().padLeft(2, '0');
  final mm = d.minute.toString().padLeft(2, '0');
  return '${d.day} ${months[d.month]} · $hh:$mm';
}

/// Buka detail transaksi (POS → detail order; booking → detail booking self-load).
void _openTxn(BuildContext context, TxnRow t) {
  if (t.id.isEmpty) return;
  if (t.isPos) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => KasirOrderDetailScreen(orderId: t.id)));
    return;
  }
  Navigator.of(context).push(MaterialPageRoute(
    builder: (_) => BookingDetailScreen(
      booking: Booking(
        id: t.id,
        code: t.id.length >= 8 ? t.id.substring(0, 8).toUpperCase() : t.id,
        customer: t.customer == '-' ? '' : t.customer,
        resource: t.resource == '-' ? '' : t.resource,
        time: '',
        status: BookingStatus.pending,
        total: t.total,
        paid: t.paid,
        payStatus: t.paymentStatus,
      ),
    ),
  ));
}

class _TxnRowTile extends StatelessWidget {
  final TxnRow t;
  const _TxnRowTile(this.t);

  @override
  Widget build(BuildContext context) {
    final isPos = t.isPos;
    return InkWell(
      onTap: () => _openTxn(context, t),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: isPos ? BK.pendSoft : BK.accentSoft,
              borderRadius: BorderRadius.circular(BK.r10),
            ),
            child: Icon(isPos ? Icons.shopping_cart_outlined : Icons.event_note_outlined,
                size: 18, color: isPos ? BK.pend : BK.accent),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                t.customer.isEmpty || t.customer == '-' ? (isPos ? 'Order kasir' : 'Booking') : t.customer,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyStrong,
              ),
              const SizedBox(height: 2),
              Text(
                  [
                    if (t.resource.isNotEmpty && t.resource != '-') t.resource,
                    if (isPos && t.itemCount > 0) '${t.itemCount} item',
                    if (t.kasir.isNotEmpty && t.kasir != '-' && t.kasir != '-') t.kasir,
                    _fmtDate(t.date),
                  ].join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.hintN),
              if (t.discount > 0) ...[
                const SizedBox(height: 2),
                Text(
                  t.promoDiscount > 0 && t.promoLabel.isNotEmpty
                      ? 'Promo ${t.promoLabel} · −Rp ${rupiah(t.discount)}'
                      : 'Diskon −Rp ${rupiah(t.discount)}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.hintN.copyWith(color: BK.live, fontWeight: FontWeight.w600),
                ),
              ],
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(
              'Rp ${rupiah(t.total)}',
              style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.ink),
            ),
            const SizedBox(height: 3),
            _payPill(t.paymentStatus),
          ]),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }

  Widget _payPill(String status) {
    final s = status.toLowerCase();
    if (s == 'settled' || s == 'paid' || s == 'lunas') return Pill.live('Lunas');
    if (s == 'partial' || s == 'dp') return Pill.pend('DP');
    if (s.isEmpty) return Pill.mut('-');
    if (s == 'unpaid' || s == 'pending' || s == 'belum bayar') return Pill.mut('Belum bayar');
    return Pill.mut(status);
  }
}

class _ExpenseRowTile extends StatelessWidget {
  final ExpenseRow e;
  const _ExpenseRowTile(this.e);

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: () => _showExpenseDetail(context, e),
      child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(children: [
        Container(
          width: 38,
          height: 38,
          decoration: BoxDecoration(color: BK.critSoft, borderRadius: BorderRadius.circular(BK.r10)),
          child: const Icon(Icons.receipt_long_outlined, size: 18, color: BK.crit),
        ),
        const SizedBox(width: 11),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(e.title.isEmpty ? 'Biaya' : e.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text('${e.category.isEmpty ? '' : '${e.category} · '}${_fmtDate(e.date)}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.hintN),
          ]),
        ),
        const SizedBox(width: 8),
        Text('− Rp ${rupiah(e.amount)}',
            style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.crit)),
        const SizedBox(width: 4),
        const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
      ]),
    ),
    );
  }
}

/// Drill-down Biaya - detail satu pengeluaran. Field kaya (catatan/bukti/metode
/// bayar) belum ada di respons laporan; menyusul saat endpoint biaya diperkaya.
void _showExpenseDetail(BuildContext context, ExpenseRow e) {
  showModalBottomSheet<void>(
    context: context,
    backgroundColor: BK.card,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(BK.radius)),
    ),
    builder: (_) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)),
              ),
            ),
            const SizedBox(height: 16),
            Text(e.title.isEmpty ? 'Biaya' : e.title,
                style: BKText.h2.copyWith(fontWeight: FontWeight.w900)),
            const SizedBox(height: 4),
            Text('− Rp ${rupiah(e.amount)}',
                style: BKText.title.copyWith(fontWeight: FontWeight.w900, color: BK.crit)),
            const SizedBox(height: 16),
            _detailKV('Kategori', e.category.isEmpty ? '-' : e.category),
            _detailKV('Vendor', e.vendor.isEmpty ? '-' : e.vendor),
            _detailKV('Tanggal', e.date == null ? '-' : _fmtDate(e.date)),
            if (e.ref.isNotEmpty) _detailKV('Ref', e.ref),
          ],
        ),
      ),
    ),
  );
}

Widget _detailKV(String k, String v) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 96, child: Text(k, style: BKText.hintN)),
        const SizedBox(width: 12),
        Expanded(child: Text(v, style: BKText.bodyStrong)),
      ]),
    );

/// Skeleton shimmer meniru bentuk konten laporan (hero laba + 4 KPI + list).
class _ReportsSkeleton extends StatelessWidget {
  const _ReportsSkeleton();

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: EdgeInsets.fromLTRB(16, 6, 16, FloatingNavScope.reserveOf(context) + MediaQuery.of(context).padding.bottom + 16),
      physics: const AlwaysScrollableScrollPhysics(),
      children: [
        Container(
          height: 116,
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: BK.line),
          ),
          child: const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              BKSkeleton(width: 90, height: 12),
              SizedBox(height: 12),
              BKSkeleton(width: 180, height: 26),
              SizedBox(height: 10),
              BKSkeleton(width: 150, height: 10),
            ],
          ),
        ),
        const SizedBox(height: 12),
        for (int r = 0; r < 2; r++) ...[
          const Row(children: [
            Expanded(child: _CardSkeleton()),
            SizedBox(width: 10),
            Expanded(child: _CardSkeleton()),
          ]),
          const SizedBox(height: 10),
        ],
        const SizedBox(height: 12),
        const BKSkeleton(width: 120, height: 12),
        const SizedBox(height: 10),
        const _CardSkeleton(height: 160),
      ],
    );
  }
}

class _CardSkeleton extends StatelessWidget {
  final double height;
  const _CardSkeleton({this.height = 74});
  @override
  Widget build(BuildContext context) {
    return Container(
      height: height,
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: const Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          BKSkeleton(width: 60, height: 10),
          SizedBox(height: 10),
          BKSkeleton(width: 100, height: 16),
        ],
      ),
    );
  }
}

/// Batang horizontal insight (alasan batal / dihapus per staf): lebar ∝ jumlah.
class _InsightBars extends StatelessWidget {
  final List<InsightRow> rows;
  final Color color;
  final String Function(InsightRow r) suffix;
  const _InsightBars({required this.rows, required this.color, required this.suffix});

  @override
  Widget build(BuildContext context) {
    final maxCount = rows.fold<int>(0, (m, r) => r.count > m ? r.count : m);
    return BKCard(
      child: Column(children: [
        for (int i = 0; i < rows.length; i++) ...[
          if (i > 0) const SizedBox(height: 12),
          Row(children: [
            Expanded(
              child: Text(rows[i].label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
            ),
            const SizedBox(width: 8),
            Text(suffix(rows[i]), style: BKText.hintN),
          ]),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: maxCount == 0 ? 0 : rows[i].count / maxCount,
              minHeight: 6,
              backgroundColor: BK.card2,
              valueColor: AlwaysStoppedAnimation(color),
            ),
          ),
        ],
      ]),
    );
  }
}

/// Satu pelanggan berpiutang + tombol tagih via WhatsApp.
/// Daftar piutang per pelanggan: cari (nama/no HP) + urutan Terbesar/Terlama.
/// Tagih WA ada di layar detail pelanggan - baris cukup nama, info, nominal.
class _DebtorList extends StatefulWidget {
  final List<InsightRow> rows;
  const _DebtorList({required this.rows});
  @override
  State<_DebtorList> createState() => _DebtorListState();
}

class _DebtorListState extends State<_DebtorList> {
  final _q = TextEditingController();
  bool _oldest = false; // urut: false = sisa terbesar, true = nota terlama
  bool _overdue = false; // hanya yang lewat 30 hari

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  static int _age(InsightRow r) => r.date == null ? 0 : math.max(0, DateTime.now().difference(r.date!).inDays);

  Future<void> _openFilter() async {
    final res = await showFilterSheet(context, [
      ('Urutkan', const [('size', 'Sisa terbesar'), ('age', 'Nota terlama')], _oldest ? 'age' : 'size'),
      ('Tampilkan', const [('all', 'Semua pelanggan'), ('overdue', 'Lewat 30 hari')], _overdue ? 'overdue' : 'all'),
    ]);
    if (res == null) return;
    setState(() {
      _oldest = res[0] == 'age';
      _overdue = res[1] == 'overdue';
    });
  }

  @override
  Widget build(BuildContext context) {
    final q = _q.text.trim().toLowerCase();
    final rows = widget.rows
        .where((r) => q.isEmpty || r.label.toLowerCase().contains(q) || r.phone.contains(q))
        .where((r) => !_overdue || _age(r) > 30)
        .toList();
    if (_oldest) {
      rows.sort((a, b) => (a.date ?? DateTime(2100)).compareTo(b.date ?? DateTime(2100)));
    } else {
      rows.sort((a, b) => b.value.compareTo(a.value));
    }
    final filtered = _oldest || _overdue;
    final border = OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line));
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _sectionLabel('PER PELANGGAN', count: widget.rows.length),
      const SizedBox(height: 8),
      Row(children: [
        Expanded(
          child: TextField(
            controller: _q,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: 'Cari nama / nomor…',
              prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
              suffixIcon: _q.text.isEmpty
                  ? null
                  : IconButton(icon: const Icon(Icons.close, size: 18, color: BK.ink3), onPressed: () => setState(_q.clear)),
              isDense: true,
              filled: true,
              fillColor: BK.card,
              border: border,
              enabledBorder: border,
            ),
          ),
        ),
        const SizedBox(width: 8),
        filterIconButton(active: filtered, onTap: _openFilter),
      ]),
      const SizedBox(height: 8),
      if (rows.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 24),
          child: Center(child: Text('Tidak ada yang cocok', style: BKText.hintN)),
        )
      else
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
          child: Column(children: [
            for (int i = 0; i < rows.length; i++) ...[
              _DebtorTile(rows[i]),
              if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
            ],
          ]),
        ),
    ]);
  }
}

class _DebtorTile extends StatelessWidget {
  final InsightRow r;
  const _DebtorTile(this.r);

  static String _wa(String raw) {
    var d = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('0')) d = '62${d.substring(1)}';
    if (d.startsWith('8')) d = '62$d';
    return d.length >= 10 ? d : '';
  }

  @override
  Widget build(BuildContext context) {
    // Nota bertanggal ke depan (booking belum jalan) → 0, bukan minus.
    final age = r.date == null ? 0 : math.max(0, DateTime.now().difference(r.date!).inDays);
    return InkWell(
      onTap: () => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => _ReceivablesCustomerScreen(debtor: r),
      )),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text('${r.count} nota · ${age == 0 ? 'hari ini' : '$age hari'}', style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 12),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp ${rupiah(r.value)}',
                style: BKText.bodyStrong.copyWith(color: age > 30 ? BK.crit : BK.ink)),
            if (r.extra > 0) ...[
              const SizedBox(height: 2),
              Text('DP Rp ${rupiah(r.extra)}', style: BKText.hintN),
            ],
          ]),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }
}

enum _RcvSort { oldest, newest, largest }

/// Drill Piutang per pelanggan - semua nota belum lunasnya (posisi saat ini,
/// lintas periode). Hero + tombol Tagih WA + daftar nota ringkas; urut/filter
/// lewat ikon (sheet). Baris → detail nota. Paritas web receivables/customer.
class _ReceivablesCustomerScreen extends StatefulWidget {
  final InsightRow debtor;
  const _ReceivablesCustomerScreen({required this.debtor});
  @override
  State<_ReceivablesCustomerScreen> createState() => _ReceivablesCustomerScreenState();
}

class _ReceivablesCustomerScreenState extends State<_ReceivablesCustomerScreen> {
  late Future<List<TxnRow>> _future;
  String _channel = 'all'; // all | booking | pos
  String _age = 'all'; // all | 0_7 | 8_30 | 30_plus
  String _pay = 'all'; // all | dp | unpaid
  _RcvSort _sort = _RcvSort.oldest;

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _load() => _future = context.read<ReportsRepository>().receivablesForCustomer(widget.debtor.id);

  static int _days(TxnRow t) => t.date == null ? 0 : DateTime.now().difference(t.date!).inDays.clamp(0, 1 << 30);

  static String _bucket(int d) => d <= 7 ? '0_7' : (d <= 30 ? '8_30' : '30_plus');

  bool get _filtered => _channel != 'all' || _age != 'all' || _pay != 'all' || _sort != _RcvSort.oldest;

  List<TxnRow> _apply(List<TxnRow> rows) {
    final out = rows.where((t) {
      if (_channel == 'booking' && t.isPos) return false;
      if (_channel == 'pos' && !t.isPos) return false;
      if (_age != 'all' && _bucket(_days(t)) != _age) return false;
      if (_pay == 'dp' && t.paid <= 0) return false;
      if (_pay == 'unpaid' && t.paid > 0) return false;
      return true;
    }).toList();
    int ts(TxnRow t) => t.date?.millisecondsSinceEpoch ?? 0;
    out.sort((a, b) => switch (_sort) {
          _RcvSort.largest => b.outstanding.compareTo(a.outstanding),
          _RcvSort.newest => ts(b).compareTo(ts(a)),
          _RcvSort.oldest => ts(a).compareTo(ts(b)),
        });
    return out;
  }

  Future<void> _openFilter(bool mixed) async {
    final res = await showFilterSheet(context, [
      ('Urutkan', const [('oldest', 'Terlama dulu'), ('newest', 'Terbaru dulu'), ('largest', 'Sisa terbesar')], _sort.name),
      ('Umur', const [('all', 'Semua'), ('0_7', '0–7 hari'), ('8_30', '8–30 hari'), ('30_plus', 'Lewat 30 hari')], _age),
      ('Status bayar', const [('all', 'Semua'), ('dp', 'Sudah DP'), ('unpaid', 'Belum bayar')], _pay),
      if (mixed) ('Kanal', const [('all', 'Semua'), ('booking', 'Booking'), ('pos', 'Kasir')], _channel),
    ]);
    if (res == null) return;
    setState(() {
      _sort = _RcvSort.values.byName(res[0]);
      _age = res[1];
      _pay = res[2];
      if (mixed) _channel = res[3];
    });
  }

  Future<void> _tagih(String wa, int total, int count) async {
    final r = widget.debtor;
    final msg = 'Halo ${r.label}, kami ingin mengingatkan sisa tagihan Anda sebesar Rp ${rupiah(total)}'
        '${count > 1 ? ' ($count nota)' : ''}. Terima kasih.';
    final uri = Uri.parse('https://wa.me/$wa?text=${Uri.encodeComponent(msg)}');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      BkToast.error(context, 'Tak bisa membuka WhatsApp');
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.debtor;
    final wa = _DebtorTile._wa(r.phone);
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text(r.label, style: BKText.title, maxLines: 1, overflow: TextOverflow.ellipsis),
        ),
        body: FutureBuilder<List<TxnRow>>(
          future: _future,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) {
              return const Padding(padding: EdgeInsets.all(16), child: _CardLoading(lines: 4));
            }
            if (snap.hasError) return _errorView(context, '${snap.error}', () async => setState(_load));
            final all = snap.data ?? const <TxnRow>[];
            final rows = _apply(all);
            final total = all.fold<int>(0, (s, t) => s + t.outstanding);
            final oldest = all.fold<int>(0, (m, t) => _days(t) > m ? _days(t) : m);
            final mixed = all.any((t) => t.isPos) && all.any((t) => !t.isPos);
            return RefreshIndicator(
              onRefresh: () async {
                setState(_load);
                await _future;
              },
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
                children: [
                  reportHeroCard(
                    'Sisa piutang',
                    'Rp ${rupiah(total)}',
                    [
                      '${all.length} nota',
                      if (oldest > 0) 'tertua $oldest hari',
                      if (r.phone.isNotEmpty) r.phone,
                    ].join(' · '),
                    null,
                  ),
                  if (wa.isNotEmpty && total > 0) ...[
                    const SizedBox(height: 10),
                    SizedBox(
                      height: 44,
                      child: OutlinedButton.icon(
                        onPressed: () => _tagih(wa, total, all.length),
                        icon: const Icon(Icons.send_rounded, size: 18),
                        label: const Text('Tagih via WhatsApp'),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: BK.live,
                          side: BorderSide(color: BK.live.withValues(alpha: 0.4)),
                          backgroundColor: BK.card,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 18),
                  Row(children: [
                    Expanded(
                      child: _sectionLabel('NOTA BELUM LUNAS', count: rows.length),
                    ),
                    if (_filtered)
                      TextButton(
                        onPressed: () => setState(() {
                          _channel = 'all';
                          _age = 'all';
                          _pay = 'all';
                          _sort = _RcvSort.oldest;
                        }),
                        child: const Text('Reset'),
                      ),
                    filterIconButton(active: _filtered, onTap: () => _openFilter(mixed), size: 36),
                  ]),
                  const SizedBox(height: 8),
                  if (rows.isEmpty)
                    _empty(all.isEmpty ? 'Tidak ada piutang, semua nota sudah lunas.' : 'Tidak ada nota yang cocok dengan filter.')
                  else
                    BKCard(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
                      child: Column(children: [
                        for (int i = 0; i < rows.length; i++) ...[
                          _RcvNoteTile(rows[i]),
                          if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
                        ],
                      ]),
                    ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

/// Baris nota piutang ringkas - nama pelanggan tak diulang (sudah di judul).
/// Kiri: resource/order + tanggal & umur. Kanan: sisa + status bayar.
class _RcvNoteTile extends StatelessWidget {
  final TxnRow t;
  const _RcvNoteTile(this.t);

  @override
  Widget build(BuildContext context) {
    final days = t.date == null ? 0 : math.max(0, DateTime.now().difference(t.date!).inDays);
    final title = t.isPos
        ? (t.itemCount > 0 ? 'Order kasir · ${t.itemCount} item' : 'Order kasir')
        : (t.resource.isNotEmpty && t.resource != '-' ? t.resource : 'Booking');
    final when = t.date == null ? '' : '${t.date!.day} ${_monShort(t.date!.month)} ${t.date!.year}';
    return InkWell(
      onTap: () => _openTxn(context, t),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(
                [if (when.isNotEmpty) when, days == 0 ? 'hari ini' : '$days hari'].join(' · '),
                style: BKText.hintN,
              ),
            ]),
          ),
          const SizedBox(width: 12),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp ${rupiah(t.outstanding)}',
                style: BKText.bodyStrong.copyWith(color: days > 30 ? BK.crit : BK.ink)),
            const SizedBox(height: 2),
            Text(t.paid > 0 ? 'DP Rp ${rupiah(t.paid)}' : 'Belum bayar', style: BKText.hintN),
          ]),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }
}

/// Label status bayar export - sama dgn reportPayLabel web (Lunas / DP / Belum bayar).
String _payLabel(String status) {
  final s = status.trim().toLowerCase();
  if (const ['settled', 'paid', 'lunas', 'completed'].contains(s)) return 'Lunas';
  if (const ['partial', 'dp', 'sebagian'].contains(s)) return 'DP';
  if (s.isEmpty || s == '-') return '-';
  if (const ['unpaid', 'pending', 'belum bayar', 'menunggu'].contains(s)) return 'Belum bayar';
  return status;
}

/// "2 Nov 2026" (tanggal hari ini) untuk label laporan posisi-kini.
String _todayLabel() {
  final n = DateTime.now();
  return '${n.day} ${_monShort(n.month)} ${n.year}';
}


// ============================ UANG MASUK ============================

/// Uang Masuk - paritas web /admin/reports/cash-in: pembayaran yang DITERIMA
/// per tanggal bayar (DP hari ini utk jadwal minggu depan tercatat hari ini).
class _CashInSection extends StatefulWidget {
  const _CashInSection();
  @override
  State<_CashInSection> createState() => _CashInSectionState();
}

class _CashInSectionState extends State<_CashInSection> {
  Future<CashInReport>? _future;
  String? _key;

  static const _mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  String _dt(DateTime? x) {
    if (x == null) return '';
    final l = x.toLocal();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${l.day} ${_mon[l.month - 1]} · ${two(l.hour)}:${two(l.minute)}';
  }

  String _day(DateTime? x) {
    if (x == null) return '';
    final l = x.toLocal();
    return '${l.day} ${_mon[l.month - 1]}';
  }

  void _open(BuildContext context, CashInRow r) {
    if (r.entityId.isEmpty) return;
    _openTxn(
      context,
      TxnRow.fromJson({
        'id': r.entityId,
        'tipe': r.isPos ? 'pos' : 'booking',
        'customer': r.customer,
      }),
    );
  }

  @override
  Widget build(BuildContext context) {
    final r = context.watch<ReportsController>().range;
    if (_key != r.key) {
      _key = r.key;
      _future = context.read<ReportsRepository>().cashIn(from: r.from, to: r.to);
    }
    return FutureBuilder<CashInReport>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) return const _CardLoading(lines: 4);
        if (snap.hasError) return _sectionError('${snap.error}');
        final ci = snap.data!;
        final maxM = ci.methods.fold<int>(0, (m, e) => e.amount > m ? e.amount : m);
        Widget tile(String label, int v) => Expanded(
              child: BKCard(
                padding: const EdgeInsets.all(12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hint),
                  const SizedBox(height: 4),
                  Text('Rp ${rupiah(v)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd),
                ]),
              ),
            );
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          reportHeroCard('Uang masuk', 'Rp ${rupiah(ci.total)}',
              '${ci.entries} pembayaran diterima · per tanggal bayar', null),
          const SizedBox(height: 12),
          if (context.watch<ReportsController>().channel == 'all') Row(children: [
            tile('Dari booking', ci.bookingTotal),
            const SizedBox(width: 8),
            tile('Dari kasir', ci.posTotal),
            const SizedBox(width: 8),
            tile('Utk jadwal mendatang', ci.futureTotal),
          ]),
          const SizedBox(height: 8),
          Text(
            context.watch<ReportsController>().channel == 'pos'
                ? 'Pembayaran order kasir, dihitung saat uang diterima.'
                : 'Dihitung saat uang diterima. DP hari ini untuk booking minggu depan tercatat hari ini, beda dengan Laporan Penjualan yang mengikuti tanggal jadwal.',
            style: BKText.hintN,
          ),
          const SizedBox(height: 16),
          if (ci.rows.isEmpty)
            _empty('Belum ada uang masuk pada periode ini.')
          else ...[
            _sectionLabel('PER METODE BAYAR', count: ci.methods.length),
            const SizedBox(height: 8),
            BKCard(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
              child: Column(children: [
                for (int i = 0; i < ci.methods.length; i++) ...[
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(ci.methods[i].label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd),
                            Text('${ci.methods[i].count} pembayaran', style: BKText.hintN),
                          ]),
                        ),
                        Text('Rp ${rupiah(ci.methods[i].amount)}', style: BKText.bodyMd),
                      ]),
                      const SizedBox(height: 8),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(BK.r20),
                        child: LinearProgressIndicator(
                          value: maxM > 0 ? ci.methods[i].amount / maxM : 0,
                          minHeight: 5,
                          backgroundColor: BK.card2,
                          color: BK.accent,
                        ),
                      ),
                    ]),
                  ),
                  if (i < ci.methods.length - 1) const Divider(height: 1, color: BK.line),
                ],
              ]),
            ),
            const SizedBox(height: 20),
            _sectionLabel('RINCIAN PEMBAYARAN', count: ci.entries),
            const SizedBox(height: 8),
            BKCard(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
              child: Column(children: [
                for (int i = 0; i < ci.rows.length; i++) ...[
                  InkWell(
                    onTap: () => _open(context, ci.rows[i]),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(
                              ci.rows[i].customer.isNotEmpty && ci.rows[i].customer != '-'
                                  ? ci.rows[i].customer
                                  : (ci.rows[i].isPos ? 'Order ${ci.rows[i].ref}' : 'Booking'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: BKText.bodyMd,
                            ),
                            const SizedBox(height: 2),
                            Text('${_dt(ci.rows[i].date)} · ${ci.rows[i].scopeLabel} · ${ci.rows[i].method}',
                                maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
                            if (ci.rows[i].schedule != null)
                              Text('Jadwal ${_day(ci.rows[i].schedule)}', style: BKText.hintN),
                          ]),
                        ),
                        const SizedBox(width: 8),
                        Text('+ Rp ${rupiah(ci.rows[i].amount)}', style: BKText.bodyMd.copyWith(color: BK.live)),
                      ]),
                    ),
                  ),
                  if (i < ci.rows.length - 1) const Divider(height: 1, color: BK.line),
                ],
              ]),
            ),
            if (ci.entries > ci.rows.length)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text('Menampilkan ${ci.rows.length} terbaru dari ${ci.entries}. Ekspor untuk semua.',
                    style: BKText.hintN),
              ),
          ],
        ]);
      },
    );
  }
}


/// Tombol "Rekap" di pojok kanan header Laporan → Rekap Bulanan.
class _RecapButton extends StatelessWidget {
  final VoidCallback onTap;
  const _RecapButton({required this.onTap});
  @override
  Widget build(BuildContext context) {
    return Material(
      color: BK.accentSoft,
      borderRadius: BorderRadius.circular(BK.r20),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.r20),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.auto_awesome_rounded, color: BK.accent, size: 16),
            const SizedBox(width: 6),
            Text('Rekap', style: BKText.bodyMd.copyWith(color: BK.accent)),
          ]),
        ),
      ),
    );
  }
}


/// Filter kanal laporan penjualan: Semua / Booking / Kasir (paritas web
/// ReportChannelFilter). Hanya tampil bila pengguna boleh kedua kanal.
class _ChannelBar extends StatelessWidget {
  final ReportsController controller;
  const _ChannelBar({required this.controller});

  @override
  Widget build(BuildContext context) {
    const items = [('all', 'Semua'), ('booking', 'Booking'), ('pos', 'Kasir')];
    return Container(
      height: 40,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
      child: Row(children: [
        for (final it in items)
          Expanded(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => controller.setChannel(it.$1),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: controller.channel == it.$1 ? BK.card : Colors.transparent,
                  borderRadius: BorderRadius.circular(BK.r8),
                ),
                child: Text(it.$2,
                    style: BKText.bodyMd.copyWith(
                        fontWeight: FontWeight.w700,
                        color: controller.channel == it.$1 ? BK.ink : BK.ink3)),
              ),
            ),
          ),
      ]),
    );
  }
}
