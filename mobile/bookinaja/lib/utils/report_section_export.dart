import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';

import '../models/cash.dart';

import '../theme.dart' show rupiah;
import '../ui/toast.dart';

/// Kolom tabel export. [numeric] → rata-kanan di PDF & sel angka di XLSX;
/// [money] → diformat "Rp x.xxx" di PDF (di XLSX tetap angka mentah agar bisa
/// dihitung).
class ReportColumn {
  final String label;
  final bool numeric;
  final bool money;
  const ReportColumn(this.label, {this.numeric = false, this.money = false});
}

/// Satu tabel dalam dokumen export (mis. "Penerimaan per Metode").
class ReportTable {
  final String title;
  final List<ReportColumn> columns;
  final List<List<Object?>> rows;
  const ReportTable({required this.title, required this.columns, required this.rows});

  bool get isEmpty => rows.isEmpty;
}

/// Dokumen export satu section: judul + periode + satu/lebih tabel.
class ReportExportDoc {
  final String businessName;
  final String sectionLabel;
  final String periodLabel;
  final List<ReportTable> tables;
  const ReportExportDoc({
    required this.businessName,
    required this.sectionLabel,
    required this.periodLabel,
    required this.tables,
  });

  bool get hasData => tables.any((t) => !t.isEmpty);
}

/// Waktu ekspor ringkas, mis. "02 Nov 2026 21:45" (dicetak di PDF & Excel).
String _exportedAt() {
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  final d = DateTime.now().toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(d.day)} ${mon[d.month - 1]} ${d.year} ${two(d.hour)}:${two(d.minute)}';
}

String _slug(String s) => s.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '-').replaceAll(RegExp(r'^-+|-+$'), '');
String _stamp() => DateTime.now().toLocal().toString().substring(0, 10);
String _fileBase(ReportExportDoc d) => 'laporan-${_slug(d.sectionLabel)}-${_slug(d.periodLabel)}-${_stamp()}';

// ============================== PDF ==============================

/// Susun & bagikan PDF section. Setiap tabel jadi blok berjudul.
Future<void> exportSectionPdf(BuildContext context, ReportExportDoc doc) async {
  try {
    final bytes = await _buildPdf(doc);
    await Printing.sharePdf(bytes: bytes, filename: '${_fileBase(doc)}.pdf');
  } catch (e) {
    if (context.mounted) {
      BkToast.error(context, 'Gagal export PDF', subtitle: '$e'.replaceFirst('Exception: ', ''));
    }
  }
}

Future<Uint8List> _buildPdf(ReportExportDoc doc) async {
  final exportedAt = _exportedAt();
  final pdf = pw.Document();
  const accent = PdfColor.fromInt(0xFF2F6BFF);
  const ink = PdfColor.fromInt(0xFF0D1526);
  const ink3 = PdfColor.fromInt(0xFF8A93A8);
  const line = PdfColor.fromInt(0xFFE2E6EE);
  const headBg = PdfColor.fromInt(0xFFF3F5F9);

  pdf.addPage(
    pw.MultiPage(
      pageFormat: PdfPageFormat.a4,
      margin: const pw.EdgeInsets.fromLTRB(28, 30, 28, 30),
      header: (ctx) => ctx.pageNumber == 1
          ? pw.SizedBox()
          : pw.Padding(
              padding: const pw.EdgeInsets.only(bottom: 8),
              child: pw.Text(_pdfSafe('${doc.sectionLabel} · ${doc.periodLabel}'),
                  style: const pw.TextStyle(fontSize: 8, color: ink3)),
            ),
      footer: (ctx) => pw.Row(mainAxisAlignment: pw.MainAxisAlignment.spaceBetween, children: [
        pw.Text('Diekspor $exportedAt', style: const pw.TextStyle(fontSize: 8, color: ink3)),
        pw.Text('Halaman ${ctx.pageNumber}/${ctx.pagesCount}', style: const pw.TextStyle(fontSize: 8, color: ink3)),
      ]),
      build: (ctx) => [
        // Kepala dokumen.
        if (doc.businessName.trim().isNotEmpty)
          pw.Text(_pdfSafe(doc.businessName.trim().toUpperCase()),
              style: pw.TextStyle(fontSize: 10, color: ink3, fontWeight: pw.FontWeight.bold, letterSpacing: .5)),
        pw.SizedBox(height: 3),
        pw.Text(_pdfSafe('Laporan ${doc.sectionLabel}'),
            style: pw.TextStyle(fontSize: 20, color: ink, fontWeight: pw.FontWeight.bold)),
        pw.SizedBox(height: 2),
        pw.Text(_pdfSafe('Periode: ${doc.periodLabel}'), style: const pw.TextStyle(fontSize: 11, color: accent)),
        pw.SizedBox(height: 2),
        pw.Text('Diekspor $exportedAt', style: const pw.TextStyle(fontSize: 9, color: ink3)),
        pw.SizedBox(height: 8),
        pw.Divider(color: line, thickness: 1, height: 1),
        pw.SizedBox(height: 16),
        for (final t in doc.tables) ...[
          pw.Text(_pdfSafe(t.title), style: pw.TextStyle(fontSize: 13, color: ink, fontWeight: pw.FontWeight.bold)),
          pw.SizedBox(height: 6),
          if (t.isEmpty)
            pw.Text('(tidak ada data)', style: const pw.TextStyle(fontSize: 10, color: ink3))
          else
            _pdfTable(t, headBg, line, ink, accent),
          pw.SizedBox(height: 18),
        ],
      ],
    ),
  );
  return pdf.save();
}

