/// Pengaturan nota/struk tenant (`/admin/receipt-settings`). Backend menerima
/// objek Tenant utuh tapi hanya field nota/printer yang diproses; kita cukup
/// kirim subset ini.
///
/// Tata letak baris struk TIDAK lagi diedit manual (template mentah). Sebagai
/// gantinya pemilik cukup memilih apa yang tampil lewat sejumlah toggle; string
/// `template` di-generate otomatis dari toggle itu (lihat [composedTemplate]),
/// jadi backend tetap menerima kontrak yang sama.
class ReceiptSettings {
  final String title;
  final String subtitle;
  final String footer;
  final String whatsappText;
  final String template;
  final String channel; // 'whatsapp' | 'printer'

  // --- Toggle tampilan struk (menggantikan editor template mentah) ---
  final bool showCashier; // baris "Kasir : ..."
  final bool showDeposit; // baris DP / Dibayar / Sisa
  final bool showPayment; // baris Metode / Status
  final bool showAddons; // rincian ADD-ON (dikontrol backend via receipt_show_addons)

  // --- Toggle tampil/sembunyi per-baris header & footer (teks tetap tersimpan) ---
  final bool showTitle; // Judul nota
  final bool showSubtitle; // Subjudul
  final bool showAddress; // Alamat
  final bool showFooter; // Footer penutup
  final bool showTenantName; // Nama tenant (dari profil, read-only) di header
  /// Pilihan tenant menyembunyikan wordmark (berefek hanya untuk paket Pro).
  final bool hideWordmark;
  /// Nilai EFEKTIF dari server: wordmark tampil kecuali hide && Pro.
  final bool showWordmark;

  /// Baris "powered by" di bawah nota (hilang hanya untuk paket Pro).
  static const wordmark = 'Dibuat dengan Bookinaja · bookinaja.com';

  final bool printerEnabled;
  final String printerName;
  final String printerMode; // 'bluetooth'
  final bool printerAutoPrint;
  final String printerStatus; // 'connected' | 'disconnected' | 'selected'
  final String tenantName;
  final String whatsappNumber;

  // --- Kustomisasi tampilan cetak ---
  final String logoUrl; // logo khusus struk (dikonversi B&W saat cetak)
  final String address; // alamat yang tampil di struk
  final String paperSize; // '58' | '80' (mm)
  final String headerAlign; // 'left' | 'center' | 'right' — blok logo/judul/alamat
  final String footerAlign; // 'left' | 'center' | 'right' — blok footer

  const ReceiptSettings({
    this.title = '',
    this.subtitle = '',
    this.footer = '',
    this.whatsappText = '',
    this.template = '',
    this.channel = 'whatsapp',
    this.showCashier = true,
    this.showDeposit = true,
    this.showPayment = true,
    this.showAddons = true,
    this.showTitle = true,
    this.showSubtitle = true,
    this.showAddress = true,
    this.showFooter = true,
    this.showTenantName = true,
    this.hideWordmark = false,
    this.showWordmark = true,
    this.printerEnabled = false,
    this.printerName = '',
    this.printerMode = 'bluetooth',
    this.printerAutoPrint = false,
    this.printerStatus = 'disconnected',
    this.tenantName = '',
    this.whatsappNumber = '',
    this.logoUrl = '',
    this.address = '',
    this.paperSize = '58',
    this.headerAlign = 'center',
    this.footerAlign = 'center',
  });

  static const _divider = '--------------------------------';

