import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/booking.dart';
import '../models/report.dart';
import '../repositories/reports_repository.dart';
import '../state/auth_controller.dart';
import '../state/async_value.dart';
import '../state/report_period.dart';
import '../state/reports_controller.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../utils/report_section_export.dart';
import '../utils/z_report_print.dart';
import 'booking_detail.dart';
import 'cash_session_sheet.dart';
import 'kasir_order_detail.dart';

/// Hub Laporan v2 — satu layar untuk ringkasan + section (Penjualan, Transaksi,
/// Piutang, Biaya, Pelanggan, Kas). Periode fleksibel (preset + custom + navigasi).
class ReportsScreen extends StatelessWidget {
  const ReportsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => ReportsController(ctx.read<ReportsRepository>()),
      child: const _Hub(),
    );
  }
}

/// Format berkas export per-section.
enum _Fmt { pdf, xlsx }

/// Section yang tersedia di hub (Kas hanya bila ada aktivitas POS).
enum _Section { penjualan, transaksi, piutang, biaya, pelanggan, kas }

extension _SectionMeta on _Section {
  String get label => switch (this) {
    _Section.penjualan => 'Penjualan',
    _Section.transaksi => 'Transaksi',
    _Section.piutang => 'Piutang',
    _Section.biaya => 'Biaya',
    _Section.pelanggan => 'Pelanggan',
    _Section.kas => 'Kas',
  };
}

class _Hub extends StatefulWidget {
  const _Hub();
  @override
  State<_Hub> createState() => _HubState();
}

class _HubState extends State<_Hub> {
  _Section _section = _Section.penjualan;
  bool _printing = false;
  String? _lastRangeKey; // deteksi ganti periode → muat ulang section aktif

  // Muat awal & muat saat ganti periode ditangani di build() via _lastRangeKey.

  void _loadSectionData(_Section s) {
    final c = context.read<ReportsController>();
    switch (s) {
      case _Section.penjualan:
      case _Section.kas:
        c.ensureSales();
        break;
      case _Section.pelanggan:
        c.ensureCustomers();
        break;
      default:
        break;
    }
  }

  List<_Section> _sections(AuthController auth) => [
    _Section.penjualan,
    _Section.transaksi,
    _Section.piutang,
    _Section.biaya,
    _Section.pelanggan,
    if (auth.hasPosActivity) _Section.kas,
  ];

  void _selectSection(_Section s) {
    setState(() => _section = s);
    _loadSectionData(s);
  }

  bool _exporting = false;

