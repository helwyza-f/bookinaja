import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/api_client.dart';
import '../config.dart';
import '../repositories/settings_repository.dart';
import '../state/async_value.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/toast.dart';
import 'business_basic_screen.dart';
import 'business_location_screen.dart';
import 'business_info_screen.dart';
import 'business_branding_screen.dart';
import 'payment_setup_wizard_screen.dart' show PaymentSetupWizardScreen;
import 'resources_screen.dart';
import 'fnb_menu_screen.dart';
import 'tables_admin_screen.dart';
import '../ui/mascot.dart';
import '../widgets/adaptive_page.dart';

/// Setup Bisnis — gerbang menuju "tayang". Menampilkan langkah wajib/opsional
/// (actionable: tap membuka layar terkait), lalu tombol Terbitkan begitu semua
/// langkah wajib beres. Tenant hanya muncul ke customer setelah diterbitkan.
class OnboardingProgressScreen extends StatelessWidget {
  const OnboardingProgressScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => OnboardingProgressController(ctx.read<SettingsRepository>()),
      child: const _View(),
    );
  }
}

class _View extends StatelessWidget {
  const _View();

  @override
  Widget build(BuildContext context) {
    final c = context.watch<OnboardingProgressController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        scrolledUnderElevation: 0,
        title: const Text('Setup Bisnis', style: BKText.title),
      ),
      body: c.state.when(
        loading: () => const LoadingList(),
        error: (e) => StateView(
          mascot: MascotPose.error,
          icon: Icons.wifi_off_rounded,
          color: BK.crit,
          title: 'Gagal memuat',
          hint: '$e',
          action: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: c.load,
            child: const Text('Coba lagi'),
          ),
        ),
        data: (p) => _content(context, c, p),
      ),
    );
  }

  Widget _content(BuildContext context, OnboardingProgressController c, OnboardingProgress p) {
    final required = p.tasks.where((t) => t.required).toList();
    final optional = p.tasks.where((t) => !t.required).toList();
    final doneRequired = required.where((t) => t.completed).length;

    Future<void> openThenReload(Widget? screen) async {
      if (screen == null) return;
      await Navigator.of(context).push(adaptiveRoute(screen));
      await c.load();
    }

    // verify_email tak membuka screen — aksinya kirim ulang link verifikasi.
    Future<void> handleTask(String id) async {
      if (id == 'verify_email') {
        await _promptVerifyEmail(context);
        await c.load();
        return;
      }
      await openThenReload(_screenFor(id));
    }

    // "Makan di tempat" (dine-in, opt-in) menyatu di dalam kartu hero _PublishCard
    // (baik kasir-siap untuk pos_only maupun publish/siap-terbit booking_pos) —
    // tak lagi kartu terpisah.
    // Peta jalan singkat khusus tenant kasir/F&B — supaya owner baru paham
    // urutannya: kasir walk-in dulu, self-order customer menyusul (opsional).
    final kasirEnabled = context.read<AuthController>().kasirEnabled;
    final posOnly = !context.read<AuthController>().bookingEnabled;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
      children: [
        if (kasirEnabled && posOnly) ...[
          _kasirRoadmap(),
          const SizedBox(height: 16),
        ],
        _PublishCard(progress: p, controller: c),
        if (required.isNotEmpty) ...[
          const SizedBox(height: 22),
          _sectionHeader('LANGKAH WAJIB', trailing: '$doneRequired/${required.length} selesai'),
          const SizedBox(height: 10),
          for (int i = 0; i < required.length; i++) ...[
            _TaskCard(task: required[i], onTap: () => handleTask(required[i].id)),
            if (i < required.length - 1) const SizedBox(height: 10),
          ],
        ],
        if (optional.isNotEmpty) ...[
          const SizedBox(height: 22),
          _sectionHeader('OPSIONAL'),
          const SizedBox(height: 10),
          for (int i = 0; i < optional.length; i++) ...[
            _TaskCard(task: optional[i], onTap: () => handleTask(optional[i].id)),
            if (i < optional.length - 1) const SizedBox(height: 10),
          ],
        ],
        // Self-order (opsional) untuk tenant kasir: buat meja + QR. Tayang
        // "Makan di tempat" sendiri sudah ada di dalam _PublishCard (makan inline).
        if (kasirEnabled && posOnly) ...[
          const SizedBox(height: 22),
          _sectionHeader('TERIMA ORDER CUSTOMER (OPSIONAL)'),
          const SizedBox(height: 10),
          _NextStepCard(
            icon: Icons.qr_code_2_rounded,
            title: 'Buat meja & QR',
            subtitle: 'Cetak QR per meja agar customer bisa scan & pesan sendiri.',
            onTap: () async {
              await Navigator.of(context).push(adaptiveRoute(const TablesAdminScreen()));
              await c.load();
            },
          ),
        ],
      ],
    );
  }

  // Peta jalan ringkas 3 langkah untuk tenant kasir/F&B.
  Widget _kasirRoadmap() {
    Widget step(String no, String text) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 3),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 20,
              height: 20,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: BK.accentSoft, shape: BoxShape.circle),
              child: Text(no, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(text, style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4))),
          ]),
        );
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Alur singkat', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        step('1', 'Isi menu + atur metode bayar → kasir siap dipakai (transaksi walk-in).'),
        step('2', 'Aktifkan "Makan di tempat" → bisnismu bisa terima order dari customer.'),
        step('3', 'Buat meja & QR (opsional) → customer scan, pesan sendiri, masuk ke kasir.'),
      ]),
    );
  }

  Widget _sectionHeader(String title, {String? trailing}) {
    return Row(
      children: [
        Text(title,
            style: BKText.hint.copyWith(fontWeight: FontWeight.w800, letterSpacing: 1.1)),
        const Spacer(),
        if (trailing != null)
          Text(trailing, style: BKText.hint.copyWith(fontWeight: FontWeight.w700)),
      ],
    );
  }

  /// Peta langkah → layar mobile terkait (backend memberi id: identity /
  /// category / location / visual / resources / kasir_products / payments).
  Widget? _screenFor(String id) {
    switch (id) {
      case 'identity':
        // Identitas dasar (slogan/tagline/tentang + kontak) — layar fokus.
        return const BusinessBasicScreen();
      case 'location':
        // Lokasi (peta + alamat + patokan) — layar fokus.
        return const BusinessLocationScreen();
      case 'category':
        // Kategori jarang muncul (dipilih di Create Workspace) — arahkan ke
        // Informasi Usaha, rumah kategori.
        return const BusinessInfoScreen();
      case 'visual':
        // Logo & banner → layar Branding langsung.
        return const BusinessBrandingScreen();
      case 'resources':
        return const ResourcesScreen();
      case 'kasir_products':
        // Mode kasir-saja (pos_only): langkah katalog = produk/menu kasir.
        return const FnbMenuScreen();
      case 'payments':
        // Wizard menuntun langkah demi langkah (transfer/QRIS wajib, gateway
        // opsional) — sejalan dgn definisi kesiapan bayar di gerbang publikasi.
        return const PaymentSetupWizardScreen();
      default:
        return null;
    }
  }

  /// Aksi langkah "verify_email": ingatkan owner cek inbox + tombol kirim ulang.
  /// Verifikasi sesungguhnya dilakukan lewat link di email (deep-link), lalu
  /// langkah ini otomatis selesai saat summary di-reload.
  Future<void> _promptVerifyEmail(BuildContext context) async {
    final auth = context.read<AuthController>();
    final email = auth.account?.email ?? '';
    await showDialog<void>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
        title: const Text('Verifikasi email', style: BKText.title),
        content: Text(
          email.isEmpty
              ? 'Buka link verifikasi yang kami kirim ke email pemilik, lalu kembali ke sini. Wajib sebelum bisnis diterbitkan.'
              : 'Kami mengirim link verifikasi ke $email. Buka link itu untuk mengaktifkan, lalu kembali ke sini. Wajib sebelum bisnis diterbitkan.',
          style: BKText.bodyN,
        ),
        actions: [
          TextButton(
            onPressed: () async {
              final nav = Navigator.of(dctx);
              try {
                await auth.resendStaffEmailVerification(email);
                if (context.mounted) BkToast.success(context, 'Link verifikasi dikirim ulang');
              } catch (e) {
                if (context.mounted) BkToast.error(context, 'Gagal kirim ulang', subtitle: '$e');
              }
              nav.pop();
            },
            child: const Text('Kirim ulang', style: TextStyle(fontWeight: FontWeight.w700, color: BK.accent)),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.of(dctx).pop(),
            child: const Text('Tutup'),
          ),
        ],
      ),
    );
  }
}

