import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:provider/provider.dart';
import '../../config.dart';
import '../../theme.dart';
import '../../ui/auth_kit.dart';
import '../../ui/mascot.dart';
import '../../ui/google_auth_service.dart';
import '../../ui/status.dart';
import '../../ui/toast.dart';
import '../../state/auth_controller.dart';

/// Auth pelanggan (identifier-first): ketik nomor WhatsApp → sistem otomatis
/// masuk (nomor terdaftar → OTP) atau daftar (nomor baru → minta nama → OTP
/// aktivasi) di layar yang sama. Email + Password sebagai cara lain. Sukses →
/// kembali ke root; AuthGate akan menampilkan CustomerHomeShell.
class CustomerAuthScreen extends StatefulWidget {
  const CustomerAuthScreen({super.key});
  @override
  State<CustomerAuthScreen> createState() => _CustomerAuthScreenState();
}

/// Hub pemilih metode → screen fokus per metode (separation of concern).
enum _AuthView { hub, wa, email }

class _CustomerAuthScreenState extends State<CustomerAuthScreen> {
  _AuthView _view = _AuthView.hub;

  // WhatsApp OTP (identifier-first: nomor dulu → login/daftar otomatis)
  final _phone = TextEditingController();
  final _otp = TextEditingController();
  final _name = TextEditingController(); // cabang daftar (nomor baru)
  bool _otpSent = false;
  bool _registerMode = false; // nomor belum terdaftar → minta nama di layar sama
  bool _sendingOtp = false;
  bool _resendingOtp = false;
  bool _otpError = false; // state kotak OTP merah + pesan inline

  // Email
  final _email = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _phone.dispose();
    _otp.dispose();
    _name.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _popToRoot() => Navigator.of(context).popUntil((r) => r.isFirst);

  void _err(String title, [String? sub]) => BkStatus.sheet<void>(
    context,
    kind: BkStatusKind.error,
    title: title,
    message: sub,
    primaryLabel: 'Coba lagi',
  );

  Future<void> _sendOtp({bool silent = false}) async {
    final phone = _phone.text.trim();
    if (phone.length < 8) {
      _err('Nomor WhatsApp belum benar');
      return;
    }
    setState(() => _sendingOtp = true);
    try {
      await context.read<AuthController>().requestCustomerLoginOtp(phone);
      if (!mounted) return;
      setState(() => _otpSent = true);
      if (!silent) {
        BkToast.success(context, 'Kode OTP dikirim ke WhatsApp');
      }
    } catch (e) {
      if (!mounted) return;
      // Identifier-first: nomor belum terdaftar/aktif → lanjut ke cabang daftar
      // di layar yang sama (minta nama), bukan buntu di pesan error.
      final msg = '$e';
      if (RegExp('belum terhubung|belum terdaftar|daftar dulu|belum aktif',
              caseSensitive: false)
          .hasMatch(msg)) {
        setState(() => _registerMode = true);
      } else {
        _err('Gagal mengirim OTP', msg);
      }
    } finally {
      if (mounted) setState(() => _sendingOtp = false);
    }
  }