  /// Export section AKTIF ke PDF/Excel. Memuat data section bila perlu, lalu
  /// menawarkan pilihan format lewat sheet.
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
    final fmt = await _pickFormat(_section.label);
    if (fmt == null || !mounted) return;
    setState(() => _exporting = true);
    BkToast.info(context, 'Menyiapkan ${fmt == _Fmt.pdf ? 'PDF' : 'Excel'}…',
        subtitle: 'Section ${_section.label} · ${c.range.label}');
    try {
      final doc = await _buildSectionDoc(c, repo, auth, b, _section);
      if (!mounted) return;
      if (!doc.hasData) {
        BkToast.info(context, 'Tidak ada data', subtitle: 'Section ${_section.label} kosong pada periode ini.');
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
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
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
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)),
              ),
              Text('Export $sectionLabel',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
              const SizedBox(height: 2),
              const Text('Pilih format berkas',
                  style: TextStyle(fontSize: 12.5, color: BK.ink3, fontWeight: FontWeight.w500)),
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
              decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(13)),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: BK.ink)),
                  const SizedBox(height: 2),
                  Text(subtitle, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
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
    _Section s,
  ) async {
    final biz = auth.workspace?.name ?? '';
    ReportExportDoc doc(List<ReportTable> tables) => ReportExportDoc(
          businessName: biz,
          sectionLabel: s.label,
          periodLabel: c.range.label,
          tables: tables,
        );

    String d(DateTime? x) {
      if (x == null) return '';
      final l = x.toLocal();
      String two(int n) => n.toString().padLeft(2, '0');
      return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
    }

    switch (s) {
      case _Section.penjualan:
        await c.ensureSales();
        final sd = c.sales.data;
        return doc([
          ReportTable(
            title: 'Ringkasan',
            columns: const [ReportColumn('Metrik'), ReportColumn('Nilai', numeric: true, money: true)],
            rows: [
              ['Omzet', b.omzet],
              ['Diterima', b.diterima],
              ['Piutang', b.piutang],
              ['Biaya', b.biaya],
              ['Laba kotor', b.laba],
              ['Omzet Booking', b.bookingRevenue],
              ['Omzet Kasir', b.posRevenue],
            ],
          ),
          if (sd != null)
            ReportTable(
              title: 'Penerimaan per Metode',
              columns: const [ReportColumn('Metode'), ReportColumn('Transaksi', numeric: true), ReportColumn('Jumlah', numeric: true, money: true)],
              rows: [for (final m in sd.methods) [m.label, m.count, m.amount]],
            ),
          if (sd != null)
            ReportTable(
              title: 'Produk Terjual',
              columns: const [ReportColumn('Produk'), ReportColumn('Qty', numeric: true), ReportColumn('Omzet', numeric: true, money: true)],
              rows: [for (final p in sd.products) [p.name, p.qty, p.revenue]],
            ),
          if (sd != null)
            ReportTable(
              title: 'Harian',
              columns: const [ReportColumn('Tanggal'), ReportColumn('Omzet', numeric: true, money: true), ReportColumn('Diterima', numeric: true, money: true), ReportColumn('Transaksi', numeric: true)],
              rows: [for (final t in sd.series) [d(t.day).substring(0, 10), t.revenue, t.received, t.txn]],
            ),
        ]);
      case _Section.transaksi:
      case _Section.piutang:
        final all = await repo.allTransactions(from: c.range.from, to: c.range.to);
        final rows = s == _Section.piutang ? all.where((t) => t.outstanding > 0).toList() : all;
        return doc([
          ReportTable(
            title: s == _Section.piutang ? 'Piutang (belum lunas)' : 'Transaksi',
            columns: const [
              ReportColumn('Tanggal'), ReportColumn('Kanal'), ReportColumn('Ref'), ReportColumn('Pelanggan'),
              ReportColumn('Resource'), ReportColumn('Metode'), ReportColumn('Status'),
              ReportColumn('Total', numeric: true, money: true), ReportColumn('Dibayar', numeric: true, money: true), ReportColumn('Sisa', numeric: true, money: true),
            ],
            rows: [
              for (final t in rows)
                [d(t.date), t.channel, t.ref, t.customer, t.resource, t.methodLabelOrCode, t.paymentStatus, t.total, t.paid, t.outstanding],
            ],
          ),
        ]);
      case _Section.biaya:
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
      case _Section.pelanggan:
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
      case _Section.kas:
        await c.ensureSales();
        final sd = c.sales.data;
        return doc([
          ReportTable(
            title: 'Penerimaan (Kas)',
            columns: const [ReportColumn('Metode'), ReportColumn('Jumlah', numeric: true, money: true)],
            rows: [for (final m in (sd?.methods ?? const [])) [m.label, m.amount]],
          ),
          ReportTable(
            title: 'Produk Terjual',
            columns: const [ReportColumn('Produk'), ReportColumn('Qty', numeric: true)],
            rows: [for (final p in (sd?.products ?? const [])) [p.name, p.qty]],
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
      final ok = await printZReport(
        businessName: bizName,
        dateLabel: c.range.label,
        methods: data.methods,
        totalReceived: data.totalReceived,
        products: data.products,
        totalItems: data.totalItems,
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

  @override
  Widget build(BuildContext context) {
    final c = context.watch<ReportsController>();
    final auth = context.watch<AuthController>();
    // Ganti periode → data section aktif (Penjualan/Pelanggan/Kas) untuk rentang
    // baru belum termuat. Picu muat begitu rentang berubah, jika tidak skeleton
    // section menggantung sampai user tap ulang chip-nya.
    if (_lastRangeKey != c.range.key) {
      _lastRangeKey = c.range.key;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _loadSectionData(_section);
      });
    }
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        titleSpacing: 16,
        title: const Text('Laporan',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: BK.ink)),
        actions: [
          if (auth.hasPosActivity)
            IconButton(
              tooltip: 'Cetak Z-report',
              icon: _printing
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.print_outlined, color: BK.ink2, size: 20),
              onPressed: _printing ? null : _printZReport,
            ),
          IconButton(
            tooltip: 'Export ${_section.label} (PDF/Excel)',
            icon: _exporting
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.ios_share_rounded, color: BK.ink2, size: 20),
            onPressed: _exporting ? null : _export,
          ),
        ],
      ),
      body: Column(
        children: [
          _PeriodBar(controller: c),
          Expanded(
            child: RefreshIndicator(
              color: BK.accent,
              onRefresh: c.refresh,
              child: c.overview.when(
                loading: () => const _ReportsSkeleton(),
                error: (e) => _errorView(context, '$e', c.refresh),
                data: (b) => _content(context, c, auth, b),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _content(BuildContext context, ReportsController c, AuthController auth, ReportBundle b) {
    final tablet = context.isTablet;
    // Ruang bawah = clearance floating nav + safe-area, agar konten terakhir bisa
    // discroll melewati pill nav (tak ketutup) di semua ukuran layar.
    final bottomPad = kFloatingNavReserve + MediaQuery.of(context).padding.bottom + 16;
    final list = ListView(
      padding: EdgeInsets.fromLTRB(16, 6, 16, bottomPad),
      children: [
        _RingkasanHeader(bundle: b, prev: c.prevSummary),
        const SizedBox(height: 18),
        _sectionSelector(auth),
        const SizedBox(height: 14),
        ..._sectionContent(context, c, auth, b),
      ],
    );
    return tablet
        ? Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: kContentMaxWidth), child: list))
        : list;
  }

  Widget _sectionSelector(AuthController auth) {
    final sections = _sections(auth);
    return SizedBox(
      height: 34,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: sections.length,
        separatorBuilder: (context, index) => const SizedBox(width: 8),
        itemBuilder: (_, i) {
          final s = sections[i];
          final active = s == _section;
          return GestureDetector(
            onTap: () => _selectSection(s),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              padding: const EdgeInsets.symmetric(horizontal: 14),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: active ? BK.accent : BK.card,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: active ? BK.accent : BK.line),
              ),
              child: Text(
                s.label,
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                  color: active ? Colors.white : BK.ink2,
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  List<Widget> _sectionContent(BuildContext context, ReportsController c, AuthController auth, ReportBundle b) {
    switch (_section) {
      case _Section.penjualan:
        return [_SalesSection(sales: c.sales, auth: auth, bundle: b)];
      case _Section.transaksi:
        return [_TxnSection(controller: c)];
      case _Section.piutang:
        return [_PiutangSection(bundle: b, controller: c)];
      case _Section.biaya:
        return [_BiayaSection(bundle: b)];
      case _Section.pelanggan:
        return [_CustomersSection(customers: c.customers)];
      case _Section.kas:
        return [_KasSection(sales: c.sales, onPrint: _printZReport, printing: _printing)];
    }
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

// ============================ PERIOD BAR ============================

class _PeriodBar extends StatelessWidget {
  final ReportsController controller;
  const _PeriodBar({required this.controller});

  static const _presets = [
    ReportPeriod.today,
    ReportPeriod.yesterday,
    ReportPeriod.week,
    ReportPeriod.days30,
    ReportPeriod.thisMonth,
  ];

  Future<void> _pickCustom(BuildContext context) async {
    final now = DateTime.now();
    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(now.year - 3),
      lastDate: DateTime(now.year, now.month, now.day),
      initialDateRange: DateTimeRange(start: controller.range.from, end: controller.range.to),
      builder: (ctx, child) => Theme(
        data: Theme.of(ctx).copyWith(colorScheme: Theme.of(ctx).colorScheme.copyWith(primary: BK.accent)),
        child: child!,
      ),
    );
    if (picked != null) controller.setCustom(picked.start, picked.end);
  }

  @override
  Widget build(BuildContext context) {
    final range = controller.range;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: Column(
        children: [
          SizedBox(
            height: 34,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (final p in _presets) ...[
                  _presetChip(p.label, range.preset == p, () => controller.setPreset(p)),
                  const SizedBox(width: 8),
                ],
                _presetChip('Custom', range.preset == ReportPeriod.custom, () => _pickCustom(context),
                    icon: Icons.calendar_today_rounded),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              _navBtn(Icons.chevron_left_rounded, controller.goPrev),
              Expanded(
                child: Center(
                  child: Text(range.label,
                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.ink)),
                ),
              ),
              _navBtn(Icons.chevron_right_rounded, controller.canGoNext ? controller.goNext : null),
            ],
          ),
        ],
      ),
    );
  }

  Widget _presetChip(String label, bool active, VoidCallback onTap, {IconData? icon}) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: active ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: active ? BK.accent : BK.line),
        ),
        child: Row(
          children: [
            if (icon != null) ...[
              Icon(icon, size: 13, color: active ? Colors.white : BK.ink2),
              const SizedBox(width: 5),
            ],
            Text(label,
                style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: active ? Colors.white : BK.ink2)),
          ],
        ),
      ),
    );
  }

  Widget _navBtn(IconData icon, VoidCallback? onTap) => IconButton(
        onPressed: onTap,
        icon: Icon(icon, color: onTap == null ? BK.ink3 : BK.ink),
        splashRadius: 20,
        visualDensity: VisualDensity.compact,
      );
}

