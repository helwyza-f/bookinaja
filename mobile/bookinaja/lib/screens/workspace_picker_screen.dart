import '../app_policy.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/subscription_view.dart';
import '../theme.dart';
import '../models/workspace.dart';
import '../state/auth_controller.dart';
import '../state/cash_controller.dart';
import 'create_workspace_screen.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../api/api_client.dart';

/// Langkah 2: pilih workspace setelah login account.
class WorkspacePickerScreen extends StatefulWidget {
  const WorkspacePickerScreen({super.key});
  @override
  State<WorkspacePickerScreen> createState() => _WorkspacePickerScreenState();
}

class _WorkspacePickerScreenState extends State<WorkspacePickerScreen> {
  // Cegah auto-buka form berulang saat daftar kosong (rebuild).
  bool _autoOpenedEmpty = false;

  // Slug workspace yang sedang dimasuki - kartunya menampilkan spinner & kartu
  // lain dinonaktifkan sampai transisi selesai.
  String? _entering;

  /// Masuk workspace MULUS (opsi C): resolve app_mode + setelan kas SEBELUM
  /// transisi, jadi mendarat langsung di dashboard yang benar - tanpa splash.
  Future<void> _enter(Workspace w) async {
    if (_entering != null) return;
    setState(() => _entering = w.slug);
    final auth = context.read<AuthController>();
    final cash = context.read<CashController>();
    try {
      await auth.enterWorkspace(w, onReady: () async {
        cash.bindTenant(w.slug);
        await cash.ensureLoaded(force: true);
      });
      // Sukses → _AuthGate berpindah ke HomeShell; layar ini dilepas.
    } catch (_) {
      if (mounted) setState(() => _entering = null);
    }
  }

  /// Buka form buat workspace. Saat berhasil, AuthController meng-set workspace
  /// aktif → root beralih ke dashboard sendiri, jadi cukup reload daftar di sini.
  Future<void> _openCreate() async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const CreateWorkspaceScreen()),
    );
    if (mounted) context.read<AuthController>().loadWorkspaces();
  }

  bool _isOwner(Workspace w) => w.role.trim().isEmpty || w.role.trim().toLowerCase() == 'owner';

  /// Arsipkan workspace tak terpakai/dobel: konfirmasi ketik nama. Data tetap
  /// tersimpan; hilang dari daftar & halaman publik offline (paritas web).
  Future<void> _archive(Workspace w) async {
    final expected = w.name.trim().isNotEmpty ? w.name.trim() : w.slug;
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _ArchiveDialog(expected: expected),
    );
    if (ok != true || !mounted) return;
    try {
      await context.read<AuthController>().archiveWorkspace(w, expected);
      if (mounted) BkToast.success(context, '$expected diarsipkan');
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mengarsipkan', subtitle: e.message);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mengarsipkan', subtitle: '$e');
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      // Selalu segarkan (diam-diam bila sudah ada cache) - status langganan
      // bisa berubah dari luar app (mis. diset Lifetime oleh admin platform).
      final auth = context.read<AuthController>();
      auth.loadWorkspaces(silent: auth.workspaces.hasData);
    });
  }

  Future<void> _confirmLogout() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: BK.card,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
        title: const Text('Keluar akun?', style: BKText.t17),
        content: const Text('Kamu akan kembali ke halaman login.', style: BKText.bodyN),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal', style: TextStyle(color: BK.ink2))),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Keluar'),
          ),
        ],
      ),
    );
    if (ok == true && mounted) context.read<AuthController>().logout();
  }

  /// Hapus akun tanpa bisnis (syarat toko aplikasi): ketik email untuk konfirmasi.
  Future<void> _confirmDelete() async {
    final auth = context.read<AuthController>();
    final email = auth.account?.email ?? '';
    final ctrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          backgroundColor: BK.card,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
          title: Text('Hapus akun?', style: BKText.t17.copyWith(color: BK.crit)),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Akun dan data loginmu dihapus permanen dan tidak bisa dikembalikan.', style: BKText.bodyN),
            const SizedBox(height: 12),
            Text('Ketik $email untuk konfirmasi:', style: BKText.bodySmN.copyWith(color: BK.ink2)),
            const SizedBox(height: 8),
            TextField(
              controller: ctrl,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              onChanged: (_) => setD(() {}),
              decoration: InputDecoration(hintText: email, isDense: true),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal', style: TextStyle(color: BK.ink2))),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.crit),
              onPressed: ctrl.text.trim().toLowerCase() == email.trim().toLowerCase() && email.isNotEmpty
                  ? () => Navigator.pop(ctx, true)
                  : null,
              child: const Text('Hapus permanen'),
            ),
          ],
        ),
      ),
    );
    final typed = ctrl.text.trim();
    ctrl.dispose();
    if (ok != true || !mounted) return;
    try {
      await auth.deleteAccountWithoutWorkspace(typed);
      if (mounted) BkToast.success(context, 'Akun dihapus');
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menghapus akun', subtitle: e.message);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menghapus akun', subtitle: '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final name = auth.account?.name.trim().isNotEmpty == true ? auth.account!.name.trim() : 'Admin';
    final email = auth.account?.email ?? '';

    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _Header(name: name, email: email, onLogout: _confirmLogout),
          Expanded(
            child: auth.workspaces.when(
              loading: () => const LoadingList(),
              error: (e) => StateView(
                mascot: MascotPose.error,
                icon: Icons.wifi_off_rounded,
                color: BK.crit,
                title: 'Gagal memuat workspace',
                hint: '$e',
                action: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: () => context.read<AuthController>().loadWorkspaces(),
                  child: const Text('Coba lagi'),
                ),
              ),
              data: (list) {
                if (list.isEmpty) {
                  // Kosong → langsung tuntun buat workspace pertama (sekali,
                  // saat frame pertama), sambil tetap sediakan tombolnya.
                  if (AppPolicy.inAppBusinessSignup && !_autoOpenedEmpty) {
                    _autoOpenedEmpty = true;
                    WidgetsBinding.instance.addPostFrameCallback((_) => _openCreate());
                  }
                  return _EmptyState(
                    onCreate: AppPolicy.inAppBusinessSignup ? _openCreate : null,
                    onDelete: _confirmDelete,
                  );
                }
                return ListView(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(left: 4, bottom: 12),
                      child: Text(
                        '${list.length} WORKSPACE',
                        style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.2),
                      ),
                    ),
                    for (final w in list) ...[
                      _WorkspaceCard(
                        w,
                        busy: _entering == w.slug,
                        disabled: _entering != null && _entering != w.slug,
                        onTap: () => _enter(w),
                        onArchive: _isOwner(w) ? () => _archive(w) : null,
                      ),
                      const SizedBox(height: 12),
                    ],
                    const SizedBox(height: 4),
                    if (AppPolicy.inAppBusinessSignup) _AddWorkspaceTile(onTap: _openCreate),
                  ],
                );
              },
            ),
          ),
        ]),
      ),
    );
  }
}

