import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../models/customer.dart';
import '../state/customers_controller.dart';
import '../state/auth_controller.dart';
import '../models/permissions.dart';
import '../widgets/adaptive_page.dart';
import 'customer_detail.dart';
import 'customer_form.dart';
import '../ui/toast.dart';

class CustomersScreen extends StatefulWidget {
  const CustomersScreen({super.key});
  @override
  State<CustomersScreen> createState() => _CustomersScreenState();
}

class _CustomersScreenState extends State<CustomersScreen> {
  late final TextEditingController _search;

  @override
  void initState() {
    super.initState();
    final c = context.read<CustomersController>();
    _search = TextEditingController(text: c.query);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!c.state.hasData) c.load();
    });
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _addCustomer(BuildContext context, CustomersController ctrl) async {
    final saved = await showCustomerForm(context);
    if (saved != null && context.mounted) {
      BkToast.success(context, 'Customer ditambahkan');
      ctrl.load(silent: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<CustomersController>();
    final canCreate = context.watch<AuthController>().can(Perm.customersCreate);
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Customer', style: BKText.h2),
      ),
      floatingActionButton: canCreate
          ? FloatingActionButton.extended(
              backgroundColor: BK.accent,
              onPressed: () => _addCustomer(context, ctrl),
              icon: const Icon(Icons.person_add_alt_1, color: Colors.white),
              label: const Text('Tambah', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
            )
          : null,
      body: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const SizedBox(height: 4),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: TextField(
            controller: _search,
            onChanged: ctrl.search,
            decoration: InputDecoration(
              hintText: 'Cari nama / nomor…',
              prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
              suffixIcon: _search.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.close, size: 18, color: BK.ink3),
                      onPressed: () {
                        _search.clear();
                        ctrl.search('');
                      },
                    ),
              isDense: true,
              filled: true, fillColor: BK.card,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Expanded(
          child: ctrl.state.when(
            loading: () => const LoadingList(),
            error: (e) => StateView(
              mascot: MascotPose.error,
              icon: Icons.wifi_off_rounded, color: BK.crit, title: 'Gagal memuat', hint: '$e',
              action: FilledButton(style: FilledButton.styleFrom(backgroundColor: BK.accent), onPressed: ctrl.load, child: const Text('Coba lagi')),
            ),
            data: (_) {
              final list = ctrl.filtered;
              if (list.isEmpty) {
                final searching = ctrl.query.trim().isNotEmpty;
                return StateView(
                  icon: searching ? Icons.person_search_outlined : Icons.people_outline,
                  mascot: searching ? MascotPose.noResult : MascotPose.empty,
                  color: BK.ink3,
                  title: searching ? 'Tidak ada hasil' : 'Belum ada customer',
                  hint: searching ? 'Coba kata kunci lain.' : 'Customer akan muncul setelah ada booking.',
                );
              }
              return RefreshIndicator(
                onRefresh: ctrl.load,
                child: NotificationListener<ScrollNotification>(
                  // Infinite scroll: muat halaman berikutnya saat dekat akhir.
                  onNotification: (n) {
                    if (n.metrics.pixels >= n.metrics.maxScrollExtent - 400) ctrl.loadMore();
                    return false;
                  },
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
                    itemCount: list.length + (ctrl.hasMore ? 1 : 0),
                    separatorBuilder: (_, _) => const SizedBox(height: 10),
                    itemBuilder: (_, i) => i < list.length
                        ? _CustomerRow(list[i])
                        : Padding(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            child: Center(
                              child: Text('Menampilkan ${list.length} dari ${ctrl.total}', style: BKText.hintN),
                            ),
                          ),
                  ),
                ),
              );
            },
          ),
        ),
      ]),
    );
  }
}

// Tier pelanggan (VIP/Gold/…) dipensiunkan - loyalti lewat Kartu Stempel.
String _ago(DateTime t) {
  final d = DateTime.now().difference(t).inDays;
  if (d <= 0) return 'Hari ini';
  if (d == 1) return 'Kemarin';
  if (d < 30) return '$d hari lalu';
  return '${t.day}/${t.month}/${t.year}';
}

class _CustomerRow extends StatelessWidget {
  final Customer c;
  const _CustomerRow(this.c);

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(context).push(adaptiveRoute(CustomerDetailScreen(customer: c))),
      child: BKCard(
        child: Row(children: [
          Container(
            width: 44, height: 44,
            decoration: BoxDecoration(gradient: const LinearGradient(colors: [BK.accent, BK.accentGradTop]), borderRadius: BorderRadius.circular(BK.rSm)),
            child: Center(child: Text(c.name.isNotEmpty ? c.name[0].toUpperCase() : '?', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700))),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(c.name, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text('${c.sessions} kunjungan · ${c.phone}', style: BKText.hintN),
            ]),
          ),
          if (c.lastVisit != null)
            Text(_ago(c.lastVisit!), style: BKText.hintN),
        ]),
      ),
    );
  }
}