/// Ikon representatif per langkah onboarding (dipakai kartu langkah).
IconData _stepIcon(String id) {
  switch (id) {
    case 'identity':
      return Icons.badge_outlined;
    case 'category':
      return Icons.category_outlined;
    case 'location':
      return Icons.location_on_outlined;
    case 'visual':
      return Icons.image_outlined;
    case 'resources':
      return Icons.inventory_2_outlined;
    case 'kasir_products':
      return Icons.fastfood_outlined;
    case 'payments':
      return Icons.account_balance_wallet_outlined;
    case 'verify_email':
      return Icons.mark_email_read_outlined;
    default:
      return Icons.check_circle_outline_rounded;
  }
}

/// Kartu status publikasi — tiga keadaan (tayang / siap terbit / belum siap).
class _PublishCard extends StatelessWidget {
  final OnboardingProgress progress;
  final OnboardingProgressController controller;
  const _PublishCard({required this.progress, required this.controller});

  @override
  Widget build(BuildContext context) {
    final required = progress.tasks.where((t) => t.required).toList();
    final doneRequired = required.where((t) => t.completed).length;
    final totalRequired = required.length;

    // Mode kasir-saja: tak ada halaman publik untuk "diterbitkan". Satu kartu:
    // status setup kasir + aksi opsional "Tayangkan ke Makan di tempat".
    final posOnly = !context.watch<AuthController>().bookingEnabled;
    if (posOnly) return _setupCard(context, doneRequired, totalRequired);

    if (progress.isPublished) return _publishedCard(context);
    if (progress.canPublish) return _readyCard(context);
    return _progressCard(doneRequired, totalRequired);
  }