pw.Widget _pdfTable(ReportTable t, PdfColor headBg, PdfColor line, PdfColor ink, PdfColor accent) {
  final cols = t.columns;
  pw.Widget cell(Object? v, ReportColumn col, {bool head = false}) {
    final text = _pdfSafe(head ? col.label : _fmtCell(v, col));
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      child: pw.Text(
        text,
        textAlign: col.numeric ? pw.TextAlign.right : pw.TextAlign.left,
        style: pw.TextStyle(
          fontSize: 9,
          color: head ? ink : ink,
          fontWeight: head ? pw.FontWeight.bold : pw.FontWeight.normal,
        ),
      ),
    );
  }

  return pw.Table(
    border: pw.TableBorder.all(color: line, width: .5),
    columnWidths: {
      for (var i = 0; i < cols.length; i++)
        i: cols[i].numeric ? const pw.FlexColumnWidth(1) : const pw.FlexColumnWidth(1.6),
    },
    children: [
      pw.TableRow(
        decoration: pw.BoxDecoration(color: headBg),
        children: [for (final c in cols) cell(null, c, head: true)],
      ),
      for (var ri = 0; ri < t.rows.length; ri++)
        pw.TableRow(
          // Zebra-striping tipis supaya baris mudah ditelusuri mata.
          decoration: ri.isOdd
              ? const pw.BoxDecoration(color: PdfColor.fromInt(0xFFFAFBFD))
              : null,
          children: [
            for (var i = 0; i < cols.length; i++) cell(i < t.rows[ri].length ? t.rows[ri][i] : null, cols[i]),
          ],
        ),
    ],
  );
}

String _fmtCell(Object? v, ReportColumn col) {
  if (v == null) return '';
  if (col.money) {
    final n = v is num ? v.round() : int.tryParse('$v') ?? 0;
    // Nilai negatif (mis. baris potongan di Rincian Omzet). Pakai '-' ASCII
    // (bukan U+2212) agar tak jadi kotak "tofu" di font PDF bawaan.
    return n < 0 ? '-Rp${rupiah(-n)}' : 'Rp${rupiah(n)}';
  }
  return '$v';
}

// Font PDF bawaan (Helvetica) hanya Latin-1 — dash/minus matematis/bullet/kutip
// pintar/elipsis jadi kotak "tofu". Petakan ke ASCII sebelum digambar.
String _pdfSafe(String s) => s
    .replaceAll(RegExp(r'[‒–—―−]'), '-')
    .replaceAll(RegExp(r'[‘’‛′]'), "'")
    .replaceAll(RegExp(r'[“”″]'), '"')
    .replaceAll('…', '...')
    .replaceAll(RegExp(r'[•●]'), '-')
    .replaceAll(' ', ' ');

// ============================== XLSX ==============================
// Penulis XLSX minimal (OOXML) di atas `archive` — menghindari paket `excel`
// yang pin archive^3 (bentrok image/splash archive^4). Satu worksheet per tabel.

