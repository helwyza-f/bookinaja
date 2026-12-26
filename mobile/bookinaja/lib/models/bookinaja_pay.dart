import '../utils/biz_time.dart';

// Bookinaja Pay - QRIS dinamis akun platform: pelanggan bayar, lunas otomatis,
// dana jadi saldo tenant. Paritas web lib/bookinaja-pay.ts.

int _int(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
String _s(dynamic v) => v == null ? '' : '$v';
DateTime? _dt(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.biz;

class BPayAccount {
  final String status; // none|draft|submitted|verified|rejected|suspended
  final String ownerName, ownerNikLast4, ownerPhone;
  final String businessName, businessNib, businessAddress;
  final String bankName, bankAccountNumber, bankAccountName;
  /// bank | ewallet; nama penerima tersamar (diisi admin saat verifikasi).
  final String payoutType, maskedName;
  /// Ganti nomor yg menunggu dicek (pencairan ditahan): kosong = tak ada.
  final String pendingType, pendingBank, pendingNumber;
  final bool termsCurrent;
  final DateTime? termsAcceptedAt;
  final String termsVersion;
  final DateTime? submittedAt, verifiedAt;
  final String rejectionReason;

  const BPayAccount({
    this.status = 'none',
    this.ownerName = '',
    this.ownerNikLast4 = '',
    this.ownerPhone = '',
    this.businessName = '',
    this.businessNib = '',
    this.businessAddress = '',
    this.bankName = '',
    this.bankAccountNumber = '',
    this.bankAccountName = '',
    this.payoutType = 'bank',
    this.maskedName = '',
    this.pendingType = '',
    this.pendingBank = '',
    this.pendingNumber = '',
    this.termsCurrent = false,
    this.termsAcceptedAt,
    this.termsVersion = '',
    this.submittedAt,
    this.verifiedAt,
    this.rejectionReason = '',
  });

  factory BPayAccount.fromJson(Map<String, dynamic> j) => BPayAccount(
        status: _s(j['status']).isEmpty ? 'none' : _s(j['status']),
        ownerName: _s(j['owner_name']),
        ownerNikLast4: _s(j['owner_nik_last4']),
        ownerPhone: _s(j['owner_phone']),
        businessName: _s(j['business_name']),
        businessNib: _s(j['business_nib']),
        businessAddress: _s(j['business_address']),
        bankName: _s(j['bank_name']),
        bankAccountNumber: _s(j['bank_account_number']),
        bankAccountName: _s(j['bank_account_name']),
        payoutType: _s(j['payout_type']) == 'ewallet' ? 'ewallet' : 'bank',
        maskedName: _s(j['masked_name']),
        pendingType: j['pending_change'] is Map ? _s(j['pending_change']['payout_type']) : '',
        pendingBank: j['pending_change'] is Map ? _s(j['pending_change']['bank_name']) : '',
        pendingNumber: j['pending_change'] is Map ? _s(j['pending_change']['account_number']) : '',
        termsCurrent: j['terms_current'] == true,
        termsAcceptedAt: _dt(j['terms_accepted_at']),
        termsVersion: _s(j['terms_version']),
        submittedAt: _dt(j['submitted_at']),
        verifiedAt: _dt(j['verified_at']),
        rejectionReason: _s(j['rejection_reason']),
      );
}

class BPayBalance {
  final int available, pending, totalGross, totalMdr, totalFee, totalNet, totalPayout, txCount, reserved;
  const BPayBalance({
    this.reserved = 0,
    this.available = 0,
    this.pending = 0,
    this.totalGross = 0,
    this.totalMdr = 0,
    this.totalFee = 0,
    this.totalNet = 0,
    this.totalPayout = 0,
    this.txCount = 0,
  });
  factory BPayBalance.fromJson(Map<String, dynamic> j) => BPayBalance(
        available: _int(j['available']),
        pending: _int(j['pending']),
        totalGross: _int(j['total_gross']),
        totalMdr: _int(j['total_mdr']),
        totalFee: _int(j['total_fee']),
        totalNet: _int(j['total_net']),
        totalPayout: _int(j['total_payout']),
        txCount: _int(j['tx_count']),
        reserved: _int(j['reserved']),
      );
}

/// Ringkasan periode (WIB) dari backend.
class BPayStats {
  final int todayNet, todayCount, monthGross, monthNet, monthCount, monthFee, monthPaidOut, lastPayoutAmount;
  final DateTime? lastPayoutAt;
  const BPayStats({
    this.todayNet = 0,
    this.todayCount = 0,
    this.monthGross = 0,
    this.monthNet = 0,
    this.monthCount = 0,
    this.monthFee = 0,
    this.monthPaidOut = 0,
    this.lastPayoutAmount = 0,
    this.lastPayoutAt,
  });
  factory BPayStats.fromJson(Map<String, dynamic> j) => BPayStats(
        todayNet: _int(j['today_net']),
        todayCount: _int(j['today_count']),
        monthGross: _int(j['month_gross']),
        monthNet: _int(j['month_net']),
        monthCount: _int(j['month_count']),
        monthFee: _int(j['month_fee']),
        monthPaidOut: _int(j['month_paid_out']),
        lastPayoutAmount: _int(j['last_payout_amount']),
        lastPayoutAt: _dt(j['last_payout_at']),
      );
}

class BPayOverview {
  final bool programEnabled, active;
  /// Toggle tenant: tampilkan QRIS otomatis di bayar online pelanggan / kasir.
  final bool onlineEnabled, kasirEnabled;
  final int mdrBps, feeBps, settleDays, minWithdraw;
  final List<String> terms;
  final BPayAccount account;
  final BPayBalance balance;
  final BPayStats stats;
  const BPayOverview({
    this.stats = const BPayStats(),
    this.programEnabled = false,
    this.active = false,
    this.onlineEnabled = true,
    this.kasirEnabled = true,
    this.mdrBps = 70,
    this.feeBps = 30,
    this.settleDays = 1,
    this.minWithdraw = 0,
    this.terms = const [],
    this.account = const BPayAccount(),
    this.balance = const BPayBalance(),
  });
  factory BPayOverview.fromJson(Map<String, dynamic> j) => BPayOverview(
        programEnabled: j['program_enabled'] == true,
        active: j['active'] == true,
        onlineEnabled: j['online_enabled'] != false,
        kasirEnabled: j['kasir_enabled'] != false,
        mdrBps: _int(j['mdr_bps']),
        feeBps: _int(j['fee_bps']),
        settleDays: _int(j['settle_days']),
        minWithdraw: _int(j['min_withdraw']),
        terms: (j['terms'] is List) ? (j['terms'] as List).map((e) => '$e').toList() : const [],
        account: BPayAccount.fromJson(j['account'] is Map ? Map<String, dynamic>.from(j['account']) : {}),
        balance: BPayBalance.fromJson(j['balance'] is Map ? Map<String, dynamic>.from(j['balance']) : {}),
        stats: BPayStats.fromJson(j['stats'] is Map ? Map<String, dynamic>.from(j['stats']) : {}),
      );
}

class BPayLedgerItem {
  final String id, direction, label, reference;
  /// Asal transaksi: bpay_order (pesanan) / bpay_booking / bpay_refund, & id-nya.
  final String sourceType, sourceId;
  final int gross, mdr, fee, net, refunded;
  final DateTime? createdAt, availableAt;
  /// paid | processing | pending (kredit saja; kosong di backend lama).
  final String settlement;
  const BPayLedgerItem({
    this.settlement = '',
    this.refunded = 0,
    required this.id,
    this.direction = 'credit',
    this.sourceType = '',
    this.sourceId = '',
    this.label = '',
    this.reference = '',
    this.gross = 0,
    this.mdr = 0,
    this.fee = 0,
    this.net = 0,
    this.createdAt,
    this.availableAt,
  });
  bool get isCredit => direction == 'credit';
  int get refundable => isCredit ? gross - refunded : 0;
  factory BPayLedgerItem.fromJson(Map<String, dynamic> j) => BPayLedgerItem(
        sourceType: _s(j['source_type']),
        sourceId: _s(j['source_id']),
        id: _s(j['id']),
        direction: _s(j['direction']),
        label: _s(j['label']),
        reference: _s(j['reference']),
        gross: _int(j['gross']),
        mdr: _int(j['mdr']),
        fee: _int(j['fee']),
        net: _int(j['net']),
        refunded: _int(j['refunded']),
        createdAt: _dt(j['created_at']),
        availableAt: _dt(j['available_at']),
        settlement: _s(j['settlement']),
      );
}

const bpayBanks = [
  'BCA', 'BRI', 'BNI', 'Mandiri', 'BSI', 'CIMB Niaga', 'Permata', 'Danamon',
  'BTN', 'OCBC', 'Maybank', 'Bank Jago', 'SeaBank', 'Blu (BCA Digital)', 'Lainnya',
];

const bpayEwallets = ['DANA', 'GoPay', 'OVO', 'ShopeePay', 'LinkAja'];

/// "BCA •••7890"
String bpayDest(String bank, String number) =>
    '$bank •••${number.length > 4 ? number.substring(number.length - 4) : number}';

String bpayPct(int bps) {
  final v = bps / 100;
  final s = v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(1);
  return '${s.replaceAll('.', ',')}%';
}

class BPayWithdrawal {
  final String id, status, bankName, bankAccountNumber, bankAccountName, transferRef, proofUrl, reason, kind;
  final int amount;
  final DateTime? requestedAt, processedAt;
  const BPayWithdrawal({
    required this.id,
    this.status = 'requested',
    this.bankName = '',
    this.bankAccountNumber = '',
    this.bankAccountName = '',
    this.transferRef = '',
    this.proofUrl = '',
    this.reason = '',
    this.kind = '',
    this.amount = 0,
    this.requestedAt,
    this.processedAt,
  });
  factory BPayWithdrawal.fromJson(Map<String, dynamic> j) => BPayWithdrawal(
        id: _s(j['id']),
        status: _s(j['status']),
        bankName: _s(j['bank_name']),
        bankAccountNumber: _s(j['bank_account_number']),
        bankAccountName: _s(j['bank_account_name']),
        transferRef: _s(j['transfer_ref']),
        proofUrl: _s(j['proof_url']),
        reason: _s(j['reason']),
        kind: _s(j['kind']),
        amount: _int(j['amount']),
        requestedAt: _dt(j['requested_at']),
        processedAt: _dt(j['processed_at']),
      );

  String get statusLabel => switch (status) {
        'requested' => 'Diajukan',
        'approved' => 'Diproses',
        'paid' => 'Ditransfer',
        'rejected' => 'Ditolak',
        'cancelled' => 'Dibatalkan',
        _ => status,
      };
}