  // Cabang daftar (nomor baru / provisioned): buat/aktifkan akun dgn nama+nomor,
  // backend kirim OTP aktivasi → verifikasi di layar OTP yang sama.
  Future<void> _startRegister() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      _err('Isi nama dulu ya');
      return;
    }
    setState(() => _sendingOtp = true);
    try {
      await context.read<AuthController>().startCustomerRegistration(
            name: name,
            phone: _phone.text.trim(),
          );
      if (!mounted) return;
      setState(() => _otpSent = true);
      BkToast.success(context, 'Kode OTP aktivasi dikirim ke WhatsApp');
    } catch (e) {
      if (mounted) _err('Gagal memulai pendaftaran', '$e');
    } finally {
      if (mounted) setState(() => _sendingOtp = false);
    }
  }

  Future<void> _verifyOtp() async {
    if (_otp.text.trim().length < 6) {
      setState(() => _otpError = true);
      return;
    }
    final auth = context.read<AuthController>();
    final ok = await auth.verifyCustomerOtp(
      phone: _phone.text.trim(),
      code: _otp.text.trim(),
    );
    if (!mounted) return;
    if (ok) {
      _popToRoot();
    } else {
      // Error inline (kotak merah + pesan) — konsep layar kode.
      setState(() => _otpError = true);
    }
  }

  Future<void> _loginEmail() async {
    final emailErr = bkValidateEmail(_email.text);
    if (emailErr != null) {
      _err(emailErr);
      return;
    }
    if (_password.text.isEmpty) {
      _err('Password wajib diisi');
      return;
    }
    final auth = context.read<AuthController>();
    final ok = await auth.loginCustomerEmail(
      email: _email.text.trim(),
      password: _password.text,
    );
    if (!mounted) return;
    if (ok) {
      _popToRoot();
    } else {
      _err('Gagal masuk', auth.error ?? 'Cek email & password.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final submitting = context.watch<AuthController>().submitting;
    return BkAuthScaffold(
      heroAsset: 'assets/mascot/auth_customer.webp',
      // Hub = header penuh (welcome). View form (WA/email) = header ringkas +
      // rata-atas agar input tak "melayang" ke tengah.
      compactHeader: _view != _AuthView.hub,
      title: _view == _AuthView.email ? 'Masuk dengan email' : 'Masuk atau daftar',
      subtitle: _view == _AuthView.hub
          ? 'Pilih cara yang paling gampang buat kamu.'
          : _view == _AuthView.wa
              ? 'Lewat nomor WhatsApp — otomatis kenal kamu.'
              : 'Pakai email & password akunmu.',
      showBack: true,
      fields: _view == _AuthView.hub
          ? _hubButtons()
          : [
              _backToHub(),
              const SizedBox(height: 8),
              _animatedForm(submitting),
            ],
      footer: _view == _AuthView.hub
          ? Row(
              mainAxisAlignment: MainAxisAlignment.center,
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: Text(
                    'Belum punya akun?',
                    style: BKText.bodyMdN.copyWith(color: BK.ink3),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                TextButton(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const CustomerRegisterScreen()),
                  ),
                  child: const Text(
                    'Daftar',
                    style: TextStyle(fontWeight: FontWeight.w800, color: BK.accent),
                  ),
                ),
              ],
            )
          : null,
    );
  }

  /// Tombol hub pemilih metode: WhatsApp (utama), Google, lalu email.
  List<Widget> _hubButtons() => [
        BkAuthButton(
          label: 'Lanjut dengan WhatsApp',
          background: const Color(0xFF25D366), // design-ok: warna brand resmi WhatsApp
          leading: SvgPicture.asset(
            'assets/branding/whatsapp-icon.svg',
            width: 22,
            height: 22,
          ),
          onPressed: () => setState(() => _view = _AuthView.wa),
        ),
        if (AppConfig.googleEnabled) ...[
          const SizedBox(height: 12),
          const CustomerGoogleButton(),
        ],
        const SizedBox(height: 16),
        const BkAuthDivider(),
        const SizedBox(height: 16),
        BkAuthButton(
          label: 'Lanjut dengan email',
          icon: Icons.mail_outline,
          filled: false,
          onPressed: () => setState(() => _view = _AuthView.email),
        ),
      ];

  /// Kembali ke hub dari screen metode (reset state WA supaya bersih).
  Widget _backToHub() => Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: () => setState(() {
            _view = _AuthView.hub;
            _otpSent = false;
            _registerMode = false;
            _name.clear();
          }),
          icon: const Icon(Icons.chevron_left, size: 20, color: BK.ink3),
          label: const Text('Pilih cara lain', style: BKText.bodySmN),
        ),
      );

  /// Transisi halus antar step form (fade + tinggi dianimasikan).
  Widget _animatedForm(bool submitting) {
    return AnimatedSize(
      duration: const Duration(milliseconds: 260),
      curve: Curves.easeOutCubic,
      alignment: Alignment.topCenter,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: _view == _AuthView.email
            ? _emailForm(submitting)
            : _whatsappForm(submitting),
      ),
    );
  }

  List<Widget> _whatsappForm(bool submitting) => [
    BkAuthField(
      controller: _phone,
      label: 'Nomor WhatsApp',
      icon: Icons.phone_outlined,
      keyboardType: TextInputType.phone,
      enabled: !_otpSent && !_registerMode,
      autofillHints: const [AutofillHints.telephoneNumber],
    ),
    if (_registerMode && !_otpSent) ...[
      const SizedBox(height: 12),
      Text(
        'Nomor ini belum punya akun. Isi nama untuk buat akun cepat.',
        textAlign: TextAlign.center,
        style: BKText.bodySm.copyWith(color: BK.ink3),
      ),
      const SizedBox(height: 12),
      BkAuthField(
        controller: _name,
        label: 'Nama kamu',
        icon: Icons.person_outline,
        keyboardType: TextInputType.name,
        autofillHints: const [AutofillHints.name],
      ),
    ],
    if (_otpSent) ...[
      const SizedBox(height: 18),
      Text(
        'Masukkan 6 digit kode dari WhatsApp',
        textAlign: TextAlign.center,
        style: BKText.bodySm.copyWith(color: BK.ink3),
      ),
      const SizedBox(height: 12),
      BkOtpField(
        controller: _otp,
        length: 6,
        hasError: _otpError,
        enabled: !submitting,
        onChanged: (_) {
          if (_otpError) setState(() => _otpError = false);
        },
        onCompleted: submitting ? null : (_) => _verifyOtp(),
      ),
      if (_otpError) ...[
        const SizedBox(height: 10),
        Text(
          'Kode salah atau kedaluwarsa. Coba lagi atau kirim ulang.',
          textAlign: TextAlign.center,
          style: BKText.bodySm.copyWith(color: BK.crit),
        ),
      ],
      Align(
        alignment: Alignment.centerRight,
        child: TextButton(
          onPressed: (_sendingOtp || _resendingOtp)
              ? null
              : () async {
                  setState(() => _resendingOtp = true);
                  try {
                    await _sendOtp(silent: true);
                    if (mounted) {
                      BkToast.success(context, 'Kode baru sudah dikirim');
                    }
                  } finally {
                    if (mounted) setState(() => _resendingOtp = false);
                  }
                },
          child: Text(
            _resendingOtp ? 'Mengirim ulang...' : 'Kirim ulang kode',
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700),
          ),
        ),
      ),
    ],
    const SizedBox(height: 14),
    BkAuthButton(
      label: _otpSent
          ? 'Verifikasi & masuk'
          : _registerMode
              ? 'Buat akun & kirim OTP'
              : 'Lanjut',
      loading: submitting || _sendingOtp,
      onPressed: _otpSent
          ? _verifyOtp
          : _registerMode
              ? _startRegister
              : _sendOtp,
    ),
    if (_otpSent || _registerMode)
      TextButton(
        onPressed: () => setState(() {
          _otpSent = false;
          _registerMode = false;
          _name.clear();
        }),
        child: const Text(
          'Ganti nomor',
          style: BKText.bodySmN,
        ),
      ),
  ];

  List<Widget> _emailForm(bool submitting) => [
    BkAuthField(
      controller: _email,
      label: 'Email',
      icon: Icons.mail_outline,
      keyboardType: TextInputType.emailAddress,
      textInputAction: TextInputAction.next,
      autofillHints: const [AutofillHints.username, AutofillHints.email],
    ),
    const SizedBox(height: 12),
    BkAuthField(
      controller: _password,
      label: 'Password',
      icon: Icons.lock_outline,
      isPassword: true,
      textInputAction: TextInputAction.done,
      autofillHints: const [AutofillHints.password],
      onSubmitted: submitting ? null : _loginEmail,
    ),
    Align(
      alignment: Alignment.centerRight,
      child: TextButton(
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => const CustomerForgotPasswordScreen(),
          ),
        ),
        child: Text(
          'Lupa password?',
          style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700),
        ),
      ),
    ),
    const SizedBox(height: 8),
    BkAuthButton(label: 'Masuk', loading: submitting, onPressed: _loginEmail),
  ];
}

