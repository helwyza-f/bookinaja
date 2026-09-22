// Model sisi tenant untuk QRIS Bookinaja platform-managed:
// saldo, penarikan, rekening payout, dan persetujuan Terms & Conditions.

class BookinajaBalance {
  final int available;
  final int reserved;
  final int ledgerBalance;
  final int totalPaidOut;

  const BookinajaBalance({
    this.available = 0,
    this.reserved = 0,
    this.ledgerBalance = 0,
    this.totalPaidOut = 0,
  });

  static int _money(dynamic v) =>
      v is num ? v.round() : int.tryParse('$v') ?? 0;

  factory BookinajaBalance.fromJson(Map<String, dynamic> j) => BookinajaBalance(
    available: _money(j['available']),
    reserved: _money(j['reserved']),
    ledgerBalance: _money(j['ledger_balance']),
    totalPaidOut: _money(j['total_paid_out']),
  );
}

/// Setelan auto-tarik saldo terjadwal (cron membuat pengajuan; transfer manual).
class BookinajaAutoWithdraw {
  final bool enabled;
  final int intervalDays;
  final int minAmount;
  final String nextRunAt;

  const BookinajaAutoWithdraw({
    this.enabled = false,
    this.intervalDays = 3,
    this.minAmount = 50000,
    this.nextRunAt = '',
  });

  static int _money(dynamic v) =>
      v is num ? v.round() : int.tryParse('$v') ?? 0;

  factory BookinajaAutoWithdraw.fromJson(Map<String, dynamic> j) =>
      BookinajaAutoWithdraw(
        enabled: j['enabled'] == true,
        intervalDays: _money(j['interval_days']) == 0
            ? 3
            : _money(j['interval_days']),
        minAmount: _money(j['min_amount']),
        nextRunAt: '${j['next_run_at'] ?? ''}',
      );

  BookinajaAutoWithdraw copyWith({
    bool? enabled,
    int? intervalDays,
    int? minAmount,
  }) => BookinajaAutoWithdraw(
    enabled: enabled ?? this.enabled,
    intervalDays: intervalDays ?? this.intervalDays,
    minAmount: minAmount ?? this.minAmount,
    nextRunAt: nextRunAt,
  );
}

class BookinajaWithdrawal {
  final String id;
  final int amount;
  final String status; // pending | processing | paid_out | rejected | cancelled
  final String bankName;
  final String accountName;
  final String accountNumber;
  final String tenantNote;
  final String adminNote;
  final String payoutReference;
  final String payoutProofUrl;
  final String requestedAt;
  final String? paidOutAt;

  const BookinajaWithdrawal({
    required this.id,
    this.amount = 0,
    this.status = '',
    this.bankName = '',
    this.accountName = '',
    this.accountNumber = '',
    this.tenantNote = '',
    this.adminNote = '',
    this.payoutReference = '',
    this.payoutProofUrl = '',
    this.requestedAt = '',
    this.paidOutAt,
  });

  bool get isPending => status.toLowerCase() == 'pending';

  String get statusLabel => switch (status.toLowerCase()) {
    'pending' => 'Menunggu diproses',
    'processing' => 'Sedang diproses',
    'paid_out' => 'Sudah dibayarkan',
    'rejected' => 'Ditolak',
    'cancelled' => 'Dibatalkan',
    _ => status,
  };

  static int _money(dynamic v) =>
      v is num ? v.round() : int.tryParse('$v') ?? 0;

  factory BookinajaWithdrawal.fromJson(Map<String, dynamic> j) =>
      BookinajaWithdrawal(
        id: '${j['id'] ?? ''}',
        amount: _money(j['amount']),
        status: '${j['status'] ?? ''}',
        bankName: '${j['bank_name'] ?? ''}',
        accountName: '${j['account_name'] ?? ''}',
        accountNumber: '${j['account_number'] ?? ''}',
        tenantNote: '${j['tenant_note'] ?? ''}',
        adminNote: '${j['admin_note'] ?? ''}',
        payoutReference: '${j['payout_reference'] ?? ''}',
        payoutProofUrl: '${j['payout_proof_url'] ?? ''}',
        requestedAt: '${j['requested_at'] ?? ''}',
        paidOutAt: j['paid_out_at'] == null ? null : '${j['paid_out_at']}',
      );
}