/// Susun & bagikan file .xlsx section (satu sheet per tabel).
Future<void> exportSectionXlsx(BuildContext context, ReportExportDoc doc) async {
  try {
    final bytes = _buildXlsx(doc);
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${_fileBase(doc)}.xlsx');
    await file.writeAsBytes(bytes, flush: true);
    if (!context.mounted) return;
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')],
        subject: 'Laporan ${doc.sectionLabel} — ${doc.periodLabel}',
      ),
    );
  } catch (e) {
    if (context.mounted) {
      BkToast.error(context, 'Gagal export Excel', subtitle: '$e'.replaceFirst('Exception: ', ''));
    }
  }
}

Uint8List _buildXlsx(ReportExportDoc doc) {
  final exportedAt = _exportedAt();
  // Tabel non-kosong; bila semua kosong, tetap buat satu sheet ringkas.
  final tables = doc.tables.where((t) => !t.isEmpty).toList();
  if (tables.isEmpty) {
    tables.add(ReportTable(
      title: doc.sectionLabel,
      columns: const [ReportColumn('Info')],
      rows: const [
        ['Tidak ada data pada periode ini'],
      ],
    ));
  }

  final sheetNames = <String>[];
  final used = <String>{};
  for (final t in tables) {
    var name = _sheetName(t.title);
    var n = name;
    var i = 2;
    while (used.contains(n.toLowerCase())) {
      final suffix = ' $i';
      name = _sheetName(t.title, max: 31 - suffix.length);
      n = '$name$suffix';
      i++;
    }
    used.add(n.toLowerCase());
    sheetNames.add(n);
  }

  final archive = Archive();
  void add(String path, String content) {
    final data = utf8.encode(content);
    archive.addFile(ArchiveFile(path, data.length, data));
  }

  add('[Content_Types].xml', _contentTypes(tables.length));
  add('_rels/.rels', _rootRels());
  add('xl/workbook.xml', _workbook(sheetNames));
  add('xl/_rels/workbook.xml.rels', _workbookRels(tables.length));
  add('xl/styles.xml', _styles());
  for (var i = 0; i < tables.length; i++) {
    add('xl/worksheets/sheet${i + 1}.xml', _sheet(tables[i], doc, exportedAt));
  }

  final bytes = ZipEncoder().encode(archive);
  return Uint8List.fromList(bytes);
}

/// Nama sheet valid: ≤31 char, tanpa : \ / ? * [ ].
String _sheetName(String raw, {int max = 31}) {
  var s = raw.replaceAll(RegExp(r'[:\\/?*\[\]]'), ' ').trim();
  if (s.isEmpty) s = 'Sheet';
  if (s.length > max) s = s.substring(0, max).trim();
  return s;
}

String _xml(String s) => s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

String _colLetter(int i) {
  var n = i;
  var s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = (n ~/ 26) - 1;
  } while (n >= 0);
  return s;
}