/// Pendaftaran pelanggan baru: nama + WhatsApp (email & password opsional).
/// Setelah daftar, backend kirim OTP aktivasi → verifikasi di layar ini juga.
class CustomerRegisterScreen extends StatefulWidget {
  const CustomerRegisterScreen({super.key});
  @override
  State<CustomerRegisterScreen> createState() => _CustomerRegisterScreenState();
}

class _CustomerRegisterScreenState extends State<CustomerRegisterScreen> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _otp = TextEditingController();
  bool _sent = false; // true setelah OTP aktivasi terkirim
  bool _otpError = false;
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _email.dispose();
    _password.dispose();
    _otp.dispose();
    super.dispose();
  }

  void _err(String title, [String? sub]) => BkStatus.sheet<void>(
    context,
    kind: BkStatusKind.error,
    title: title,
    message: sub,
    primaryLabel: 'Coba lagi',
  );

  Future<void> _register() async {
    if (_name.text.trim().isEmpty || _phone.text.trim().length < 8) {
      _err('Nama & nomor WhatsApp wajib diisi');
      return;
    }
    // Email opsional — validasi hanya bila diisi.
    final emailErr = bkValidateEmail(_email.text, required: false);
    if (emailErr != null) {
      _err(emailErr);
      return;
    }
    setState(() => _busy = true);
    try {
      await context.read<AuthController>().startCustomerRegistration(
        name: _name.text,
        phone: _phone.text,
        email: _email.text.trim().isEmpty ? null : _email.text,
        password: _password.text.isEmpty ? null : _password.text,
      );
      if (!mounted) return;
      setState(() => _sent = true);
      BkToast.success(context, 'Kode aktivasi dikirim ke WhatsApp');
    } catch (e) {
      if (mounted) _err('Gagal mendaftar', '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verify() async {
    if (_otp.text.trim().length < 6) {
      setState(() => _otpError = true);
      return;
    }
    final auth = context.read<AuthController>();
    final ok = await auth.verifyCustomerOtp(
      phone: _phone.text.trim(),
      code: _otp.text.trim(),
    );
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).popUntil((r) => r.isFirst);
    } else {
      setState(() => _otpError = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final submitting = context.watch<AuthController>().submitting;
    return BkAuthScaffold(
      heroAsset: 'assets/mascot/auth_customer.webp',
      title: _sent ? 'Verifikasi nomor' : 'Buat akun',
      subtitle: _sent
          ? 'Kode OTP dikirim ke ${_phone.text.trim()}.'
          : 'Cukup nama & WhatsApp — 30 detik selesai.',
      showBack: true,
      compactHeader: true,
      footer: _sent
          ? null
          : Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text('Sudah punya akun?',
                    style: BKText.bodyMdN.copyWith(color: BK.ink3)),
                TextButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Masuk',
                      style: TextStyle(fontWeight: FontWeight.w800, color: BK.accent)),
                ),
              ],
            ),
      fields: [
        if (!_sent) ...[
          const _GroupLabel('Wajib'),
          const SizedBox(height: 9),
          BkAuthField(
            controller: _name,
            label: 'Nama lengkap',
            icon: Icons.person_outline,
            keyboardType: TextInputType.name,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.name],
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _phone,
            label: 'Nomor WhatsApp',
            icon: Icons.phone_outlined,
            keyboardType: TextInputType.phone,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.telephoneNumber],
          ),
          const SizedBox(height: 16),
          // Opsional dibungkus kartu redup supaya jelas terpisah dari yang wajib.
          Container(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.r16),
              border: Border.all(color: BK.line),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [
                  Text('Opsional',
                      style: BKText.small.copyWith(
                          color: BK.ink2, fontWeight: FontWeight.w800, letterSpacing: 1)),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(
                      color: BK.card,
                      borderRadius: BorderRadius.circular(BK.rPill),
                      border: Border.all(color: BK.line),
                    ),
                    child: Text('bisa dilewati',
                        style: BKText.small.copyWith(color: BK.ink3)),
                  ),
                ]),
                const SizedBox(height: 10),
                BkAuthField(
                  controller: _email,
                  label: 'Email',
                  icon: Icons.mail_outline,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.username, AutofillHints.email],
                ),
                const SizedBox(height: 10),
                BkAuthField(
                  controller: _password,
                  label: 'Password',
                  icon: Icons.lock_outline,
                  isPassword: true,
                  autofillHints: const [AutofillHints.newPassword],
                ),
                const SizedBox(height: 8),
                Text('Tambahkan bila mau bisa login tanpa OTP.',
                    style: BKText.small.copyWith(color: BK.ink3, height: 1.35)),
              ],
            ),
          ),
          const SizedBox(height: 16),
          BkAuthButton(
            label: 'Daftar & kirim OTP',
            loading: _busy,
            onPressed: _register,
          ),
        ] else ...[
          Text(
            'Masukkan 6 digit kode dari WhatsApp',
            textAlign: TextAlign.center,
            style: BKText.bodySm.copyWith(color: BK.ink3),
          ),
          const SizedBox(height: 12),
          BkOtpField(
            controller: _otp,
            length: 6,
            hasError: _otpError,
            enabled: !submitting,
            onChanged: (_) {
              if (_otpError) setState(() => _otpError = false);
            },
            onCompleted: submitting ? null : (_) => _verify(),
          ),
          if (_otpError) ...[
            const SizedBox(height: 10),
            Text(
              'Kode salah atau kedaluwarsa. Coba lagi atau kirim ulang.',
              textAlign: TextAlign.center,
              style: BKText.bodySm.copyWith(color: BK.crit),
            ),
          ],
          const SizedBox(height: 16),
          BkAuthButton(
            label: 'Verifikasi & masuk',
            loading: submitting,
            onPressed: _verify,
          ),
          TextButton(
            onPressed: _busy
                ? null
                : () async {
                    setState(() => _busy = true);
                    try {
                      await context
                          .read<AuthController>()
                          .resendCustomerRegistrationOtp(_phone.text.trim());
                      if (!context.mounted) return;
                      BkToast.success(
                        context,
                        'Kode aktivasi sudah dikirim ulang',
                      );
                    } catch (e) {
                      if (mounted) _err('Gagal kirim ulang kode', '$e');
                    } finally {
                      if (mounted) setState(() => _busy = false);
                    }
                  },
            child: Text(
              'Kirim ulang kode',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ],
    );
  }
}

