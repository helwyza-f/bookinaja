import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';

/// Editor Syarat Layanan & Kebijakan Privasi tenant. Keduanya OPSIONAL —
/// dibiarkan kosong → halaman publik tenant fallback ke kebijakan platform
/// Bookinaja (tak 404). Teks bebas; ditampilkan apa adanya (paragraf per baris)
/// di `/t/<slug>/terms` dan `/privacy`. Disimpan via endpoint khusus PUT /admin/legal
/// (bukan profil penuh) sehingga tak menyentuh field lain.
class LegalSettingsScreen extends StatefulWidget {
  const LegalSettingsScreen({super.key});

  @override
  State<LegalSettingsScreen> createState() => _LegalSettingsScreenState();
}

class _LegalSettingsScreenState extends State<LegalSettingsScreen> {
  final _terms = TextEditingController();
  final _privacy = TextEditingController();
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _terms.dispose();
    _privacy.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await context.read<SettingsRepository>().getProfile();
      if (!mounted) return;
      setState(() {
        _terms.text = '${p['terms_content'] ?? ''}';
        _privacy.text = '${p['privacy_content'] ?? ''}';
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$e'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await context.read<SettingsRepository>().saveLegal(
            terms: _terms.text.trim(),
            privacy: _privacy.text.trim(),
          );
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.success(context, 'Syarat & privasi disimpan');
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan',
          subtitle: '$e'.replaceFirst('Exception: ', ''));
    }
  }

  @override
  Widget build(BuildContext context) {
    return AdaptivePage(
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          scrolledUnderElevation: 0,
          title: const Text('Syarat & Privasi', style: BKText.title),
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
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
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                    children: [
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: BK.accentSoft,
                          borderRadius: BorderRadius.circular(BK.rSm),
                        ),
                        child: Row(children: [
                          const Icon(Icons.info_outline_rounded,
                              size: 18, color: BK.accent),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              'Opsional. Bila dikosongkan, halaman publik mengikuti '
                              'Syarat & Privasi platform Bookinaja.',
                              style: BKText.smallN.copyWith(color: BK.ink2),
                            ),
                          ),
                        ]),
                      ),
                      const SizedBox(height: 22),
                      _label('SYARAT LAYANAN'),
                      const SizedBox(height: 8),
                      _multiline(
                        _terms,
                        hint: 'Tulis syarat layananmu di sini…\n\nSatu baris = satu paragraf.',
                      ),
                      const SizedBox(height: 24),
                      _label('KEBIJAKAN PRIVASI'),
                      const SizedBox(height: 8),
                      _multiline(
                        _privacy,
                        hint: 'Tulis kebijakan privasimu di sini…',
                      ),
                    ],
                  ),
        bottomNavigationBar: (_loading || _error != null)
            ? null
            : SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                    onPressed: _saving ? null : _save,
                    child: _saving
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                                strokeWidth: 2, color: Colors.white))
                        : const Text('Simpan',
                            style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
              ),
      ),
    );
  }

  Widget _label(String t) => Text(t,
      style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1));

  Widget _multiline(TextEditingController c, {required String hint}) => TextField(
        controller: c,
        enabled: !_saving,
        maxLines: 10,
        minLines: 6,
        textCapitalization: TextCapitalization.sentences,
        style: BKText.bodyN,
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
          filled: true,
          fillColor: BK.card,
          contentPadding: const EdgeInsets.all(14),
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
            borderSide: const BorderSide(color: BK.accent, width: 1.5),
          ),
        ),
      );
}