String _contentTypes(int sheetCount) {
  final sb = StringBuffer()
    ..write('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
    ..write('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">')
    ..write('<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>')
    ..write('<Default Extension="xml" ContentType="application/xml"/>')
    ..write('<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>')
    ..write('<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>');
  for (var i = 1; i <= sheetCount; i++) {
    sb.write('<Override PartName="/xl/worksheets/sheet$i.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
  }
  sb.write('</Types>');
  return sb.toString();
}

String _rootRels() =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    '</Relationships>';

String _workbook(List<String> sheetNames) {
  final sb = StringBuffer()
    ..write('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
    ..write('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>');
  for (var i = 0; i < sheetNames.length; i++) {
    sb.write('<sheet name="${_xml(sheetNames[i])}" sheetId="${i + 1}" r:id="rId${i + 1}"/>');
  }
  sb.write('</sheets></workbook>');
  return sb.toString();
}

String _workbookRels(int sheetCount) {
  final sb = StringBuffer()
    ..write('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
    ..write('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">');
  for (var i = 1; i <= sheetCount; i++) {
    sb.write('<Relationship Id="rId$i" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet$i.xml"/>');
  }
  // Styles pakai rId setelah semua sheet.
  sb.write('<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>');
  sb.write('</Relationships>');
  return sb.toString();
}

/// Styles: xf 0 = default, xf 1 = header (bold + fill).
String _styles() =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    '<fonts count="2">'
    '<font><sz val="11"/><name val="Calibri"/></font>'
    '<font><b/><sz val="11"/><name val="Calibri"/></font>'
    '</fonts>'
    '<fills count="3">'
    '<fill><patternFill patternType="none"/></fill>'
    '<fill><patternFill patternType="gray125"/></fill>'
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF3F5F9"/><bgColor indexed="64"/></patternFill></fill>'
    '</fills>'
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    '<cellXfs count="2">'
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
    '</cellXfs>'
    '</styleSheet>';

String _sheet(ReportTable t, ReportExportDoc doc, String exportedAt) {
  final cols = t.columns;
  final sb = StringBuffer()
    ..write('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
    ..write('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>');

  // Baris 1-3: identitas laporan (bisnis + judul, periode, waktu ekspor); baris 4 kosong.
  final info = [
    '${doc.businessName.trim().isEmpty ? '' : '${doc.businessName.trim()} — '}Laporan ${doc.sectionLabel} · ${t.title}',
    'Periode: ${doc.periodLabel}',
    'Diekspor: $exportedAt',
  ];
  for (var i = 0; i < info.length; i++) {
    sb.write('<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t xml:space="preserve">${_xml(info[i])}</t></is></c></row>');
  }
  const headerRow = 5;

  // Header tabel (style 1).
  sb.write('<row r="$headerRow">');
  for (var c = 0; c < cols.length; c++) {
    final ref = '${_colLetter(c)}$headerRow';
    sb.write('<c r="$ref" s="1" t="inlineStr"><is><t xml:space="preserve">${_xml(cols[c].label)}</t></is></c>');
  }
  sb.write('</row>');

  // Baris data.
  for (var r = 0; r < t.rows.length; r++) {
    final row = t.rows[r];
    final rowNum = r + headerRow + 1;
    sb.write('<row r="$rowNum">');
    for (var c = 0; c < cols.length; c++) {
      final ref = '${_colLetter(c)}$rowNum';
      final value = c < row.length ? row[c] : null;
      sb.write(_cellXml(ref, value, cols[c]));
    }
    sb.write('</row>');
  }

  sb.write('</sheetData></worksheet>');
  return sb.toString();
}

String _cellXml(String ref, Object? value, ReportColumn col) {
  if (value == null) return '<c r="$ref"/>';
  if (col.numeric || col.money) {
    final n = value is num ? value : num.tryParse('$value');
    if (n != null) return '<c r="$ref"><v>$n</v></c>';
  }
  return '<c r="$ref" t="inlineStr"><is><t xml:space="preserve">${_xml('$value')}</t></is></c>';
}

// ============================== REKAP KAS ==============================

/// Dokumen export Rekap Kas & Shift satu bulan — sama persis dgn web
/// (cash-sessions/page.tsx cashSessionsDoc): satu baris per sesi.
ReportExportDoc cashSessionsDoc({
  required String businessName,
  required DateTime month,
  required List<CashSessionRow> rows,
}) {
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  final now = DateTime.now();
  var last = DateTime(month.year, month.month + 1, 0);
  if (last.isAfter(now)) last = DateTime(now.year, now.month, now.day);
  final period = last.day == 1
      ? '1 ${mon[month.month - 1]} ${month.year}'
      : '1–${last.day} ${mon[month.month - 1]} ${month.year}';
  String d(DateTime? x) {
    if (x == null) return '';
    final l = x.toLocal();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${l.year}-${two(l.month)}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
  }

  return ReportExportDoc(
    businessName: businessName,
    sectionLabel: 'Rekap Kas & Shift',
    periodLabel: period,
    tables: [
      ReportTable(
        title: 'Sesi Kas',
        columns: const [
          ReportColumn('Dibuka'), ReportColumn('Ditutup'), ReportColumn('Kasir'), ReportColumn('Status'),
          ReportColumn('Transaksi', numeric: true),
          ReportColumn('Modal awal', numeric: true, money: true),
          ReportColumn('Penjualan tunai', numeric: true, money: true),
          ReportColumn('Kas masuk', numeric: true, money: true),
          ReportColumn('Kas keluar', numeric: true, money: true),
          ReportColumn('Kas seharusnya', numeric: true, money: true),
          ReportColumn('Kas dihitung', numeric: true, money: true),
          ReportColumn('Selisih', numeric: true, money: true),
        ],
        rows: [
          for (final r in rows)
            [
              d(r.openedAt), d(r.closedAt),
              r.openedByName.isNotEmpty ? r.openedByName : r.closedByName,
              r.isOpen ? 'Berjalan' : 'Ditutup',
              r.txnCount, r.openingFloat, r.sales, r.cashIn, r.cashOut, r.amount,
              r.counted, r.variance,
            ],
        ],
      ),
    ],
  );
}