  /// Susun teks nota lengkap untuk DIBAGIKAN (WhatsApp) — header (judul,
  /// subjudul, alamat sesuai toggle) + body + footer. Nama tenant TIDAK dicetak
  /// baris sendiri (identitas via logo/judul) agar paritas dgn cetak & preview.
  /// [tenantName] (dari profil) dicetak sebagai baris pertama HANYA bila toggle
  /// [showTenantName] aktif — berguna untuk teks WA yang tak punya logo.
  static String composeReceiptText({
    required ReceiptSettings s,
    required String tenantName,
    required List<String> body,
  }) {
    final out = <String>[];
    if (s.showTenantName && tenantName.trim().isNotEmpty) out.add(tenantName.trim());
    if (s.showTitle && s.title.trim().isNotEmpty) out.add(s.title.trim());
    if (s.showSubtitle && s.subtitle.trim().isNotEmpty) out.add(s.subtitle.trim());
    if (s.showAddress && s.address.trim().isNotEmpty) out.add(s.address.trim());
    out.add('');
    out.addAll(body);
    if (s.showFooter && s.footer.trim().isNotEmpty) {
      out.add('');
      out.add(s.footer.trim());
    }
    if (s.showWordmark) {
      out.add('');
      out.add(wordmark);
    }
    return out.join('\n');
  }

  /// Susun template baris struk dari pilihan toggle. Ini satu-satunya sumber
  /// tata letak sejak editor mentah dihapus.
  static String buildTemplate({
    bool cashier = true,
    bool deposit = true,
    bool payment = true,
  }) {
    final lines = <String>[
      '{tenant_name}',
      '{receipt_title}',
      '{receipt_subtitle}',
      _divider,
      'No. Booking : {booking_id}',
      'Tanggal     : {booking_time}',
      'Pelanggan   : {customer_name}',
      'Unit        : {resource_name}',
      if (cashier) 'Kasir       : {cashier_name}',
      '',
      '{line_items}',
      _divider,
      'Total      : {grand_total}',
      if (deposit) 'DP         : {deposit_amount}',
      if (deposit) 'Dibayar    : {paid_amount}',
      if (deposit) 'Sisa       : {balance_due}',
      if (payment) 'Metode     : {payment_method}',
      if (payment) 'Status     : {payment_status}',
      '',
      _divider,
      '{receipt_footer}',
    ];
    return lines.join('\n');
  }

  /// Template default (semua baris tampil) — dipakai backend saat kosong.
  static final String defaultTemplate = buildTemplate();

  /// Template efektif yang dikirim ke backend, dirakit dari toggle saat ini.
  String get composedTemplate => buildTemplate(
        cashier: showCashier,
        deposit: showDeposit,
        payment: showPayment,
      );

  factory ReceiptSettings.fromJson(Map<String, dynamic> j) {
    String s(String k) => '${j[k] ?? ''}';
    final tmpl = s('receipt_template');
    // Turunkan status toggle dari template tersimpan (kompat dgn data lama).
    bool has(String token) => tmpl.isEmpty || tmpl.contains(token);
    return ReceiptSettings(
      title: s('receipt_title').isEmpty ? 'Struk Bookinaja' : s('receipt_title'),
      subtitle: s('receipt_subtitle').isEmpty ? 'Bukti transaksi resmi' : s('receipt_subtitle'),
      footer: s('receipt_footer').isEmpty ? 'Terima kasih sudah berkunjung' : s('receipt_footer'),
      whatsappText: s('receipt_whatsapp_text').isEmpty
          ? 'Berikut struk transaksi Anda dari Bookinaja.'
          : s('receipt_whatsapp_text'),
      template: tmpl.isEmpty ? defaultTemplate : tmpl,
      channel: s('receipt_channel').isEmpty ? 'whatsapp' : s('receipt_channel'),
      showCashier: has('{cashier_name}'),
      showDeposit: has('{deposit_amount}'),
      showPayment: has('{payment_method}'),
      showAddons: j['receipt_show_addons'] == null ? true : j['receipt_show_addons'] == true,
      showTitle: j['receipt_show_title'] == null ? true : j['receipt_show_title'] == true,
      showSubtitle: j['receipt_show_subtitle'] == null ? true : j['receipt_show_subtitle'] == true,
      showAddress: j['receipt_show_address'] == null ? true : j['receipt_show_address'] == true,
      showFooter: j['receipt_show_footer'] == null ? true : j['receipt_show_footer'] == true,
      showTenantName: j['receipt_show_tenant_name'] == null ? true : j['receipt_show_tenant_name'] == true,
      hideWordmark: j['receipt_hide_wordmark'] == true,
      showWordmark: j['receipt_show_wordmark'] != false,
      printerEnabled: j['printer_enabled'] == true,
      printerName: s('printer_name'),
      printerMode: s('printer_mode').isEmpty ? 'bluetooth' : s('printer_mode'),
      printerAutoPrint: j['printer_auto_print'] == true,
      printerStatus: s('printer_status').isEmpty ? 'disconnected' : s('printer_status'),
      tenantName: s('name'),
      whatsappNumber: s('whatsapp_number'),
      logoUrl: s('receipt_logo_url'),
      address: s('receipt_address'),
      paperSize: s('receipt_paper_size') == '80' ? '80' : '58',
      headerAlign: _normAlign(s('receipt_header_align')),
      footerAlign: _normAlign(s('receipt_footer_align')),
    );
  }