/// Header sambutan - avatar inisial, nama, email, dan tombol keluar.
class _Header extends StatelessWidget {
  final String name;
  final String email;
  final VoidCallback onLogout;
  const _Header({required this.name, required this.email, required this.onLogout});

  @override
  Widget build(BuildContext context) {
    final initial = name.isNotEmpty ? name[0].toUpperCase() : 'A';
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 18, 16, 18),
      child: Row(children: [
        Container(
          width: 52,
          height: 52,
          decoration: BoxDecoration(
            gradient: const LinearGradient(colors: [BK.accent, BK.accentGradTop], begin: Alignment.topLeft, end: Alignment.bottomRight),
            borderRadius: BorderRadius.circular(BK.r16),
            boxShadow: [BoxShadow(color: BK.accent.withValues(alpha: .28), blurRadius: 16, offset: const Offset(0, 6))],
          ),
          child: Center(child: Text(initial, style: BKText.h1.copyWith(color: Colors.white))),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Halo, $name 👋', maxLines: 1, overflow: TextOverflow.ellipsis,
                style: BKText.t20),
            const SizedBox(height: 2),
            Text(email.isNotEmpty ? email : 'Pilih workspace untuk mulai',
                maxLines: 1, overflow: TextOverflow.ellipsis,
                style: BKText.bodySmN),
          ]),
        ),
        const SizedBox(width: 6),
        IconButton(
          onPressed: onLogout,
          tooltip: 'Keluar',
          style: IconButton.styleFrom(backgroundColor: BK.card, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm), side: const BorderSide(color: BK.line))),
          icon: const Icon(Icons.logout_rounded, size: 20, color: BK.ink2),
        ),
      ]),
    );
  }
}