/// Label seksi form (mis. "Wajib") dengan garis halus mengisi sisa lebar —
/// penanda kelompok field yang ringan, bukan kartu.
class _GroupLabel extends StatelessWidget {
  const _GroupLabel(this.text);
  final String text;
  @override
  Widget build(BuildContext context) {
    return Row(children: [
      Text(text.toUpperCase(),
          style: BKText.small.copyWith(
              color: BK.ink3, fontWeight: FontWeight.w800, letterSpacing: 1)),
      const SizedBox(width: 10),
      const Expanded(child: Divider(height: 1, color: BK.line)),
    ]);
  }
}

/// Melengkapi login Google customer yang belum tertaut: minta nomor WhatsApp
/// (→ /customer/google/claim, backend kirim OTP) lalu verifikasi OTP → masuk.
class CustomerGoogleClaimScreen extends StatefulWidget {
  const CustomerGoogleClaimScreen({
    super.key,
    required this.claimToken,
    this.suggestedName,
  });
  final String claimToken;
  final String? suggestedName;

  @override
  State<CustomerGoogleClaimScreen> createState() =>
      CustomerGoogleClaimScreenState();
}

class CustomerGoogleClaimScreenState extends State<CustomerGoogleClaimScreen> {
  late final TextEditingController _name = TextEditingController(
    text: widget.suggestedName ?? '',
  );
  final _phone = TextEditingController();
  final _otp = TextEditingController();
  bool _sent = false;
  bool _busy = false;
  bool _otpError = false;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _otp.dispose();
    super.dispose();
  }

  void _err(String title, [String? sub]) => BkStatus.sheet<void>(
    context,
    kind: BkStatusKind.error,
    title: title,
    message: sub,
    primaryLabel: 'Coba lagi',
  );

  Future<void> _claim() async {
    if (_phone.text.trim().length < 8) {
      _err('Nomor WhatsApp belum benar');
      return;
    }
    setState(() => _busy = true);
    try {
      await context.read<AuthController>().customerGoogleClaim(
        claimToken: widget.claimToken,
        phone: _phone.text.trim(),
        name: _name.text.trim().isEmpty ? null : _name.text.trim(),
      );
      if (!mounted) return;
      setState(() => _sent = true);
      BkToast.success(context, 'Kode OTP dikirim ke WhatsApp');
    } catch (e) {
      if (mounted) _err('Gagal menautkan Google', '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verify() async {
    if (_otp.text.trim().length < 6) {
      setState(() => _otpError = true);
      return;
    }
    final auth = context.read<AuthController>();
    final ok = await auth.verifyCustomerOtp(
      phone: _phone.text.trim(),
      code: _otp.text.trim(),
    );
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).popUntil((r) => r.isFirst);
    } else {
      setState(() => _otpError = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final submitting = context.watch<AuthController>().submitting;
    return BkAuthScaffold(
      heroAsset: 'assets/mascot/auth_customer.webp',
      title: _sent ? 'Verifikasi nomor' : 'Satu langkah lagi',
      subtitle: _sent
          ? 'Masukkan kode OTP yang dikirim ke ${_phone.text.trim()}.'
          : 'Tautkan nomor WhatsApp-mu.',
      showBack: true,
      fields: [
        if (!_sent) ...[
          BkAuthField(
            controller: _name,
            label: 'Nama lengkap',
            icon: Icons.person_outline,
            keyboardType: TextInputType.name,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.name],
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _phone,
            label: 'Nomor WhatsApp',
            icon: Icons.phone_outlined,
            keyboardType: TextInputType.phone,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.telephoneNumber],
            onSubmitted: _busy ? null : _claim,
          ),
          const SizedBox(height: 16),
          BkAuthButton(label: 'Kirim OTP', loading: _busy, onPressed: _claim),
        ] else ...[
          Text(
            'Masukkan 6 digit kode dari WhatsApp',
            textAlign: TextAlign.center,
            style: BKText.bodySm.copyWith(color: BK.ink3),
          ),
          const SizedBox(height: 12),
          BkOtpField(
            controller: _otp,
            length: 6,
            hasError: _otpError,
            enabled: !submitting,
            onChanged: (_) {
              if (_otpError) setState(() => _otpError = false);
            },
            onCompleted: submitting ? null : (_) => _verify(),
          ),
          if (_otpError) ...[
            const SizedBox(height: 10),
            Text(
              'Kode salah atau kedaluwarsa. Coba lagi atau kirim ulang.',
              textAlign: TextAlign.center,
              style: BKText.bodySm.copyWith(color: BK.crit),
            ),
          ],
          const SizedBox(height: 16),
          BkAuthButton(
            label: 'Verifikasi & masuk',
            loading: submitting,
            onPressed: _verify,
          ),
        ],
      ],
    );
  }
}