// ============================ RINGKASAN HEADER ============================

class _RingkasanHeader extends StatelessWidget {
  final ReportBundle bundle;
  final ReportBundle? prev;
  const _RingkasanHeader({required this.bundle, this.prev});

  @override
  Widget build(BuildContext context) {
    final b = bundle;
    return Column(
      children: [
        _labaHero(b, prev),
        const SizedBox(height: 12),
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
          _CompareCard(current: b, prev: prev!),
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
          Row(children: [
            Icon(icon, size: 16, color: color),
            const SizedBox(width: 6),
            Expanded(
              child: Text(label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, color: BK.ink3, fontWeight: FontWeight.w600)),
            ),
          ]),
          const SizedBox(height: 8),
          Row(
            children: [
              Flexible(
                child: Text(value,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
              ),
              if (delta != null) ...[const SizedBox(width: 6), delta],
            ],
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
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: positive
              ? [const Color(0xFF12B76A), const Color(0xFF0E9F5C)]
              : [const Color(0xFFF04438), const Color(0xFFD92D20)],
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
                style: const TextStyle(color: Colors.white70, fontSize: 12.5, fontWeight: FontWeight.w600)),
            const Spacer(),
            if (delta != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                    color: Colors.white24, borderRadius: BorderRadius.circular(20)),
                child: Text(
                  '${delta >= 0 ? '▲' : '▼'} ${delta.abs().toStringAsFixed(0)}%',
                  style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700),
                ),
              ),
          ]),
          const SizedBox(height: 8),
          Text('Rp ${rupiah(b.laba)}',
              style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text('Diterima Rp ${rupiah(b.diterima)} − Biaya Rp ${rupiah(b.biaya)}',
              style: const TextStyle(color: Colors.white70, fontSize: 11.5)),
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
  const _CompareCard({required this.current, required this.prev});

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
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: BK.ink)),
              ),
              Icon(_open ? Icons.expand_less_rounded : Icons.expand_more_rounded, size: 20, color: BK.ink3),
            ]),
          ),
        ),
        if (_open) ...[
          const Divider(height: 1, color: BK.line),
          _row('Omzet', c.omzet, p.omzet, true, money: true),
          _row('Diterima', c.diterima, p.diterima, true, money: true),
          _row('Laba kotor', c.laba, p.laba, true, money: true),
          _row('Biaya', c.biaya, p.biaya, false, money: true),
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
          child: Text(label, style: const TextStyle(fontSize: 12.5, color: BK.ink2, fontWeight: FontWeight.w600)),
        ),
        Expanded(
          flex: 3,
          child: Text(fmt(cur),
              textAlign: TextAlign.right,
              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: BK.ink)),
        ),
        Expanded(
          flex: 3,
          child: Text(fmt(prev),
              textAlign: TextAlign.right,
              style: const TextStyle(fontSize: 12, color: BK.ink3)),
        ),
        SizedBox(
          width: 52,
          child: Align(
            alignment: Alignment.centerRight,
            child: pct == null
                ? const Text('—', style: TextStyle(fontSize: 11, color: BK.ink3))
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
      style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: color),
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
  bool _byRevenue = false; // toggle produk: qty vs omzet

  @override
  Widget build(BuildContext context) {
    return widget.sales.when(
      loading: () => const _CardLoading(lines: 4),
      error: (e) => _sectionError('$e'),
      data: (d) {
        final showChannels = widget.auth.bookingEnabled && widget.auth.hasPosActivity;
        final products = List<ProductLine>.from(d.products);
        if (_byRevenue) products.sort((a, b) => b.revenue.compareTo(a.revenue));
        final top = products.take(20).toList();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (d.series.length > 1) ...[
              _sectionLabel('TREN HARIAN'),
              const SizedBox(height: 8),
              BKCard(child: _TrendChart(series: d.series)),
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
            Row(children: [
              Expanded(child: _sectionLabel('PRODUK TERLARIS', count: d.products.length)),
              _miniToggle(),
            ]),
            const SizedBox(height: 8),
            if (top.isEmpty)
              _empty('Belum ada produk terjual pada periode ini.')
            else
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                child: Column(children: [
                  for (int i = 0; i < top.length; i++) ...[
                    _productRow(i + 1, top[i]),
                    if (i < top.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
          ],
        );
      },
    );
  }

  Widget _miniToggle() {
    Widget seg(String label, bool active, VoidCallback onTap) => GestureDetector(
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(
              color: active ? BK.accent : Colors.transparent,
              borderRadius: BorderRadius.circular(7),
            ),
            child: Text(label,
                style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: active ? Colors.white : BK.ink3)),
          ),
        );
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(9)),
      child: Row(children: [
        seg('Qty', !_byRevenue, () => setState(() => _byRevenue = false)),
        seg('Omzet', _byRevenue, () => setState(() => _byRevenue = true)),
      ]),
    );
  }

  Widget _productRow(int rank, ProductLine p) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          SizedBox(
            width: 22,
            child: Text('$rank',
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: BK.ink3)),
          ),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(p.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: BK.ink)),
              if (p.category.isNotEmpty && p.category != 'lainnya')
                Text(p.category, style: const TextStyle(fontSize: 11, color: BK.ink3)),
            ]),
          ),
          Text(_byRevenue ? 'Rp ${rupiah(p.revenue)}' : '${p.qty}',
              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.ink)),
          if (!_byRevenue) const Text(' pcs', style: TextStyle(fontSize: 11, color: BK.ink3)),
        ]),
      );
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
                        borderRadius: const BorderRadius.vertical(top: Radius.circular(3)),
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
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: BK.ink)),
        ),
        Text('Rp ${rupiah(value)}',
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: BK.ink)),
        const SizedBox(width: 6),
        Text('$pct%', style: const TextStyle(fontSize: 11, color: BK.ink3)),
      ]),
      const SizedBox(height: 6),
      ClipRRect(
        borderRadius: BorderRadius.circular(6),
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
                style: const TextStyle(fontSize: 12, color: BK.ink3, fontWeight: FontWeight.w600)),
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
    return Row(children: [
      Expanded(
        child: _filterMenu<String?>(
          label: f.statusLabel,
          value: f.status,
          items: const {null: 'Semua status', 'settled': 'Lunas', 'partial': 'DP', 'unpaid': 'Belum bayar'},
          onSelected: (v) => c.setTxnFilter(f.copyWith(status: v)),
        ),
      ),
      const SizedBox(width: 8),
      Expanded(
        child: _filterMenu<String?>(
          label: f.typeLabel,
          value: f.type,
          items: const {null: 'Semua kanal', 'booking': 'Booking', 'pos': 'Kasir'},
          onSelected: (v) => c.setTxnFilter(f.copyWith(type: v)),
        ),
      ),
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
          borderRadius: BorderRadius.circular(9),
          border: Border.all(color: BK.line),
        ),
        child: Row(children: [
          Expanded(
            child: Text(label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: BK.ink)),
          ),
          const Icon(Icons.expand_more_rounded, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }
}

/// Piutang: order/booking belum lunas (outstanding>0). Total dari ringkasan.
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
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: BK.pendSoft,
                borderRadius: BorderRadius.circular(BK.radius),
                border: Border.all(color: BK.pend.withValues(alpha: 0.25)),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Total piutang',
                    style: TextStyle(fontSize: 12.5, color: BK.pend, fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                Text('Rp ${rupiah(bundle.piutang)}',
                    style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: BK.ink)),
              ]),
            ),
            const SizedBox(height: 16),
            _sectionLabel('BELUM LUNAS', count: unpaid.length),
            const SizedBox(height: 8),
            if (unpaid.isEmpty)
              _empty('Tidak ada tagihan tertunggak di halaman ini.')
            else
              BKCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                child: Column(children: [
                  for (int i = 0; i < unpaid.length; i++) ...[
                    _TxnRowTile(unpaid[i], showOutstanding: true),
                    if (i < unpaid.length - 1) const Divider(height: 1, color: BK.line),
                  ],
                ]),
              ),
            if (page.hasMore) ...[
              const SizedBox(height: 12),
              Center(
                child: OutlinedButton(
                  onPressed: controller.loadingMore ? null : controller.loadMoreTxns,
                  style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
                  child: controller.loadingMore
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Text('Muat lebih banyak'),
                ),
              ),
            ],
          ],
        );
      },
    );
  }
}