  // ── Tayang ──────────────────────────────────────────────────────────────────
  Widget _publishedCard(BuildContext context) {
    final url = _publicUrl(context);
    return _Surface(
      gradient: const LinearGradient(
        colors: [BK.live, Color(0xFF15C077)], // design-ok: aksen varian one-off
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const _GlassBadge(icon: Icons.check_rounded),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Bisnismu tayang',
                  style: BKText.t17.copyWith(color: Colors.white)),
              SizedBox(height: 3),
              Text('Pelanggan bisa menemukan & memesan. Bagikan linknya biar makin ramai.',
                  style: BKText.bodySmN.copyWith(color: BK.onImage, height: 1.4)),
            ]),
          ),
          _MoreMenu(enabled: !controller.busy, onUnpublish: () => _confirmUnpublish(context)),
        ]),
        if (url != null) ...[
          const SizedBox(height: 14),
          _LinkChip(url: url, onCopy: () => _copyLink(context, url)),
        ],
        const SizedBox(height: 12),
        Row(children: [
          Expanded(
            child: FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: Colors.white,
                foregroundColor: BK.live,
                padding: const EdgeInsets.symmetric(vertical: 12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
              ),
              onPressed: url == null ? null : () => _copyLink(context, url),
              icon: const Icon(Icons.link_rounded, size: 18),
              label: const Text('Bagikan link', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.white,
                side: const BorderSide(color: Color(0x55FFFFFF)), // design-ok: scrim/overlay ber-alpha
                padding: const EdgeInsets.symmetric(vertical: 12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
              ),
              onPressed: url == null ? null : () => _openLink(context, url),
              icon: const Icon(Icons.open_in_new_rounded, size: 17),
              label: const Text('Lihat halaman', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
        ]),
        _makanInline(context),
      ]),
    );
  }

  // ── Siap terbit ─────────────────────────────────────────────────────────────
  Widget _readyCard(BuildContext context) {
    return _Surface(
      gradient: const LinearGradient(
        colors: [BK.accent, Color(0xFF6E93FF)], // design-ok: aksen varian one-off
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const _GlassBadge(icon: Icons.rocket_launch_rounded),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Siap terbit! 🎉',
                  style: BKText.t17.copyWith(color: Colors.white)),
              SizedBox(height: 3),
              Text('Semua langkah wajib beres. Terbitkan agar bisnismu muncul ke pelanggan.',
                  style: BKText.bodySmN.copyWith(color: BK.onImage, height: 1.4)),
            ]),
          ),
        ]),
        const SizedBox(height: 14),
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.white,
              foregroundColor: BK.accent,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
            ),
            onPressed: controller.busy ? null : () => _publish(context),
            child: controller.busy
                ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2, color: BK.accent))
                : Text('Terbitkan bisnis', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
          ),
        ),
        _makanInline(context),
      ]),
    );
  }

  // ── Belum siap: progres langkah wajib + ring ────────────────────────────────
  Widget _progressCard(int done, int total) {
    return _Surface(
      color: BK.card,
      border: BK.line,
      child: Row(children: [
        _ProgressRing(done: done, total: total),
        const SizedBox(width: 16),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Belum tayang', style: BKText.title),
            const SizedBox(height: 3),
            Text('Lengkapi ${total - done} langkah wajib lagi agar bisnismu bisa diterbitkan & dipesan pelanggan.',
                style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4)),
          ]),
        ),
      ]),
    );
  }

  /// Kartu tunggal mode kasir-saja: status setup kasir (baseline) + aksi opsional
  /// tayang "Makan di tempat" (menyatu, tak lagi dua kartu terpisah).
  Widget _setupCard(BuildContext context, int done, int total) {
    final allDone = total > 0 && done >= total;
    if (!allDone) {
      return _Surface(
        color: BK.card,
        border: BK.line,
        child: Row(children: [
          _ProgressRing(done: done, total: total),
          const SizedBox(width: 16),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Siapkan kasir', style: BKText.title),
              const SizedBox(height: 3),
              Text('Lengkapi ${total - done} langkah: menu dan metode pembayaran.',
                  style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4)),
            ]),
          ),
        ]),
      );
    }
    // Setup beres → kasir siap. Aksi Makan di tempat menyatu sebagai opsional.
    return _Surface(
      gradient: const LinearGradient(
        colors: [BK.live, Color(0xFF15C077)], // design-ok: aksen varian one-off
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          _GlassBadge(icon: Icons.check_rounded),
          SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Kasir siap dipakai', style: BKText.title.copyWith(color: Colors.white)),
              SizedBox(height: 3),
              Text('Siap terima transaksi di kasir. Detail lain bisa dilengkapi kapan saja.',
                  style: BKText.bodySmN.copyWith(color: BK.onImage, height: 1.4)),
            ]),
          ),
        ]),
        _makanInline(context),
      ]),
    );
  }

  /// Bagian opsional "Makan di tempat" — menyatu di dalam kartu hero (kasir-siap
  /// untuk pos_only, atau publish/siap-terbit untuk booking_pos). Menyesuaikan
  /// status kesiapan dine-in (controller.fnb*). Hanya untuk tenant yang bisa
  /// kasir (booking_only tak relevan). Tanpa nag soal meja saat onboarding.
  Widget _makanInline(BuildContext context) {
    if (!context.read<AuthController>().kasirEnabled) return const SizedBox.shrink();
    final c = controller;
    const divider = Padding(
      padding: EdgeInsets.symmetric(vertical: 12),
      child: Divider(height: 1, thickness: 1, color: BK.onImageSoft),
    );

    Widget headline(String title, String subtitle, {Widget? trailing}) => Row(children: [
          const Icon(Icons.restaurant_rounded, size: 18, color: Colors.white),
          const SizedBox(width: 8),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
              const SizedBox(height: 1),
              Text(subtitle, style: BKText.hintN.copyWith(color: BK.onImage, height: 1.35)),
            ]),
          ),
          ?trailing,
        ]);

    if (!c.fnbLoaded) {
      return Column(children: [
        divider,
        headline('Makan di tempat', 'Memeriksa kesiapan…',
            trailing: const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))),
      ]);
    }

    if (c.fnbPublished) {
      return Column(children: [
        divider,
        headline('Tayang di Makan di tempat', 'Pelanggan bisa menemukan & pesan dari app.',
            trailing: TextButton(
              onPressed: c.busy ? null : () => _toggleFnb(context, false),
              style: TextButton.styleFrom(foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(horizontal: 8)),
              child: Text('Sembunyikan', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
            )),
      ]);
    }

    if (c.fnbReady) {
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        divider,
        headline('Makan di tempat', 'Opsional — tampil di app pelanggan untuk terima pesanan dine-in.'),
        const SizedBox(height: 10),
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.white,
              foregroundColor: const Color(0xFF15C077), // design-ok: aksen varian one-off
              padding: const EdgeInsets.symmetric(vertical: 11),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
            ),
            onPressed: c.busy ? null : () => _toggleFnb(context, true),
            child: c.busy
                ? const SizedBox(height: 16, width: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF15C077))) // design-ok: aksen varian one-off
                : Text('Tayangkan ke Makan di tempat', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          ),
        ),
      ]);
    }

    // Belum siap dine-in (mis. menu semua Habis). Cukup satu baris kalem.
    return Column(children: [
      divider,
      headline('Makan di tempat', 'Tandai minimal 1 menu "Ready" untuk bisa tayang di app pelanggan.'),
    ]);
  }

  Future<void> _toggleFnb(BuildContext context, bool value) async {
    final err = await controller.toggleFnbPublished(value);
    if (!context.mounted) return;
    if (err == null) {
      BkToast.success(context, value ? 'Tayang di Makan di tempat' : 'Disembunyikan dari Makan di tempat');
    } else {
      BkToast.error(context, 'Belum bisa tayang', subtitle: err);
    }
  }

  Future<void> _publish(BuildContext context) async {
    final err = await controller.publish();
    if (!context.mounted) return;
    if (err == null) {
      BkToast.success(context, 'Bisnis diterbitkan', subtitle: 'Sekarang tampil di sisi pelanggan.');
    } else {
      BkToast.error(context, 'Belum bisa diterbitkan', subtitle: err);
    }
  }

  /// URL halaman publik pelanggan: base web (apiBaseUrl tanpa `/api/...`) + slug
  /// workspace aktif. Null bila slug belum tersedia.
  String? _publicUrl(BuildContext context) {
    final slug = context.read<AuthController>().workspace?.slug.trim() ?? '';
    if (slug.isEmpty) return null;
    var base = AppConfig.apiBaseUrl;
    final i = base.indexOf('/api/');
    if (i >= 0) base = base.substring(0, i);
    base = base.replaceAll(RegExp(r'/+$'), '');
    return '$base/$slug';
  }

  Future<void> _copyLink(BuildContext context, String url) async {
    await Clipboard.setData(ClipboardData(text: url));
    if (!context.mounted) return;
    BkToast.success(context, 'Link disalin', subtitle: 'Tinggal tempel & bagikan ke pelanggan.');
  }

  Future<void> _openLink(BuildContext context, String url) async {
    final uri = Uri.tryParse(url);
    final ok = uri != null && await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (ok || !context.mounted) return;
    BkToast.error(context, 'Tak bisa membuka halaman');
  }

  Future<void> _confirmUnpublish(BuildContext context) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: BK.card,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
        title: const Text('Sembunyikan bisnis?', style: BKText.title),
        content: Text('Bisnismu tak akan muncul di direktori & tak bisa dipesan pelanggan sampai diterbitkan lagi. Bisa diterbitkan lagi kapan saja.',
            style: BKText.bodyMdN.copyWith(height: 1.4)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal', style: TextStyle(color: BK.ink2))),
          // Reversible → warna netral, bukan kritis (bukan aksi hapus).
          TextButton(
            style: TextButton.styleFrom(foregroundColor: BK.ink),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Sembunyikan', style: TextStyle(fontWeight: FontWeight.w700)),
          ),
        ],
      ),
    );
    if (yes != true || !context.mounted) return;
    final err = await controller.unpublish();
    if (!context.mounted) return;
    if (err == null) {
      BkToast.info(context, 'Bisnis disembunyikan');
    } else {
      BkToast.error(context, 'Gagal menyembunyikan', subtitle: err);
    }
  }
}


