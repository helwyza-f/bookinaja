import 'package:flutter/material.dart';
import '../theme.dart';

/// Baris stepper penyiapan self-order (Diterima → Disiapkan → Siap), read-only.
/// Dipakai bersama oleh detail kasir & detail customer agar konsisten.
class FulfillmentStepperRow extends StatelessWidget {
  const FulfillmentStepperRow({
    super.key,
    required this.status,
    this.accent = BK.accent,
  });

  /// placed | preparing | ready.
  final String status;
  final Color accent;

  static const steps = [
    ('placed', 'Diterima'),
    ('preparing', 'Disiapkan'),
    ('ready', 'Siap'),
  ];

  static int indexOf(String status) =>
      steps.indexWhere((s) => s.$1 == status).clamp(0, steps.length - 1);

  @override
  Widget build(BuildContext context) {
    final idx = indexOf(status);
    return Row(
      children: [
        for (int i = 0; i < steps.length; i++) ...[
          if (i > 0)
            Expanded(
              child: Container(height: 2, color: i <= idx ? accent : BK.line),
            ),
          Column(
            children: [
              Container(
                width: 22,
                height: 22,
                decoration: BoxDecoration(
                  color: i <= idx ? accent : BK.card,
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: i <= idx ? accent : BK.line,
                    width: 2,
                  ),
                ),
                child: i < idx
                    ? const Icon(Icons.check, size: 13, color: Colors.white)
                    : (i == idx
                          ? const Center(
                              child: Icon(
                                Icons.circle,
                                size: 8,
                                color: Colors.white,
                              ),
                            )
                          : null),
              ),
              const SizedBox(height: 4),
              Text(
                steps[i].$2,
                style: TextStyle(
                  fontSize: 10.5,
                  fontWeight: i == idx ? FontWeight.w800 : FontWeight.w500,
                  color: i <= idx ? BK.ink : BK.ink3,
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }
}