class BookinajaBalanceTransaction {
  final String id;
  final String sourceType; // booking | sales_order
  final String referenceCode;
  final int grossAmount;
  final int providerFee;
  final int netAmount;
  final int reservedAmount;
  final int paidOutAmount;
  final String settlementStatus; // available | held_for_withdrawal | paid_out
  final String createdAt;

  const BookinajaBalanceTransaction({
    required this.id,
    this.sourceType = '',
    this.referenceCode = '',
    this.grossAmount = 0,
    this.providerFee = 0,
    this.netAmount = 0,
    this.reservedAmount = 0,
    this.paidOutAmount = 0,
    this.settlementStatus = '',
    this.createdAt = '',
  });

  static int _money(dynamic v) =>
      v is num ? v.round() : int.tryParse('$v') ?? 0;

  /// Label sumber yang manusiawi (bukan kode mentah).
  String get sourceLabel => switch (sourceType.toLowerCase()) {
    'booking' => 'Pembayaran booking',
    'sales_order' => 'Pembayaran pesanan',
    _ => 'Pembayaran QRIS',
  };

  /// Status dana per transaksi untuk ditampilkan sebagai chip.
  String get fundStatusLabel {
    if (paidOutAmount >= netAmount && netAmount > 0) return 'Sudah ditarik';
    if (reservedAmount > 0) return 'Sedang ditarik';
    return 'Tersedia';
  }

  factory BookinajaBalanceTransaction.fromJson(Map<String, dynamic> j) =>
      BookinajaBalanceTransaction(
        id: '${j['id'] ?? ''}',
        sourceType: '${j['source_type'] ?? ''}',
        referenceCode: '${j['reference_code'] ?? ''}',
        grossAmount: _money(j['gross_amount']),
        providerFee: _money(j['provider_fee']),
        netAmount: _money(j['net_amount']),
        reservedAmount: _money(j['reserved_amount']),
        paidOutAmount: _money(j['paid_out_amount']),
        settlementStatus: '${j['settlement_status'] ?? ''}',
        createdAt: '${j['created_at'] ?? ''}',
      );
}

class QrisServiceTerms {
  final String id;
  final String version;
  final String title;
  final String contentUrl;
  final String contentText;
  final String effectiveAt;
  final bool accepted;
  final String? acceptedAt;

  const QrisServiceTerms({
    required this.id,
    this.version = '',
    this.title = '',
    this.contentUrl = '',
    this.contentText = '',
    this.effectiveAt = '',
    this.accepted = false,
    this.acceptedAt,
  });

  factory QrisServiceTerms.fromJson(Map<String, dynamic> j) => QrisServiceTerms(
    id: '${j['id'] ?? ''}',
    version: '${j['version'] ?? ''}',
    title: '${j['title'] ?? ''}',
    contentUrl: '${j['content_url'] ?? ''}',
    contentText: '${j['content_text'] ?? ''}',
    effectiveAt: '${j['effective_at'] ?? ''}',
    accepted: j['accepted'] == true,
    acceptedAt: j['accepted_at'] == null ? null : '${j['accepted_at']}',
  );
}

class BookinajaPayoutAccount {
  final String bankName;
  final String accountName;
  final String accountNumber;

  const BookinajaPayoutAccount({
    this.bankName = '',
    this.accountName = '',
    this.accountNumber = '',
  });

  bool get isComplete =>
      bankName.trim().isNotEmpty &&
      accountName.trim().isNotEmpty &&
      accountNumber.trim().isNotEmpty;

  factory BookinajaPayoutAccount.fromJson(Map<String, dynamic> j) =>
      BookinajaPayoutAccount(
        bankName: '${j['payout_bank_name'] ?? ''}',
        accountName: '${j['payout_account_name'] ?? ''}',
        accountNumber: '${j['payout_account_number'] ?? ''}',
      );
}