/// Wadah kartu hero dengan sudut membulat + bayangan lembut. Bisa solid
/// (color+border) atau gradient.
class _Surface extends StatelessWidget {
  final Widget child;
  final Color? color;
  final Color? border;
  final Gradient? gradient;
  const _Surface({required this.child, this.color, this.border, this.gradient});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: gradient == null ? (color ?? BK.card) : null,
        gradient: gradient,
        borderRadius: BorderRadius.circular(BK.rLg),
        border: border != null ? Border.all(color: border!) : null,
        boxShadow: gradient != null
            ? [BoxShadow(color: (gradient as LinearGradient).colors.first.withValues(alpha: .28), blurRadius: 22, offset: const Offset(0, 10))]
            : [BoxShadow(color: Colors.black.withValues(alpha: .04), blurRadius: 14, offset: const Offset(0, 6))],
      ),
      child: child,
    );
  }
}

/// Lencana ikon "kaca" untuk kartu hero gradient.
class _GlassBadge extends StatelessWidget {
  final IconData icon;
  const _GlassBadge({required this.icon});
  @override
  Widget build(BuildContext context) {
    return Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(color: BK.onImageSoft, borderRadius: BorderRadius.circular(BK.rSm)),
      child: Icon(icon, color: Colors.white, size: 24),
    );
  }
}

