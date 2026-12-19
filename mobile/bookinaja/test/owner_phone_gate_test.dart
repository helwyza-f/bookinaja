import 'package:bookinaja/models/account.dart';
import 'package:bookinaja/repositories/auth_repository.dart';
import 'package:bookinaja/repositories/customer_auth_repository.dart';
import 'package:bookinaja/models/customer_account.dart';
import 'package:bookinaja/state/auth_controller.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Repo implements AuthRepository {
  _Repo(this.fetch);
  final Future<Account> Function() fetch;
  @override
  Future<RestoredSession?> restore() async =>
      const RestoredSession(Account(id: '', name: 'Tes', email: 'tes@example.com'), null);
  @override
  Future<Account> fetchAccount() => fetch();
  @override
  Future<void> updateAccountPhone(String phone) async {}
  @override
  dynamic noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

class _Customers implements CustomerAuthRepository {
  @override
  Future<CustomerAccount?> restore() async => null;
  @override
  dynamic noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  Account acc(String id, String phone) => Account(id: id, name: 'Tes', email: 'tes@example.com', phone: phone);

  Future<AuthController> boot(Future<Account> Function() fetch) async {
    SharedPreferences.setMockInitialValues({});
    final auth = AuthController(_Repo(fetch), _Customers());
    await auth.bootstrap();
    expect(auth.booting, isFalse);
    return auth;
  }

  test('akun tanpa nomor: tidak diminta saat boot, baru saat buat bisnis', () async {
    final auth = await boot(() async => acc('1', ''));
    expect(auth.needsPhone, isFalse);
    await auth.loadAccountPhone();
    expect(auth.needsPhone, isTrue);
    await auth.saveAccountPhone('6281234567890');
    expect(auth.needsPhone, isFalse);
    await auth.loadAccountPhone();
    expect(auth.needsPhone, isFalse);
  });

  test('nomor sudah ada: tidak diminta', () async {
    final auth = await boot(() async => acc('1', '6281234567890'));
    await auth.loadAccountPhone();
    expect(auth.needsPhone, isFalse);
    expect(auth.account?.phone, '6281234567890');
  });

  test('offline atau balasan rusak: tidak diminta', () async {
    for (final fetch in <Future<Account> Function()>[
      () async => throw Exception('offline'),
      () async => acc('', ''),
    ]) {
      final auth = await boot(fetch);
      await auth.loadAccountPhone();
      expect(auth.needsPhone, isFalse);
    }
  });
}
