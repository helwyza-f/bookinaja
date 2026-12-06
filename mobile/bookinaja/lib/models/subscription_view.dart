/// Deskriptor tampilan langganan - SATU sumber kebenaran untuk hero & kartu
/// status, biar copy tak drift dan state selalu jelas. Tiga state saja
/// (trial / aktif / non-aktif); tak ada "Free" (non-aktif = grace).
library;

enum SubKind { trial, active, inactive, unknown }

/// Nada visual kartu langganan - menaik seiring fase grace agar tekanan terasa
/// tanpa memindah UI ke tab lain. soft=amber, friksi=orange, lock=merah.
enum SubTone { active, lifetime, trial, soft, friction, locked, unknown }

class SubView {
  final SubKind kind;
  final SubTone tone; // warna/urgensi kartu (fase-aware)
  final String pill; // label pill: Trial | Aktif | Non-aktif | Belum aktif
  final String headline; // negara state, ringkas
  final String meaning; // satu baris: apa artinya
  final String? countdown; // baris terpisah: sisa waktu (null = tak ditampilkan)
  final String cta; // aksi utama
  // Lifetime Deal: aktif TANPA tanggal berakhir (diset platform admin) -
  // fitur Pro selamanya; layar langganan menyembunyikan pilihan paket.
  final bool lifetime;
  // Lifetime dibayar cicil: countdown berisi batas pelunasan.
  final bool lifetimeDue;

  const SubView({
    required this.kind,
    required this.tone,
    required this.pill,
    required this.headline,
    required this.meaning,
    required this.cta,
    this.countdown,
    this.lifetime = false,
    this.lifetimeDue = false,
  });

  bool get isInactive => kind == SubKind.inactive;
  bool get isTrial => kind == SubKind.trial;
  bool get isActive => kind == SubKind.active;

  /// Bangun dari primitif (dipasok dari AuthController / SubscriptionInfo) agar
  /// model tetap bebas dependency UI. [grace] didahulukan: trial yang sudah
  /// lewat masih berstatus 'trial' tapi non-aktif.
  factory SubView.of({
    required bool grace,
    required String status,
    required String plan,
    required int? trialDaysLeft,
    DateTime? periodEnd,
    int gracePhase = 0,
    int daysToLock = 0,
    String appMode = 'booking_pos',
    bool lifetimeDeal = false,
  }) {
    final s = status.toLowerCase();
    if (grace) {
      final g = GraceCopy.of(phase: gracePhase, appMode: appMode, wasTrial: s == 'trial', daysToLock: daysToLock);
      return SubView(
        kind: SubKind.inactive,
        tone: gracePhase >= 3
            ? SubTone.locked
            : gracePhase >= 2
                ? SubTone.friction
                : SubTone.soft,
        pill: g.pill,
        headline: g.title,
        meaning: g.body,
        // Hitung mundur sudah ada di teks (paritas web) - tanpa baris terpisah.
        countdown: null,
        cta: g.cta,
      );
    }
    if (s == 'trial') {
      return SubView(
        kind: SubKind.trial,
        tone: SubTone.trial,
        pill: 'Trial',
        headline: 'Coba Gratis Paket Pro',
        meaning: 'Semua fitur Pro terbuka selama masa coba.',
        countdown: trialDaysLeft == null
            ? null
            : trialDaysLeft == 0
                ? 'Berakhir hari ini'
                : 'Sisa $trialDaysLeft hari',
        cta: 'Pilih paket',
      );
    }
    // Lifetime: lunas (tanpa tanggal) atau dibayar cicil (lifetime_deal +
    // tanggal = batas pelunasan, berlaku selama belum lewat).
    if (s == 'active' &&
        (periodEnd == null || (lifetimeDeal && periodEnd.isAfter(DateTime.now())))) {
      final due = periodEnd != null;
      return SubView(
        kind: SubKind.active,
        tone: SubTone.lifetime,
        pill: 'Lifetime',
        headline: 'Lifetime Deal · Pro',
        meaning: due
            ? 'Semua fitur Pro aktif. Selesaikan pelunasan sebelum tanggal ini agar Lifetime berlaku selamanya.'
            : 'Semua fitur Pro aktif selamanya - tanpa perpanjangan.',
        countdown: due ? 'Pelunasan s/d ${_fmtDate(periodEnd)}' : 'Tanpa batas waktu',
        cta: 'Lihat langganan',
        lifetime: true,
        lifetimeDue: due,
      );
    }
    if (s == 'active') {
      return SubView(
        kind: SubKind.active,
        tone: SubTone.active,
        pill: 'Aktif',
        headline: _planLabel(plan),
        meaning: 'Langganan aktif.',
        countdown: periodEnd == null ? null : 'Berlaku sampai ${_fmtDate(periodEnd)}',
        cta: 'Kelola langganan',
      );
    }
    return const SubView(
      kind: SubKind.unknown,
      tone: SubTone.unknown,
      pill: 'Belum aktif',
      headline: 'Belum berlangganan',
      meaning: 'Pilih paket untuk buka fitur premium.',
      cta: 'Pilih paket',
    );
  }

