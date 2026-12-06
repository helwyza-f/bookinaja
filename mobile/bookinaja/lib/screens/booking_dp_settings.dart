import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../ui/toast.dart';
import '../repositories/settings_repository.dart';
import '../state/async_value.dart';
import '../ui/mascot.dart';

/// Pengaturan DP (Down Payment) global untuk booking - persentase atau nominal
/// yang wajib dibayar customer saat booking. Hanya tampil saat booking aktif.
class BookingDpSettingsScreen extends StatelessWidget {
  const BookingDpSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => BookingDpSettingsController(ctx.read<SettingsRepository>()),
      child: const _View(),
    );
  }
}

class _View extends StatelessWidget {
  const _View();

  @override
  Widget build(BuildContext context) {
    final c = context.watch<BookingDpSettingsController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Kebijakan pembayaran', style: BKText.title),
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
        data: (policy) => _form(context, c, policy),
      ),
      bottomNavigationBar: c.state.hasData
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 15)),
                  onPressed: c.saving
                      ? null
                      : () async {
                          final ok = await c.save();
                          if (!context.mounted) return;
                          if (ok) {
                            BkToast.success(context, 'Kebijakan DP disimpan');
                          } else {
                            BkToast.error(context, c.error ?? 'Gagal menyimpan');
                          }
                        },
                  child: c.saving
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            )
          : null,
    );
  }

  Widget _form(BuildContext context, BookingDpSettingsController c, BookingDpPolicy p) {
    // Kebijakan diturunkan dari knob dp_enabled + dp_percentage jadi 3 mode:
    //   full    = dpEnabled & 100%   → bayar penuh di depan
    //   partial = dpEnabled & <100%  → DP dulu (X%)
    //   none    = !dpEnabled         → bayar nanti / di tempat
    final mode = !p.dpEnabled
        ? 'none'
        : (p.dpPercentage >= 100 ? 'full' : 'partial');

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
      children: [
        Text('Kapan & berapa customer bayar saat booking.',
            style: BKText.captionN.copyWith(height: 1.4)),
        const SizedBox(height: 14),

        _modeCard(
          on: mode == 'full',
          title: 'Bayar penuh di depan',
          desc: 'Customer wajib bayar 100% sebelum booking aktif.',
          onTap: () => c.edit(p.copyWith(dpEnabled: true, dpPercentage: 100)),
        ),
        const SizedBox(height: 10),
        _modeCard(
          on: mode == 'partial',
          title: 'DP dulu',
          desc: 'Customer bayar sebagian di depan, sisanya dilunasi kemudian.',
          onTap: () => c.edit(p.copyWith(
            dpEnabled: true,
            dpPercentage:
                (p.dpPercentage > 0 && p.dpPercentage < 100) ? p.dpPercentage : 40,
          )),
        ),
        const SizedBox(height: 10),
        _modeCard(
          on: mode == 'none',
          title: 'Bayar nanti',
          desc: 'Tanpa uang muka. Booking langsung terkonfirmasi, bayar saat datang.',
          onTap: () => c.edit(p.copyWith(dpEnabled: false)),
        ),

        // Persentase DP - hanya saat mode "DP dulu".
        if (mode == 'partial') ...[
          const SizedBox(height: 16),
          BKCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('PERSENTASE DP', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: TextEditingController(text: p.dpPercentage == 0 ? '' : p.dpPercentage.toStringAsFixed(0)),
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(
                          hintText: '0-100',
                          hintStyle: const TextStyle(color: BK.ink3),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10)),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                        ),
                        onChanged: (v) {
                          final val = double.tryParse(v) ?? 0;
                          c.edit(p.copyWith(dpPercentage: val.clamp(0, 100)));
                        },
                      ),
                    ),
                    const SizedBox(width: 12),
                    Text('%', style: BKText.title.copyWith(fontWeight: FontWeight.w700)),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'Customer bayar ${p.dpPercentage.toStringAsFixed(0)}% dari harga booking sebagai DP, sisanya dilunasi kemudian.',
                  style: BKText.hintN.copyWith(height: 1.4),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 16),

        // Info card
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
          child: Row(children: [
            Icon(Icons.info_outline, size: 16, color: BK.accent),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                'Kebijakan ini berlaku untuk semua resource. Aturan khusus per resource bisa diatur lewat web (Kebijakan pembayaran → Atur per resource).',
                style: BKText.captionN.copyWith(color: BK.ink2, height: 1.4),
              ),
            ),
          ]),
        ),
      ],
    );
  }

  Widget _modeCard({
    required bool on,
    required String title,
    required String desc,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.rSm),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: on ? BK.accent.withValues(alpha: 0.06) : BK.card,
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(
            color: on ? BK.accent.withValues(alpha: 0.6) : BK.line,
          ),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(on ? Icons.radio_button_checked : Icons.radio_button_off,
              size: 20, color: on ? BK.accent : BK.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title,
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 3),
              Text(desc, style: BKText.captionN.copyWith(height: 1.4)),
            ]),
          ),
        ]),
      ),
    );
  }

}