  /// Batasi perataan ke nilai yang didukung; kosong/asing → 'center'.
  static String _normAlign(String v) {
    switch (v.trim().toLowerCase()) {
      case 'left':
        return 'left';
      case 'right':
        return 'right';
      default:
        return 'center';
    }
  }

  Map<String, dynamic> toJson() => {
        'receipt_title': title,
        'receipt_subtitle': subtitle,
        'receipt_footer': footer,
        'receipt_whatsapp_text': whatsappText,
        'receipt_template': composedTemplate,
        'receipt_show_addons': showAddons,
        'receipt_show_title': showTitle,
        'receipt_show_subtitle': showSubtitle,
        'receipt_show_address': showAddress,
        'receipt_show_footer': showFooter,
        'receipt_show_tenant_name': showTenantName,
        'receipt_hide_wordmark': hideWordmark,
        'receipt_channel': printerEnabled ? 'printer' : 'whatsapp',
        'printer_enabled': printerEnabled,
        'printer_name': printerName,
        'printer_mode': 'bluetooth',
        'printer_endpoint': '',
        'printer_auto_print': printerAutoPrint,
        'printer_status': printerStatus,
        'receipt_logo_url': logoUrl,
        'receipt_address': address,
        'receipt_paper_size': paperSize,
        'receipt_header_align': headerAlign,
        'receipt_footer_align': footerAlign,
      };

  ReceiptSettings copyWith({
    String? title,
    String? subtitle,
    String? footer,
    String? whatsappText,
    String? channel,
    bool? showCashier,
    bool? showDeposit,
    bool? showPayment,
    bool? showAddons,
    bool? showTitle,
    bool? showSubtitle,
    bool? showAddress,
    bool? showFooter,
    bool? showTenantName,
    bool? hideWordmark,
    bool? showWordmark,
    bool? printerEnabled,
    String? printerName,
    bool? printerAutoPrint,
    String? printerStatus,
    String? logoUrl,
    String? address,
    String? paperSize,
    String? headerAlign,
    String? footerAlign,
  }) =>
      ReceiptSettings(
        title: title ?? this.title,
        subtitle: subtitle ?? this.subtitle,
        footer: footer ?? this.footer,
        whatsappText: whatsappText ?? this.whatsappText,
        template: template,
        channel: channel ?? this.channel,
        showCashier: showCashier ?? this.showCashier,
        showDeposit: showDeposit ?? this.showDeposit,
        showPayment: showPayment ?? this.showPayment,
        showAddons: showAddons ?? this.showAddons,
        showTitle: showTitle ?? this.showTitle,
        showSubtitle: showSubtitle ?? this.showSubtitle,
        showAddress: showAddress ?? this.showAddress,
        showFooter: showFooter ?? this.showFooter,
        showTenantName: showTenantName ?? this.showTenantName,
        hideWordmark: hideWordmark ?? this.hideWordmark,
        showWordmark: showWordmark ?? this.showWordmark,
        printerEnabled: printerEnabled ?? this.printerEnabled,
        printerName: printerName ?? this.printerName,
        printerMode: printerMode,
        printerAutoPrint: printerAutoPrint ?? this.printerAutoPrint,
        printerStatus: printerStatus ?? this.printerStatus,
        tenantName: tenantName,
        whatsappNumber: whatsappNumber,
        logoUrl: logoUrl ?? this.logoUrl,
        address: address ?? this.address,
        paperSize: paperSize ?? this.paperSize,
        headerAlign: headerAlign ?? this.headerAlign,
        footerAlign: footerAlign ?? this.footerAlign,
      );