  static String _planLabel(String plan) => switch (plan.toLowerCase()) {
        'starter' => 'Starter',
        'pro' => 'Pro',
        'scale' => 'Lifetime',
        _ => 'Aktif',
      };

  static String _fmtDate(DateTime d) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${d.day} ${months[d.month - 1]} ${d.year}';
  }
}


/// Teks fase grace (langganan/trial non-aktif) - SATU sumber untuk kartu
/// Langganan & paywall. Mode-aware: hanya menyebut yg ada di mode tenant
/// (POS only = menu & kasir; booking only = unit & booking). Trial yg habis
/// disebut "Masa coba", langganan berbayar disebut "Langganan".
class GraceCopy {
  final String pill;
  final String title;
  final String body;
  final String cta;
  const GraceCopy({required this.pill, required this.title, required this.body, required this.cta});

  factory GraceCopy.of({required int phase, required String appMode, required bool wasTrial, int daysToLock = 0}) {
    final pos = appMode == 'pos_only';
    final booking = appMode == 'booking_only';
    // Yang tetap jalan / yang dikunci, per mode.
    final ops = pos ? 'Kasir' : booking ? 'Booking' : 'Booking & kasir';
    final catalog = pos ? 'menu & promo' : booking ? 'unit & promo' : 'unit, menu & promo';
    final lost = booking
        ? 'Akun staf, pengaturan DP & analitik lanjutan'
        : 'Stok, akun staf, loyalti & analitik lanjutan';
    if (phase >= 3) {
      return GraceCopy(
        pill: 'Terkunci',
        title: 'Operasi terkunci',
        body: pos
            ? 'Order kasir & pesanan meja baru dikunci. Pesanan yang sudah ada tetap bisa diselesaikan.'
            : booking
                ? 'Booking baru dikunci. Booking yang sudah ada tetap bisa dijalankan.'
                : 'Booking & order kasir baru dikunci. Yang sudah berjalan tetap bisa diselesaikan.',
        cta: wasTrial ? 'Pilih paket' : 'Bayar untuk buka',
      );
    }
    if (phase >= 2) {
      return GraceCopy(
        pill: 'Dibatasi',
        title: 'Fitur mulai dibatasi',
        body: daysToLock > 0
            ? '$lost dinonaktifkan. $ops masih jalan $daysToLock hari lagi sebelum dikunci.'
            : '$lost dinonaktifkan. $ops akan segera dikunci.',
        cta: wasTrial ? 'Pilih paket' : 'Upgrade',
      );
    }
    return GraceCopy(
      pill: 'Berakhir',
      title: wasTrial ? 'Masa coba berakhir' : 'Langganan berakhir',
      body: '$ops tetap jalan, tapi menambah $catalog baru dikunci.',
      cta: wasTrial ? 'Pilih paket' : 'Perpanjang',
    );
  }
}