/// Lupa password pelanggan via WhatsApp OTP: nomor WA → kode OTP + password
/// baru → selesai. Fully in-app (identitas utama customer = nomor WA).
class CustomerForgotPasswordScreen extends StatefulWidget {
  const CustomerForgotPasswordScreen({super.key});
  @override
  State<CustomerForgotPasswordScreen> createState() =>
      _CustomerForgotPasswordScreenState();
}

class _CustomerForgotPasswordScreenState
    extends State<CustomerForgotPasswordScreen> {
  final _phone = TextEditingController();
  final _otp = TextEditingController();
  final _newPass = TextEditingController();
  bool _sent = false;
  bool _busy = false;
  bool _otpError = false;

  @override
  void dispose() {
    _phone.dispose();
    _otp.dispose();
    _newPass.dispose();
    super.dispose();
  }

  void _err(String title, [String? sub]) => BkStatus.sheet<void>(
    context,
    kind: BkStatusKind.error,
    title: title,
    message: sub,
    primaryLabel: 'Coba lagi',
  );

  Future<void> _request() async {
    if (_phone.text.trim().length < 8) {
      _err('Nomor WhatsApp belum benar');
      return;
    }
    setState(() => _busy = true);
    try {
      await context.read<AuthController>().requestCustomerPasswordReset(
        _phone.text.trim(),
      );
      if (!mounted) return;
      setState(() => _sent = true);
      BkToast.success(context, 'Kode reset dikirim ke WhatsApp');
    } catch (e) {
      if (mounted) _err('Gagal mengirim kode', '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verify() async {
    if (_otp.text.trim().length < 6) {
      setState(() => _otpError = true);
      return;
    }
    if (_newPass.text.length < 6) {
      _err('Password baru minimal 6 karakter');
      return;
    }
    setState(() => _busy = true);
    try {
      await context.read<AuthController>().verifyCustomerPasswordReset(
        phone: _phone.text.trim(),
        code: _otp.text.trim(),
        newPassword: _newPass.text,
      );
      if (!mounted) return;
      BkToast.success(context, 'Password diperbarui. Silakan masuk.');
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() => _otpError = true);
        _err('Gagal reset password', '$e');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return BkAuthScaffold(
      heroAsset: 'assets/mascot/auth_customer.webp',
      title: 'Lupa password',
      subtitle: _sent
          ? 'Kode WhatsApp + password baru.'
          : 'Kami kirim kode reset ke WhatsApp kamu.',
      pose: MascotPose.thinking,
      showBack: true,
      fields: [
        if (!_sent) ...[
          BkAuthField(
            controller: _phone,
            label: 'Nomor WhatsApp',
            icon: Icons.phone_outlined,
            keyboardType: TextInputType.phone,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.telephoneNumber],
            onSubmitted: _busy ? null : _request,
          ),
          const SizedBox(height: 16),
          BkAuthButton(
            label: 'Kirim kode',
            loading: _busy,
            onPressed: _request,
          ),
        ] else ...[
          Text(
            'Masukkan 6 digit kode dari WhatsApp',
            textAlign: TextAlign.center,
            style: BKText.bodySm.copyWith(color: BK.ink3),
          ),
          const SizedBox(height: 12),
          BkOtpField(
            controller: _otp,
            length: 6,
            hasError: _otpError,
            enabled: !_busy,
            autofocus: false,
            onChanged: (_) {
              if (_otpError) setState(() => _otpError = false);
            },
          ),
          if (_otpError) ...[
            const SizedBox(height: 10),
            Text(
              'Kode salah atau kedaluwarsa. Coba lagi atau kirim ulang.',
              textAlign: TextAlign.center,
              style: BKText.bodySm.copyWith(color: BK.crit),
            ),
          ],
          const SizedBox(height: 12),
          BkAuthField(
            controller: _newPass,
            label: 'Password baru (min. 6)',
            icon: Icons.lock_outline,
            isPassword: true,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.newPassword],
            onSubmitted: _busy ? null : _verify,
          ),
          const SizedBox(height: 16),
          BkAuthButton(
            label: 'Simpan password',
            loading: _busy,
            onPressed: _verify,
          ),
          TextButton(
            onPressed: _busy
                ? null
                : () async {
                    setState(() => _busy = true);
                    try {
                      await _request();
                    } finally {
                      if (mounted) setState(() => _busy = false);
                    }
                  },
            child: Text(
              'Kirim ulang kode',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ],
    );
  }
}

/// Tombol "Lanjutkan dengan Google" pelanggan yang mandiri — mengelola loading
/// & seluruh alur (sign-in → login/daftar → claim WA bila akun baru). Dipakai
/// di CustomerAuthScreen maupun Landing. Google **login = register**: akun baru
/// otomatis dibuat backend saat pertama kali.
class CustomerGoogleButton extends StatefulWidget {
  const CustomerGoogleButton({super.key});
  @override
  State<CustomerGoogleButton> createState() => _CustomerGoogleButtonState();
}

class _CustomerGoogleButtonState extends State<CustomerGoogleButton> {
  bool _busy = false;

  Future<void> _run() async {
    setState(() => _busy = true);
    try {
      final idToken = await GoogleAuthService.signInIdToken();
      if (idToken == null || !mounted) return; // dibatalkan
      final outcome = await context.read<AuthController>().customerGoogleLogin(
        idToken,
      );
      if (!mounted) return;
      if (outcome.isAuthenticated) {
        Navigator.of(context).popUntil((r) => r.isFirst);
      } else {
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => CustomerGoogleClaimScreen(
              claimToken: outcome.claimToken ?? '',
              suggestedName: outcome.suggestedName,
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Google Sign-In gagal',
          message: '$e',
          primaryLabel: 'Tutup',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!AppConfig.googleEnabled) return const SizedBox.shrink();
    return BkGoogleButton(loading: _busy, onPressed: _run);
  }
}