  /// Data contoh untuk preview & cetak tes.
  Map<String, String> _sampleData() {
    final addonBlock = showAddons
        ? '\n\nADD-ON\n'
            'Sewa Bola               Rp 30.000\n'
            '  1 x Rp 30.000'
        : '';
    return <String, String>{
      'tenant_name': tenantName.isEmpty ? 'Bookinaja Arena' : tenantName,
      'receipt_title': title,
      'receipt_subtitle': subtitle,
      'cashier_name': 'Admin',
      'customer_name': 'Helwiza',
      'booking_id': 'BK-1024',
      'resource_name': 'Lapangan Futsal',
      'booking_time': '15 Mei 2026 19:00-20:00',
      'line_items': 'RINCIAN\n'
          'Lapangan Futsal        Rp 120.000\n'
          '  1 x Rp 120.000'
          '$addonBlock',
      'grand_total': 'Rp 150.000',
      'deposit_amount': 'Rp 50.000',
      'paid_amount': 'Rp 150.000',
      'balance_due': 'Rp 0',
      'payment_method': 'QRIS',
      'payment_status': 'Lunas',
      'receipt_footer': footer,
    };
  }

  /// Blok rincian transaksi (tanpa header & footer) — monospace, rata kiri.
  /// Dipakai preview terstruktur & cetak tes. [posOnly]=true menampilkan gaya
  /// struk kasir (order, tanpa booking/DP) agar cocok dengan cetak POS nyata;
  /// selain itu gaya booking (dengan unit/DP). Untuk transaksi nyata, POS
  /// membangun blok setara dari data order.
  String renderBody({bool posOnly = false}) {
    if (posOnly) return _renderBodyPos();
    final s = _sampleData();
    final lines = <String>[
      'No. Booking : ${s['booking_id']}',
      'Tanggal     : ${s['booking_time']}',
      'Pelanggan   : ${s['customer_name']}',
      'Unit        : ${s['resource_name']}',
      if (showCashier) 'Kasir       : ${s['cashier_name']}',
      '',
      s['line_items']!,
      _divider,
      'Total      : ${s['grand_total']}',
      if (showDeposit) 'DP         : ${s['deposit_amount']}',
      if (showDeposit) 'Dibayar    : ${s['paid_amount']}',
      if (showDeposit) 'Sisa       : ${s['balance_due']}',
      if (showPayment) 'Metode     : ${s['payment_method']}',
      if (showPayment) 'Status     : ${s['payment_status']}',
    ];
    return lines.join('\n');
  }

  /// Sampel struk gaya kasir (pos_only) — selaras dengan cetak POS nyata.
  String _renderBodyPos() {
    final lines = <String>[
      'No. Order   : SO-20260828-1024',
      'Tanggal     : 29/08/2026 02:31',
      if (showCashier) 'Kasir       : Admin',
      '',
      'RINCIAN',
      'Americano               Rp22.000',
      '  1 x Rp22.000',
      _divider,
      'Total      : Rp22.000',
      'Tunai      : Rp50.000',
      'Kembalian  : Rp28.000',
      if (showPayment) 'Metode     : Tunai',
      if (showPayment) 'Status     : Lunas',
    ];
    return lines.join('\n');
  }

  /// Render struk penuh (header+body+footer) dengan data contoh — dipakai
  /// sebagai fallback teks polos.
  String renderPreview() {
    var out = composedTemplate;
    _sampleData().forEach((k, v) => out = out.replaceAll('{$k}', v));
    return out;
  }
}
