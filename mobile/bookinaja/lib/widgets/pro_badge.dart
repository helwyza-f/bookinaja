import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../state/auth_controller.dart';
import '../theme.dart';

/// Badge kecil "PRO" untuk menu fitur berbayar yang belum aktif di plan tenant.
class ProBadge extends StatelessWidget {
  const ProBadge({super.key});
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(
        color: BK.accentSoft,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        'PRO',
        style: BKText.hintN.copyWith(
          color: BK.accent,
          fontWeight: FontWeight.w800,
          fontSize: 10,
          letterSpacing: 0.5,
        ),
      ),
    );
  }
}

/// true bila tenant BELUM punya satu pun dari [features] (perlu upgrade).
/// Kosong = tidak terkunci. Penegakan asli tetap 403 server; ini hanya UI.
bool featureLocked(BuildContext context, List<String> features) {
  if (features.isEmpty) return false;
  final auth = context.read<AuthController>();
  return !features.any(auth.hasFeature);
}