/// Ring progres melingkar dengan label "done/total" di tengah.
class _ProgressRing extends StatelessWidget {
  final int done;
  final int total;
  const _ProgressRing({required this.done, required this.total});
  @override
  Widget build(BuildContext context) {
    final value = total > 0 ? done / total : 0.0;
    return SizedBox(
      width: 58,
      height: 58,
      child: Stack(alignment: Alignment.center, children: [
        SizedBox(
          width: 58,
          height: 58,
          child: CircularProgressIndicator(
            value: value,
            strokeWidth: 5.5,
            strokeCap: StrokeCap.round,
            backgroundColor: BK.line,
            valueColor: const AlwaysStoppedAnimation<Color>(BK.accent),
          ),
        ),
        Text('$done/$total', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
      ]),
    );
  }
}

/// Chip berisi URL publik + ikon salin — read-only, ketuk untuk menyalin.
class _LinkChip extends StatelessWidget {
  final String url;
  final VoidCallback onCopy;
  const _LinkChip({required this.url, required this.onCopy});

  @override
  Widget build(BuildContext context) {
    // Tampilkan tanpa skema biar ringkas (mis. bookinaja.com/warkop-budi).
    final display = url.replaceFirst(RegExp(r'^https?://'), '');
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r10),
      onTap: onCopy,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(
          color: const Color(0x26FFFFFF), // design-ok: scrim/overlay ber-alpha
          borderRadius: BorderRadius.circular(BK.r10),
          border: Border.all(color: const Color(0x40FFFFFF)), // design-ok: scrim/overlay ber-alpha
        ),
        child: Row(children: [
          const Icon(Icons.link_rounded, size: 16, color: Colors.white),
          const SizedBox(width: 8),
          Expanded(
            child: Text(display,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: Colors.white)),
          ),
          const SizedBox(width: 8),
          const Icon(Icons.copy_rounded, size: 15, color: Colors.white),
        ]),
      ),
    );
  }
}