// --- Controller ---

/// Global DP policy dari backend (/deposit-settings).
/// dp_enabled: true jika DP wajib, false = nonaktif.
/// dp_percentage: % dari harga resource yang harus dibayar sebagai DP.
class BookingDpPolicy {
  final bool dpEnabled;
  final double dpPercentage; // 0-100
  final List<ResourceDpOverride> resourceConfigs;

  const BookingDpPolicy({
    this.dpEnabled = false,
    this.dpPercentage = 0,
    this.resourceConfigs = const [],
  });

  BookingDpPolicy copyWith({bool? dpEnabled, double? dpPercentage, List<ResourceDpOverride>? resourceConfigs}) {
    return BookingDpPolicy(
      dpEnabled: dpEnabled ?? this.dpEnabled,
      dpPercentage: dpPercentage ?? this.dpPercentage,
      resourceConfigs: resourceConfigs ?? this.resourceConfigs,
    );
  }

  factory BookingDpPolicy.fromJson(Map json) {
    final configs = (json['resource_configs'] is List)
        ? (json['resource_configs'] as List).whereType<Map>().map((e) => ResourceDpOverride.fromJson(Map<String, dynamic>.from(e))).toList()
        : <ResourceDpOverride>[];
    return BookingDpPolicy(
      dpEnabled: json['dp_enabled'] == true,
      dpPercentage: (json['dp_percentage'] is num) ? (json['dp_percentage'] as num).toDouble() : 0,
      resourceConfigs: configs,
    );
  }

  Map toJson() => {
        'dp_enabled': dpEnabled,
        'dp_percentage': dpPercentage,
        'resource_configs': resourceConfigs.map((e) => e.toJson()).toList(),
      };
}

/// Per-resource DP override (optional).
class ResourceDpOverride {
  final String resourceId;
  final bool overrideDp;
  final bool dpEnabled;
  final double dpPercentage;

  const ResourceDpOverride({
    required this.resourceId,
    this.overrideDp = false,
    this.dpEnabled = false,
    this.dpPercentage = 0,
  });

  factory ResourceDpOverride.fromJson(Map<String, dynamic> json) {
    return ResourceDpOverride(
      resourceId: '${json['resource_id'] ?? ''}',
      overrideDp: json['override_dp'] == true,
      dpEnabled: json['dp_enabled'] == true,
      dpPercentage: (json['dp_percentage'] is num) ? (json['dp_percentage'] as num).toDouble() : 0,
    );
  }

  Map toJson() => {
        'resource_id': resourceId,
        'override_dp': overrideDp,
        'dp_enabled': dpEnabled,
        'dp_percentage': dpPercentage,
      };
}

class BookingDpSettingsController extends ChangeNotifier {
  final SettingsRepository _repo;
  AsyncValue<BookingDpPolicy> state = const AsyncValue.loading();
  BookingDpPolicy _policy = const BookingDpPolicy(dpEnabled: false, dpPercentage: 0);
  bool saving = false;
  String? error;

  BookingDpSettingsController(this._repo) {
    load();
  }

  Future<void> load() async {
    state = const AsyncValue.loading();
    notifyListeners();
    try {
      final data = await _repo.getBookingDpPolicy();
      _policy = BookingDpPolicy.fromJson(data is Map ? data : {});
      state = AsyncValue.data(_policy);
    } catch (e) {
      state = AsyncValue.error(e.toString());
    }
    notifyListeners();
  }

  void edit(BookingDpPolicy policy) {
    _policy = policy;
    state = AsyncValue.data(policy);
    notifyListeners();
  }

  Future<bool> save() async {
    saving = true;
    error = null;
    notifyListeners();
    try {
      final json = Map<String, dynamic>.from(_policy.toJson());
      await _repo.saveBookingDpPolicy(json);
      saving = false;
      notifyListeners();
      return true;
    } catch (e) {
      error = '$e';
      saving = false;
      notifyListeners();
      return false;
    }
  }
}

// --- UI Components (reuse dari existing) ---

class LoadingList extends StatelessWidget {
  const LoadingList({super.key});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        for (int i = 0; i < 3; i++) ...[
          const BKSkeleton(height: 100, radius: 12),
          const SizedBox(height: 10),
        ]
      ],
    );
  }
}