/// Kartu tambah workspace - CTA bergaya dashed di bawah daftar.
class _AddWorkspaceTile extends StatelessWidget {
  final VoidCallback onTap;
  const _AddWorkspaceTile({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: onTap,
      child: DottedBorder(
        color: BK.accent.withValues(alpha: .5),
        radius: BK.radius,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 14),
          child: Row(children: [
            Container(
              width: 40, height: 40,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: const Icon(Icons.add_rounded, color: BK.accent, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text('Tambah workspace baru',
                  style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Empty state - belum punya workspace sama sekali.
class _EmptyState extends StatelessWidget {
  final VoidCallback? onCreate;
  final VoidCallback onDelete;
  const _EmptyState({required this.onCreate, required this.onDelete});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Container(
            width: 84, height: 84,
            decoration: BoxDecoration(
              gradient: LinearGradient(colors: [BK.accentSoft, BK.accentSoft.withValues(alpha: .4)]),
              borderRadius: BorderRadius.circular(BK.rLg),
            ),
            child: const Icon(Icons.storefront_rounded, color: BK.accent, size: 40),
          ),
          const SizedBox(height: 20),
          Text(onCreate != null ? 'Mulai bisnis pertamamu' : 'Belum ada bisnis di akun ini', textAlign: TextAlign.center,
              style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: BK.ink)),
          const SizedBox(height: 8),
          Text(onCreate != null ? 'Buat workspace untuk mengelola booking, jadwal, dan pembayaran dari satu tempat.' : AppPolicy.businessSignupHint,
              textAlign: TextAlign.center, style: BKText.bodyN.copyWith(color: BK.ink3, height: 1.4)),
          if (onCreate != null) const SizedBox(height: 24),
          if (onCreate != null) SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(vertical: 15),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
              ),
              onPressed: onCreate,
              icon: const Icon(Icons.add_rounded, size: 20),
              label: Text('Buat workspace', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
            ),
          ),
          if (onCreate == null && AppPolicy.webSignupLink) ...[
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  padding: const EdgeInsets.symmetric(vertical: 15),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                ),
                onPressed: AppPolicy.openWebSignup,
                icon: const Icon(Icons.open_in_new_rounded, size: 18),
                label: Text('Daftarkan bisnis di website', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
              ),
            ),
          ],
          const SizedBox(height: 18),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: BK.crit),
            onPressed: onDelete,
            child: const Text('Hapus akun', style: TextStyle(fontWeight: FontWeight.w700)),
          ),
        ]),
      ),
    );
  }
}

class _WorkspaceCard extends StatelessWidget {
  final Workspace w;
  final VoidCallback onTap;
  final VoidCallback? onArchive;
  final bool busy;
  final bool disabled;
  const _WorkspaceCard(this.w, {required this.onTap, this.onArchive, this.busy = false, this.disabled = false});