/// Menu titik-tiga untuk aksi jarang pada kartu "tayang" (sembunyikan).
class _MoreMenu extends StatelessWidget {
  final bool enabled;
  final VoidCallback onUnpublish;
  const _MoreMenu({required this.enabled, required this.onUnpublish});

  @override
  Widget build(BuildContext context) {
    return PopupMenuButton<String>(
      enabled: enabled,
      icon: const Icon(Icons.more_horiz_rounded, color: Colors.white),
      color: BK.card,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
      onSelected: (v) {
        if (v == 'unpublish') onUnpublish();
      },
      itemBuilder: (_) => [
        PopupMenuItem(
          value: 'unpublish',
          child: Row(children: [
            Icon(Icons.visibility_off_outlined, size: 18, color: BK.ink2),
            SizedBox(width: 10),
            Text('Sembunyikan dari customer', style: BKText.bodyMdN.copyWith(color: BK.ink)),
          ]),
        ),
      ],
    );
  }
}

// Kartu aksi "langkah berikutnya" (bukan task backend). Dipakai untuk menautkan
// langkah opsional seperti Buat meja & QR ke dalam alur onboarding.
class _NextStepCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  const _NextStepCard({required this.icon, required this.title, required this.subtitle, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(BK.r16),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(color: BK.line),
          ),
          child: Row(children: [
            Icon(icon, size: 22, color: BK.accent),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 2),
                Text(subtitle, style: BKText.hintN.copyWith(height: 1.35)),
              ]),
            ),
            const Icon(Icons.arrow_forward_ios, size: 15, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}