/// Biaya: daftar + breakdown kategori + rasio biaya:omzet.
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
                    style: const TextStyle(fontSize: 13, color: BK.ink2, fontWeight: FontWeight.w600)),
              ),
              Text('$ratio%',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: BK.crit)),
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
                  _customerTile(i + 1, list[i]),
                  if (i < list.length - 1) const Divider(height: 1, color: BK.line),
                ],
              ]),
            ),
          ],
        );
      },
    );
  }

  Widget _customerTile(int rank, CustomerRow c) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(10)),
            child: Text('$rank',
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: BK.accent)),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(c.name.isEmpty ? 'Tanpa nama' : c.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink)),
              const SizedBox(height: 2),
              Text('${c.visits} kunjungan${c.phone.isEmpty ? '' : ' · ${c.phone}'}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
            ]),
          ),
          const SizedBox(width: 8),
          Text('Rp ${rupiah(c.spent)}',
              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.ink)),
        ]),
      );
}

/// Kas: ringkas + cetak Z-report + buka/tutup shift.
class _KasSection extends StatelessWidget {
  final AsyncValue<SalesData> sales;
  final Future<void> Function() onPrint;
  final bool printing;
  const _KasSection({required this.sales, required this.onPrint, required this.printing});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sales.when(
          loading: () => const _CardLoading(lines: 2),
          error: (e) => _sectionError('$e'),
          data: (d) => BKCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              _lineRow('Total penerimaan (tunai+non-tunai)', 'Rp ${rupiah(d.totalReceived)}', bold: true),
              const Divider(height: 20, color: BK.line),
              for (final m in d.methods) _lineRow(m.label, 'Rp ${rupiah(m.amount)}'),
              if (d.methods.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 6),
                  child: Text('Belum ada penerimaan.', style: TextStyle(color: BK.ink3, fontSize: 12.5)),
                ),
            ]),
          ),
        ),
        const SizedBox(height: 16),
        FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(46)),
          onPressed: printing ? null : onPrint,
          icon: printing
              ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : const Icon(Icons.print_outlined, size: 18),
          label: const Text('Cetak Z-report'),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(foregroundColor: BK.accent, minimumSize: const Size.fromHeight(46), side: const BorderSide(color: BK.line)),
          onPressed: () => showCashSheet(context),
          icon: const Icon(Icons.point_of_sale_outlined, size: 18),
          label: const Text('Buka / tutup shift kas'),
        ),
      ],
    );
  }

  Widget _lineRow(String left, String right, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(children: [
          Expanded(
            child: Text(left,
                style: TextStyle(fontSize: 13, color: BK.ink, fontWeight: bold ? FontWeight.w800 : FontWeight.w500)),
          ),
          const SizedBox(width: 10),
          Text(right,
              style: TextStyle(fontSize: 13, color: BK.ink, fontWeight: bold ? FontWeight.w800 : FontWeight.w700)),
        ]),
      );
}

