import 'package:flutter/material.dart';

import '../app_policy.dart';
import '../theme.dart';

/// Kartu info netral (tanpa link/harga) pengganti katalog paket & checkout
/// saat [AppPolicy.inAppSubscriptionPurchase] mati - sama di Android & iOS.
class WebManagedNote extends StatelessWidget {
  final String text;
  const WebManagedNote({
    super.key,
    this.text = AppPolicy.subscriptionManagedHint,
  });

  @override
  Widget build(BuildContext context) {
    return BKCard(
      color: BK.accentSoft,
      border: BK.accentSoft,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.info_outline, color: BK.accent, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.45),
            ),
          ),
        ],
      ),
    );
  }
}