class _TaskCard extends StatelessWidget {
  final OnboardingTask task;
  final VoidCallback onTap;
  const _TaskCard({required this.task, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final done = task.completed;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: Ink(
          decoration: BoxDecoration(
            color: done ? BK.liveSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: done ? BK.live.withValues(alpha: .35) : BK.line),
            boxShadow: done
                ? null
                : [BoxShadow(color: Colors.black.withValues(alpha: .03), blurRadius: 8, offset: const Offset(0, 3))],
          ),
          child: Padding(
            padding: const EdgeInsets.all(13),
            child: Row(children: [
              // Tile ikon: hijau + centang bila selesai, aksen + ikon langkah bila belum.
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: done ? BK.live : BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Icon(done ? Icons.check_rounded : _stepIcon(task.id),
                    color: done ? Colors.white : BK.accent, size: 22),
              ),
              const SizedBox(width: 13),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(task.name,
                      style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: done ? BK.ink2 : BK.ink)),
                  const SizedBox(height: 2),
                  Text(task.description,
                      style: BKText.hintN.copyWith(height: 1.35)),
                ]),
              ),
              const SizedBox(width: 8),
              // Trailing: pensil "ubah" (selesai) atau chevron (belum).
              Icon(done ? Icons.edit_outlined : Icons.chevron_right_rounded,
                  size: done ? 16 : 22, color: BK.ink3),
            ]),
          ),
        ),
      ),
    );
  }
}

// --- Models ---

class OnboardingProgress {
  final List<OnboardingTask> tasks;
  final bool isPublished;
  final bool canPublish;

  const OnboardingProgress({this.tasks = const [], this.isPublished = false, this.canPublish = false});

  /// Backend (tenant.TenantOnboardingSummary) mengirim `steps` + is_published +
  /// can_publish.
  factory OnboardingProgress.fromJson(Map json) {
    final raw = json['steps'] is List ? json['steps'] as List : const [];
    return OnboardingProgress(
      tasks: raw.whereType<Map>().map((e) => OnboardingTask.fromJson(Map<String, dynamic>.from(e))).toList(),
      isPublished: json['is_published'] == true,
      canPublish: json['can_publish'] == true,
    );
  }
}