  @override
  Widget build(BuildContext context) {
    return Opacity(
      opacity: disabled ? 0.5 : 1,
      child: Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: (busy || disabled) ? null : onTap,
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: busy ? BK.accent : BK.line),
            boxShadow: [BoxShadow(color: BK.ink.withValues(alpha: .04), blurRadius: 14, offset: const Offset(0, 6))],
          ),
          child: Row(children: [
            Container(
              width: 52, height: 52,
              decoration: BoxDecoration(
                gradient: const LinearGradient(colors: [BK.accent, BK.accentGradTop], begin: Alignment.topLeft, end: Alignment.bottomRight),
                borderRadius: BorderRadius.circular(BK.r16),
              ),
              child: Center(child: Text(w.name.isNotEmpty ? w.name[0].toUpperCase() : 'W',
                  style: BKText.t20.copyWith(color: Colors.white))),
            ),
            const SizedBox(width: 13),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(w.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: BKText.h3),
                const SizedBox(height: 7),
                Wrap(spacing: 8, runSpacing: 5, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  _rolePill,
                  _subPill,
                ]),
              ]),
            ),
            if (onArchive != null && !busy)
              PopupMenuButton<String>(
                tooltip: 'Opsi workspace',
                enabled: !disabled,
                color: BK.card,
                icon: const Icon(Icons.more_vert_rounded, size: 20, color: BK.ink3),
                onSelected: (_) => onArchive!(),
                itemBuilder: (_) => [
                  PopupMenuItem(
                    value: 'archive',
                    child: Row(children: [
                      const Icon(Icons.archive_outlined, size: 18, color: BK.crit),
                      const SizedBox(width: 10),
                      Text('Arsipkan workspace', style: BKText.bodyN.copyWith(color: BK.crit)),
                    ]),
                  ),
                ],
              )
            else
              const SizedBox(width: 6),
            Container(
              width: 30, height: 30,
              decoration: BoxDecoration(color: busy ? BK.accentSoft : BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
              child: busy
                  ? const Padding(
                      padding: EdgeInsets.all(7),
                      child: CircularProgressIndicator(strokeWidth: 2, color: BK.accent),
                    )
                  : const Icon(Icons.arrow_forward_ios_rounded, size: 14, color: BK.ink3),
            ),
          ]),
        ),
      ),
      ),
    );
  }

  /// Peran anggota di workspace, huruf kapital rapi (Owner / Staff / …).
  Widget get _rolePill {
    final r = w.role.trim();
    if (r.isEmpty) return const SizedBox.shrink();
    final label = r[0].toUpperCase() + r.substring(1).toLowerCase();
    final owner = r.toLowerCase() == 'owner';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r20)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(owner ? Icons.verified_user_outlined : Icons.badge_outlined, size: 12, color: BK.ink3),
        const SizedBox(width: 5),
        Text(label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
      ]),
    );
  }

  /// Badge langganan ringkas (Aktif / Trial / Berakhir / Dibatasi / Terkunci),
  /// warna naik bertingkat sesuai fase grace.
  Widget get _subPill {
    final v = w.subView;
    final color = switch (v.tone) {
      SubTone.active => BK.live,
      SubTone.lifetime => BK.gold,
      SubTone.trial => BK.accent,
      SubTone.soft => BK.pend,
      SubTone.friction => BK.friction,
      SubTone.locked => BK.crit,
      SubTone.unknown => BK.ink3,
    };
    final lifetime = v.tone == SubTone.lifetime;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: lifetime ? BK.goldSoft : color.withValues(alpha: 0.13),
        borderRadius: BorderRadius.circular(BK.r20),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (lifetime) ...[
          Icon(Icons.all_inclusive, size: 12, color: color),
          const SizedBox(width: 4),
        ],
        Text(v.pill, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: color)),
      ]),
    );
  }
}

/// Border putus-putus ringan untuk kartu "tambah" (tanpa dependensi eksternal).
class DottedBorder extends StatelessWidget {
  final Widget child;
  final Color color;
  final double radius;
  const DottedBorder({super.key, required this.child, required this.color, this.radius = 12});

  @override
  Widget build(BuildContext context) {
    return CustomPaint(
      painter: _DashedRectPainter(color: color, radius: radius),
      child: child,
    );
  }
}

class _DashedRectPainter extends CustomPainter {
  final Color color;
  final double radius;
  _DashedRectPainter({required this.color, required this.radius});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.5
      ..style = PaintingStyle.stroke;
    final rrect = RRect.fromRectAndRadius(Offset.zero & size, Radius.circular(radius));
    final path = Path()..addRRect(rrect);
    const dash = 6.0, gap = 5.0;
    for (final metric in path.computeMetrics()) {
      double d = 0;
      while (d < metric.length) {
        final seg = metric.extractPath(d, (d + dash).clamp(0, metric.length));
        canvas.drawPath(seg, paint);
        d += dash + gap;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DashedRectPainter old) => old.color != color || old.radius != radius;
}

/// Konfirmasi arsip: ketik ulang nama workspace.
class _ArchiveDialog extends StatefulWidget {
  final String expected;
  const _ArchiveDialog({required this.expected});
  @override
  State<_ArchiveDialog> createState() => _ArchiveDialogState();
}

class _ArchiveDialogState extends State<_ArchiveDialog> {
  final _c = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  bool get _match => _c.text.trim().toLowerCase() == widget.expected.toLowerCase();

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: BK.card,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.radius)),
      title: const Text('Arsipkan workspace?', style: BKText.t17),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(
          '${widget.expected} akan hilang dari daftar workspace dan halaman publiknya offline. '
          'Data booking & transaksi tetap tersimpan, hubungi admin Bookinaja bila ingin memulihkannya.',
          style: BKText.bodyN.copyWith(height: 1.4),
        ),
        const SizedBox(height: 14),
        Text('Ketik "${widget.expected}" untuk konfirmasi', style: BKText.smallN.copyWith(color: BK.ink2)),
        const SizedBox(height: 6),
        TextField(
          controller: _c,
          autofocus: true,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            isDense: true,
            hintText: widget.expected,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10)),
          ),
        ),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Batal', style: TextStyle(color: BK.ink2))),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.crit),
          onPressed: _match ? () => Navigator.pop(context, true) : null,
          child: const Text('Arsipkan'),
        ),
      ],
    );
  }
}