// ============================ SHARED SMALL WIDGETS ============================

Widget _sectionLabel(String text, {int? count}) {
  return Row(children: [
    Text(text,
        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1, color: BK.ink3)),
    if (count != null) ...[
      const SizedBox(width: 8),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(20)),
        child: Text('$count',
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: BK.ink3)),
      ),
    ],
  ]);
}

Widget _empty(String msg) {
  return BKCard(
    child: Row(children: [
      const Icon(Icons.inbox_outlined, color: BK.ink3, size: 20),
      const SizedBox(width: 10),
      Expanded(child: Text(msg, style: const TextStyle(fontSize: 13, color: BK.ink3))),
    ]),
  );
}

Widget _sectionError(String msg) {
  return BKCard(
    child: Row(children: [
      const Icon(Icons.wifi_off_rounded, color: BK.crit, size: 20),
      const SizedBox(width: 10),
      Expanded(child: Text(msg, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: BK.ink2))),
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
  final bool showOutstanding;
  const _TxnRowTile(this.t, {this.showOutstanding = false});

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
              borderRadius: BorderRadius.circular(10),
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
                style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink),
              ),
              const SizedBox(height: 2),
              Text('${t.resource.isEmpty || t.resource == '-' ? '' : '${t.resource} · '}${_fmtDate(t.date)}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(
              showOutstanding ? 'Sisa Rp ${rupiah(t.outstanding)}' : 'Rp ${rupiah(t.total)}',
              style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w800,
                  color: showOutstanding ? BK.pend : BK.ink),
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
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(children: [
        Container(
          width: 38,
          height: 38,
          decoration: BoxDecoration(color: BK.critSoft, borderRadius: BorderRadius.circular(10)),
          child: const Icon(Icons.receipt_long_outlined, size: 18, color: BK.crit),
        ),
        const SizedBox(width: 11),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(e.title.isEmpty ? 'Biaya' : e.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink)),
            const SizedBox(height: 2),
            Text('${e.category.isEmpty ? '' : '${e.category} · '}${_fmtDate(e.date)}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
          ]),
        ),
        const SizedBox(width: 8),
        Text('− Rp ${rupiah(e.amount)}',
            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.crit)),
      ]),
    );
  }
}

/// Skeleton shimmer meniru bentuk konten laporan (hero laba + 4 KPI + list).
class _ReportsSkeleton extends StatelessWidget {
  const _ReportsSkeleton();

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: EdgeInsets.fromLTRB(16, 6, 16, kFloatingNavReserve + MediaQuery.of(context).padding.bottom + 16),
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