class OnboardingTask {
  final String id;
  final String name;
  final String description;
  final bool completed;
  final bool required;

  const OnboardingTask({
    required this.id,
    required this.name,
    required this.description,
    this.completed = false,
    this.required = true,
  });

  /// Backend TenantOnboardingStep: {id, label, description, href, complete, required}.
  factory OnboardingTask.fromJson(Map<String, dynamic> j) {
    return OnboardingTask(
      id: '${j['id'] ?? ''}',
      name: '${j['label'] ?? ''}',
      description: '${j['description'] ?? ''}',
      completed: j['complete'] == true,
      required: j['required'] != false,
    );
  }
}

// --- Controller ---

class OnboardingProgressController extends ChangeNotifier {
  final SettingsRepository _repo;
  AsyncValue<OnboardingProgress> state = const AsyncValue.loading();
  bool busy = false;

  // Kesiapan tayang "Makan di tempat" (khusus tenant kasir/F&B). Null = belum
  // dimuat. {published, ready, blocking[], warnings[]}.
  bool fnbPublished = false;
  bool fnbReady = false;
  List<String> fnbBlocking = const [];
  List<String> fnbWarnings = const [];
  bool fnbLoaded = false;

  OnboardingProgressController(this._repo) {
    load();
  }

  Future<void> load() async {
    state = const AsyncValue.loading();
    notifyListeners();
    try {
      final res = await _repo.getOnboardingProgress();
      state = AsyncValue.data(OnboardingProgress.fromJson(res));
    } catch (e) {
      state = AsyncValue.error(e.toString());
    }
    notifyListeners();
    // Selalu segarkan kesiapan Makan di tempat bareng reload (mis. setelah user
    // menambah menu). Fire-and-forget; card menunggu fnbLoaded.
    loadFnbReadiness();
  }

  /// Muat kesiapan tayang dine-in (hanya relevan untuk tenant kasir/F&B).
  Future<void> loadFnbReadiness() async {
    try {
      final r = await _repo.dineInReadiness();
      fnbPublished = r['published'] == true;
      fnbReady = r['ready'] == true;
      fnbBlocking = (r['blocking'] as List?)?.map((e) => '$e').toList() ?? const [];
      fnbWarnings = (r['warnings'] as List?)?.map((e) => '$e').toList() ?? const [];
      fnbLoaded = true;
      notifyListeners();
    } catch (_) {}
  }

  /// Tayang/sembunyikan di "Makan di tempat". Null bila sukses, pesan error bila gagal.
  Future<String?> toggleFnbPublished(bool value) async {
    busy = true;
    notifyListeners();
    String? err;
    try {
      await _repo.setFnbPublished(value);
      await loadFnbReadiness();
    } on ApiException catch (e) {
      err = e.message;
    } catch (e) {
      err = '$e';
    }
    busy = false;
    notifyListeners();
    return err;
  }

  /// Terbitkan. Mengembalikan null bila sukses, atau pesan error (mis. setup
  /// belum lengkap) bila gagal.
  Future<String?> publish() async {
    busy = true;
    notifyListeners();
    String? err;
    try {
      await _repo.publishTenant();
      await _reloadSilently();
    } on ApiException catch (e) {
      err = e.message;
    } catch (e) {
      err = '$e';
    }
    busy = false;
    notifyListeners();
    return err;
  }

  Future<String?> unpublish() async {
    busy = true;
    notifyListeners();
    String? err;
    try {
      await _repo.unpublishTenant();
      await _reloadSilently();
    } on ApiException catch (e) {
      err = e.message;
    } catch (e) {
      err = '$e';
    }
    busy = false;
    notifyListeners();
    return err;
  }

  Future<void> _reloadSilently() async {
    try {
      final res = await _repo.getOnboardingProgress();
      state = AsyncValue.data(OnboardingProgress.fromJson(res));
    } catch (_) {}
  }
}
