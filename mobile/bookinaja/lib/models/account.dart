/// Identitas global (account-first). Satu account bisa punya banyak workspace.
class Account {
  final String id;
  final String name;
  final String email;

  /// No. WhatsApp akun ('' bila belum diisi - mis. daftar via Google).
  final String phone;

  /// True bila akun belum pernah menyetel password sendiri (mis. baru daftar
  /// via Google). Dipakai untuk menuntun alur "Buat password" agar login email
  /// bisa dipakai walau tanpa akses Google.
  final bool passwordSetupRequired;

  const Account({
    required this.id,
    required this.name,
    required this.email,
    this.phone = '',
    this.passwordSetupRequired = false,
  });

  factory Account.fromJson(Map<String, dynamic> j) => Account(
        id: '${j['id'] ?? ''}',
        name: '${j['name'] ?? j['email'] ?? 'Admin'}',
        email: '${j['email'] ?? ''}',
        phone: '${j['phone'] ?? ''}',
        passwordSetupRequired: j['password_setup_required'] == true,
      );
}

/// Hasil POST /auth/login → token account + profil.
class AuthResult {
  final String token;
  final String refreshToken;
  final Account account;
  const AuthResult({required this.token, this.refreshToken = '', required this.account});

  factory AuthResult.fromJson(Map<String, dynamic> j) {
    final acc = (j['account'] is Map) ? Map<String, dynamic>.from(j['account'] as Map) : <String, dynamic>{};
    return AuthResult(
      token: '${j['token'] ?? j['access_token'] ?? ''}',
      refreshToken: '${j['refresh_token'] ?? ''}',
      account: Account.fromJson(acc),
    );
  }
}
