package cash

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

type Service struct {
	repo *Repository
}

func NewService(repo *Repository) *Service {
	return &Service{repo: repo}
}

var (
	ErrNoOpenSession      = errors.New("belum ada shift kas terbuka")
	ErrInvalidKind        = errors.New("jenis mutasi kas tidak valid")
	ErrInvalidAmount      = errors.New("jumlah harus lebih dari nol")
	ErrDailyCloseRequired = errors.New("tutup buku sesi kemarin dulu sebelum mencatat kas")
)

// --- Settings ---

func (s *Service) GetSettings(ctx context.Context, tenantID uuid.UUID) (Settings, error) {
	st, err := s.repo.GetSettings(ctx, tenantID)
	if err != nil {
		return st, err
	}
	fillPinInfo(&st)
	return st, nil
}

// fillPinInfo mengisi PinSet/PinLength dari hash tersimpan (hash tetap json:"-").
func fillPinInfo(st *Settings) {
	st.PinSet = strings.TrimSpace(st.PinCode) != ""
	st.Actions = parseManagerPinActions(st.ActionsRaw)
	st.PinLength = 0
	if st.PinSet {
		st.PinLength = 6
		if parts := strings.Split(st.PinCode, ":"); len(parts) == 3 && parts[0] == "4" {
			st.PinLength = 4
		}
	}
}

func (s *Service) UpdateSettings(ctx context.Context, tenantID uuid.UUID, actor *uuid.UUID, in Settings) (Settings, error) {
	// Pin laci hanya 2 atau 5 (beda merek); default aman 2.
	if in.DrawerPin != 5 {
		in.DrawerPin = 2
	}
	if err := s.repo.UpdateSettings(ctx, tenantID, in); err != nil {
		return Settings{}, err
	}
	s.repo.LogAudit(ctx, tenantID, actor, "cash_settings_updated", "cash_settings", nil, map[string]any{
		"drawer_enabled":      in.DrawerEnabled,
		"session_enabled":     in.SessionEnabled,
		"require_daily_close": in.RequireDailyClose,
	})
	// PinCode TIDAK ditulis di sini (dikelola lewat SetDrawerPin). Kembalikan nilai
	// tersimpan agar klien tak salah mengira PIN terhapus oleh PUT setelan biasa.
	cur, err := s.repo.GetSettings(ctx, tenantID)
	if err == nil {
		in.PinCode = cur.PinCode
		in.ActionsRaw = cur.ActionsRaw
	}
	fillPinInfo(&in)
	return in, nil
}

var (
	ErrInvalidPin    = errors.New("PIN harus 4 atau 6 digit angka")
	ErrWrongPassword = errors.New("password salah")
	ErrNoPassword    = errors.New("akun ini tak punya password untuk verifikasi")
	ErrWrongPin      = errors.New("PIN salah")
	ErrPinLocked     = errors.New("terlalu banyak percobaan PIN salah, coba lagi beberapa menit lagi")
)

// Pembatas percobaan PIN per tenant (in-memory): 5 salah → kunci 5 menit.
// Mencegah tebak 10^4/10^6 kombinasi lewat endpoint verify.
const (
	pinMaxFails   = 5
	pinLockWindow = 5 * time.Minute
)

type pinAttempt struct {
	fails       int
	lockedUntil time.Time
}

var (
	pinAttemptsMu sync.Mutex
	pinAttempts   = map[uuid.UUID]*pinAttempt{}
)

func clearPinAttempts(tenantID uuid.UUID) {
	pinAttemptsMu.Lock()
	delete(pinAttempts, tenantID)
	pinAttemptsMu.Unlock()
}

// VerifyDrawerPin mencocokkan pin dgn hash tersimpan. Tanpa PIN tersimpan selalu
// lolos. Salah berturut-turut dibatasi (ErrPinLocked).
func (s *Service) VerifyDrawerPin(ctx context.Context, tenantID uuid.UUID, pin string) error {
	cur, err := s.repo.GetSettings(ctx, tenantID)
	if err != nil {
		return err
	}
	code := strings.TrimSpace(cur.PinCode)
	if code == "" {
		return nil
	}
	pinAttemptsMu.Lock()
	defer pinAttemptsMu.Unlock()
	a := pinAttempts[tenantID]
	if a != nil && time.Now().Before(a.lockedUntil) {
		return ErrPinLocked
	}
	if parts := strings.Split(code, ":"); len(parts) == 3 && parts[1] != "" {
		sum := sha256.Sum256([]byte(parts[1] + strings.TrimSpace(pin)))
		if subtle.ConstantTimeCompare([]byte(hex.EncodeToString(sum[:])), []byte(strings.ToLower(parts[2]))) == 1 {
			delete(pinAttempts, tenantID)
			return nil
		}
	}
	if a == nil {
		a = &pinAttempt{}
		pinAttempts[tenantID] = a
	}
	a.fails++
	if a.fails >= pinMaxFails {
		a.fails = 0
		a.lockedUntil = time.Now().Add(pinLockWindow)
		return ErrPinLocked
	}
	return ErrWrongPin
}

// ResetDrawerPin menghapus PIN laci setelah verifikasi password pemilik - jalur
// "lupa PIN". Hanya dipanggil untuk role owner (gerbang di handler). [accountID]
// (login akun) diprioritaskan; fallback [userID] (login staf/owner per-tenant).
func (s *Service) ResetDrawerPin(ctx context.Context, tenantID uuid.UUID, actor, accountID, userID *uuid.UUID, password string) error {
	password = strings.TrimSpace(password)
	if password == "" {
		return ErrWrongPassword
	}
	hash, err := s.repo.OwnerPasswordHash(ctx, accountID, userID)
	if err != nil {
		return err
	}
	if strings.TrimSpace(hash) == "" {
		return ErrNoPassword
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)); err != nil {
		return ErrWrongPassword
	}
	if err := s.repo.SetDrawerPin(ctx, tenantID, ""); err != nil {
		return err
	}
	clearPinAttempts(tenantID)
	s.repo.LogAudit(ctx, tenantID, actor, "cash_drawer_pin_reset", "cash_settings", nil, nil)
	return nil
}

// SetDrawerPin menetapkan PIN laci kas (atau menghapusnya bila pin kosong).
// PIN di-hash "saltHex:sha256Hex(salt||pin)" - verifikasi di perangkat agar buka
// laci tetap jalan saat offline. PIN hanya angka 4–6 digit.
func (s *Service) SetDrawerPin(ctx context.Context, tenantID uuid.UUID, actor *uuid.UUID, pin, currentPin string) error {
	// Bila PIN sudah ada, ubah/hapus WAJIB menyertakan PIN lama yang benar -
	// diverifikasi di server (bukan di perangkat) agar tak bisa dibypass via API.
	if err := s.VerifyDrawerPin(ctx, tenantID, currentPin); err != nil {
		return err
	}
	pin = strings.TrimSpace(pin)
	if pin == "" {
		if err := s.repo.SetDrawerPin(ctx, tenantID, ""); err != nil {
			return err
		}
		s.repo.LogAudit(ctx, tenantID, actor, "cash_drawer_pin_cleared", "cash_settings", nil, nil)
		return nil
	}
	if len(pin) != 4 && len(pin) != 6 {
		return ErrInvalidPin
	}
	for _, c := range pin {
		if c < '0' || c > '9' {
			return ErrInvalidPin
		}
	}
	saltBytes := make([]byte, 8)
	if _, err := rand.Read(saltBytes); err != nil {
		return err
	}
	salt := hex.EncodeToString(saltBytes)
	sum := sha256.Sum256([]byte(salt + pin))
	// Format "len:salt:hash" - len (4/6) dipakai klien untuk auto-submit saat
	// digit penuh (tanpa tombol OK).
	code := strconv.Itoa(len(pin)) + ":" + salt + ":" + hex.EncodeToString(sum[:])
	if err := s.repo.SetDrawerPin(ctx, tenantID, code); err != nil {
		return err
	}
	s.repo.LogAudit(ctx, tenantID, actor, "cash_drawer_pin_set", "cash_settings", nil, nil)
	return nil
}

// --- Daily report ---

// DailyReport mengembalikan ringkasan penjualan satu business-day tenant. dateStr
// kosong = hari ini (timezone tenant). Format dateStr: YYYY-MM-DD.
func (s *Service) DailyReport(ctx context.Context, tenantID uuid.UUID, dateStr string) (*DailyReport, error) {
	tz, _ := s.repo.GetTenantTimezone(ctx, tenantID)
	loc, err := time.LoadLocation(strings.TrimSpace(tz))
	if err != nil {
		loc = time.FixedZone("WIB", 7*60*60)
	}

	const day = "2006-01-02"
	var d time.Time
	if strings.TrimSpace(dateStr) == "" {
		now := time.Now().In(loc)
		d = time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	} else {
		parsed, perr := time.ParseInLocation(day, strings.TrimSpace(dateStr), loc)
		if perr != nil {
			return nil, errors.New("format tanggal harus YYYY-MM-DD")
		}
		d = parsed
	}
	start := d
	end := d.AddDate(0, 0, 1)

	rep, err := s.repo.DailyReport(ctx, tenantID, start, end)
	if err != nil {
		return nil, err
	}
	rep.Date = d.Format(day)
	return rep, nil
}

// ListSessions mengembalikan riwayat sesi kas untuk sebuah bulan (monthStr =
// "YYYY-MM"; kosong = bulan berjalan) dalam timezone tenant. Untuk halaman
// riwayat "Rekap Kas & Shift".
func (s *Service) ListSessions(ctx context.Context, tenantID uuid.UUID, monthStr string) ([]SessionHistoryRow, error) {
	tz, _ := s.repo.GetTenantTimezone(ctx, tenantID)
	loc, err := time.LoadLocation(strings.TrimSpace(tz))
	if err != nil {
		loc = time.FixedZone("WIB", 7*60*60)
	}
	now := time.Now().In(loc)
	var start time.Time
	if strings.TrimSpace(monthStr) == "" {
		start = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc)
	} else {
		parsed, perr := time.ParseInLocation("2006-01", strings.TrimSpace(monthStr), loc)
		if perr != nil {
			return nil, errors.New("format bulan harus YYYY-MM")
		}
		start = time.Date(parsed.Year(), parsed.Month(), 1, 0, 0, 0, 0, loc)
	}
	end := start.AddDate(0, 1, 0)
	return s.repo.ListSessions(ctx, tenantID, start.UTC(), end.UTC())
}

// --- Sessions ---

// CurrentSessionView mengembalikan shift terbuka (dengan ringkasan) atau nil.
func (s *Service) CurrentSessionView(ctx context.Context, tenantID uuid.UUID) (*SessionView, error) {
	sess, err := s.repo.CurrentSession(ctx, tenantID)
	if err != nil || sess == nil {
		return nil, err
	}
	return s.buildView(ctx, sess)
}

func (s *Service) buildView(ctx context.Context, sess *Session) (*SessionView, error) {
	totals, err := s.repo.SessionTotals(ctx, sess.ID)
	if err != nil {
		return nil, err
	}
	// Rentang shift [opened_at, closed_at/now).
	end := time.Now()
	if sess.ClosedAt != nil {
		end = *sess.ClosedAt
	}
	// "Penjualan tunai" laci = penerimaan tunai dari order HIDUP (deleted_at IS
	// NULL), bukan SUM(cash_movements kind='sale') yg tak kenal penghapusan.
	// Order dihapus dianggap tak pernah masuk kas (lihat SessionCashReceipts).
	cashSales, err := s.repo.SessionCashReceipts(ctx, sess.TenantID, sess.OpenedAt, end)
	if err != nil {
		return nil, err
	}
	totals.Sales = cashSales
	// Tunai di luar sesi (celah sebelum shift dibuka) masuk laci → bagian dari
	// "kas seharusnya" agar rekonsiliasi tak menampilkan surplus misterius.
	unrecorded := s.unrecordedCashSales(ctx, sess)
	expected := sess.OpeningFloat + cashSales + totals.CashIn - totals.CashOut - totals.Refund + unrecorded
	payments, err := s.repo.SessionPayments(ctx, sess.TenantID, sess.OpenedAt, end)
	if err != nil {
		return nil, err
	}
	sales, err := s.repo.SessionSales(ctx, sess.TenantID, sess.OpenedAt, end)
	if err != nil {
		return nil, err
	}
	view := &SessionView{
		Session:             *sess,
		Totals:              totals,
		Expected:            expected,
		NeedsDailyClose:     s.computeNeedsDailyClose(ctx, sess),
		Stale:               s.computeStale(ctx, sess),
		Payments:            payments,
		Sales:               sales,
		UnrecordedCashSales: unrecorded,
	}
	// Sesi tertutup: selaraskan expected & selisih TAMPILAN dgn angka otoritatif
	// (recompute), agar sesi lama yg terlanjur tersimpan dgn penjualan tunai
	// menggelembung (menghitung order yg kemudian dihapus) ikut terkoreksi tanpa
	// migrasi data. Nilai tersimpan di DB tetap sbg jejak.
	if sess.CountedAmount != nil {
		v := *sess.CountedAmount - expected
		view.ExpectedAmount = expected
		view.Variance = &v
	}
	return view, nil
}

// unrecordedCashSales: total penerimaan TUNAI pada celah [tutup sesi
// sebelumnya, buka sesi ini) - penjualan tunai saat tak ada sesi terbuka, yang
// tak menjadi cash_movement. Diatribusikan ke tutup buku sesi ini.
func (s *Service) unrecordedCashSales(ctx context.Context, sess *Session) int64 {
	prev, err := s.repo.PreviousSessionClose(ctx, sess.TenantID, sess.OpenedAt)
	if err != nil || prev == nil || !prev.Before(sess.OpenedAt) {
		return 0
	}
	lines, err := s.repo.SessionPayments(ctx, sess.TenantID, *prev, sess.OpenedAt)
	if err != nil {
		return 0
	}
	var total int64
	for _, p := range lines {
		if p.MethodCode == "cash" {
			total += p.Amount
		}
	}
	return total
}

// computeStale: sesi terbuka yang dibuka pada hari kalender sebelumnya (business-day
// timezone tenant), TERLEPAS dari setelan wajib-tutup-harian. Untuk sesi tertutup
// selalu false. Dipakai untuk awareness (badge/prompt), bukan gerbang enforcement.
func (s *Service) computeStale(ctx context.Context, sess *Session) bool {
	if sess.Status != "open" {
		return false
	}
	settings, err := s.repo.GetSettings(ctx, sess.TenantID)
	if err != nil || !settings.SessionEnabled {
		return false
	}
	return s.sessionOpenedBeforeToday(ctx, sess)
}

// computeNeedsDailyClose: sesi basi + owner mewajibkan tutup buku harian → dipakai
// sebagai gerbang enforcement (blokir kas masuk/keluar manual). Untuk sesi yang
// sudah tertutup selalu false.
func (s *Service) computeNeedsDailyClose(ctx context.Context, sess *Session) bool {
	if sess.Status != "open" {
		return false
	}
	settings, err := s.repo.GetSettings(ctx, sess.TenantID)
	if err != nil || !settings.SessionEnabled || !settings.RequireDailyClose {
		return false
	}
	return s.sessionOpenedBeforeToday(ctx, sess)
}

// sessionOpenedBeforeToday: hari kalender dibukanya sesi < hari ini (timezone tenant).
func (s *Service) sessionOpenedBeforeToday(ctx context.Context, sess *Session) bool {
	tz, _ := s.repo.GetTenantTimezone(ctx, sess.TenantID)
	loc, err := time.LoadLocation(strings.TrimSpace(tz))
	if err != nil {
		loc = time.FixedZone("WIB", 7*60*60)
	}
	const day = "2006-01-02"
	openedDay := sess.OpenedAt.In(loc).Format(day)
	today := time.Now().In(loc).Format(day)
	return openedDay < today
}

func (s *Service) OpenSession(ctx context.Context, tenantID, openedBy uuid.UUID, openingFloat int64, note string) (*SessionView, error) {
	if openingFloat < 0 {
		return nil, ErrInvalidAmount
	}
	// Cegah shift ganda lebih awal (unique index tetap jadi jaring pengaman).
	if existing, _ := s.repo.CurrentSession(ctx, tenantID); existing != nil {
		return nil, errors.New("masih ada shift kas terbuka; tutup dulu sebelum membuka yang baru")
	}
	sess := Session{
		ID:           uuid.New(),
		TenantID:     tenantID,
		OpenedBy:     openedBy,
		OpeningFloat: openingFloat,
		Status:       "open",
		OpenedAt:     time.Now(),
		Note:         strings.TrimSpace(note),
	}
	created, err := s.repo.OpenSession(ctx, sess)
	if err != nil {
		return nil, errors.New("gagal membuka shift; mungkin sudah ada shift terbuka")
	}
	s.repo.LogAudit(ctx, tenantID, &openedBy, "cash_session_opened", "cash_session", &created.ID,
		map[string]any{"opening_float": openingFloat})
	return s.buildView(ctx, created)
}

// CloseSession menghitung expected (server-authoritative) & variance, lalu tutup.
func (s *Service) CloseSession(ctx context.Context, tenantID, closedBy uuid.UUID, countedAmount int64, note string) (*SessionView, error) {
	sess, err := s.repo.CurrentSession(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if sess == nil {
		return nil, ErrNoOpenSession
	}
	totals, err := s.repo.SessionTotals(ctx, sess.ID)
	if err != nil {
		return nil, err
	}
	// Penjualan tunai otoritatif (order hidup), konsisten dgn buildView - order
	// yg dihapus tak dihitung masuk kas. Window = [opened_at, sekarang) krn sesi
	// baru akan ditutup (closed_at di-set oleh repo.CloseSession setelah ini).
	cashSales, err := s.repo.SessionCashReceipts(ctx, sess.TenantID, sess.OpenedAt, time.Now())
	if err != nil {
		return nil, err
	}
	// Konsisten dgn buildView: tunai di luar sesi ikut "kas seharusnya".
	expected := sess.OpeningFloat + cashSales + totals.CashIn - totals.CashOut - totals.Refund + s.unrecordedCashSales(ctx, sess)
	variance := countedAmount - expected
	if err := s.repo.CloseSession(ctx, tenantID, sess.ID, closedBy, expected, countedAmount, variance, strings.TrimSpace(note)); err != nil {
		return nil, err
	}
	// Catat bon yang masih terbuka saat shift ditutup (jejak audit; tak memblokir).
	meta := map[string]any{"expected": expected, "counted": countedAmount, "variance": variance}
	if ob, err := s.repo.OpenBills(ctx, tenantID); err == nil && (ob.Count > 0 || ob.PendingVerification > 0) {
		meta["open_bills"] = ob.Count
		meta["open_bills_outstanding"] = ob.Outstanding
		meta["pending_verification"] = ob.PendingVerification
	}
	s.repo.LogAudit(ctx, tenantID, &closedBy, "cash_session_closed", "cash_session", &sess.ID, meta)
	closed, err := s.repo.GetSession(ctx, tenantID, sess.ID)
	if err != nil {
		return nil, err
	}
	return s.buildView(ctx, closed)
}

// OpenBills - peringatan pra-tutup shift (bon terbuka & pembayaran menunggu verifikasi).
func (s *Service) OpenBills(ctx context.Context, tenantID uuid.UUID) (OpenBillsSummary, error) {
	return s.repo.OpenBills(ctx, tenantID)
}

// AdjustClosedCount membetulkan hitung fisik (counted) sebuah shift yang SUDAH
// ditutup - mis. owner salah ketik uang laci saat closing. Hanya counted & note
// yang berubah; expected tetap (angka server-authoritative). Variance dihitung
// ulang dari expected tersimpan. Semua perubahan diaudit.
func (s *Service) AdjustClosedCount(ctx context.Context, tenantID, actor, sessionID uuid.UUID, countedAmount int64, note string) (*SessionView, error) {
	if countedAmount < 0 {
		return nil, ErrInvalidAmount
	}
	sess, err := s.repo.GetSession(ctx, tenantID, sessionID)
	if err != nil {
		return nil, err
	}
	if sess.Status != "closed" {
		return nil, errors.New("hanya shift yang sudah ditutup yang bisa dikoreksi")
	}
	variance := countedAmount - sess.ExpectedAmount
	var prevCounted int64
	if sess.CountedAmount != nil {
		prevCounted = *sess.CountedAmount
	}
	if err := s.repo.AdjustCount(ctx, tenantID, sessionID, countedAmount, variance, strings.TrimSpace(note)); err != nil {
		return nil, err
	}
	s.repo.LogAudit(ctx, tenantID, &actor, "cash_session_count_adjusted", "cash_session", &sessionID,
		map[string]any{
			"expected":     sess.ExpectedAmount,
			"counted_old":  prevCounted,
			"counted_new":  countedAmount,
			"variance_new": variance,
			"note":         strings.TrimSpace(note),
		})
	fixed, err := s.repo.GetSession(ctx, tenantID, sessionID)
	if err != nil {
		return nil, err
	}
	return s.buildView(ctx, fixed)
}

// --- Movements ---

// RecordMovement mencatat mutasi kas. sale/cash_in/cash_out butuh shift terbuka.
// drawer_open selalu diaudit; movement-nya hanya dicatat bila ada shift terbuka
// (agar buka-laci manual tanpa shift tetap punya jejak audit).
func (s *Service) RecordMovement(ctx context.Context, tenantID, actor uuid.UUID, kind string, amount int64, bookingID *uuid.UUID, reason string) (*Movement, error) {
	kind = strings.TrimSpace(kind)
	switch kind {
	case KindSale, KindCashIn, KindCashOut, KindDrawerOpen:
	default:
		return nil, ErrInvalidKind
	}

	if kind == KindDrawerOpen {
		amount = 0
		// Buka laci selalu diaudit (peristiwa sensitif, anti kebocoran kas).
		s.repo.LogAudit(ctx, tenantID, &actor, "cash_drawer_opened", "cash_drawer", nil,
			map[string]any{"reason": strings.TrimSpace(reason)})
	} else if amount <= 0 {
		return nil, ErrInvalidAmount
	}

	sess, err := s.repo.CurrentSession(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if sess == nil {
		if kind == KindDrawerOpen {
			return nil, nil // tak ada shift → cukup audit, tanpa movement
		}
		return nil, ErrNoOpenSession
	}

	// Gerbang tutup-dulu (Level 1): pada sesi yang wajib ditutup harian & sudah
	// melewati batas hari, blokir kas masuk/keluar MANUAL agar kasir menutup dulu.
	// Sengaja TIDAK memblokir 'sale' (biar penjualan POS tak tersandera) maupun
	// 'drawer_open'.
	if (kind == KindCashIn || kind == KindCashOut) && s.computeNeedsDailyClose(ctx, sess) {
		return nil, ErrDailyCloseRequired
	}

	m := Movement{
		ID:        uuid.New(),
		SessionID: sess.ID,
		TenantID:  tenantID,
		Kind:      kind,
		Amount:    amount,
		BookingID: bookingID,
		Reason:    strings.TrimSpace(reason),
		CreatedBy: actor,
		CreatedAt: time.Now(),
	}
	created, err := s.repo.AddMovement(ctx, m)
	if err != nil {
		return nil, err
	}
	if kind == KindCashIn || kind == KindCashOut {
		s.repo.LogAudit(ctx, tenantID, &actor, "cash_movement_"+kind, "cash_movement", &created.ID,
			map[string]any{"amount": amount, "reason": m.Reason})
	}
	return created, nil
}

func (s *Service) SessionMovements(ctx context.Context, tenantID, sessionID uuid.UUID) ([]Movement, error) {
	return s.repo.SessionMovements(ctx, tenantID, sessionID)
}

func (s *Service) SessionReport(ctx context.Context, tenantID, sessionID uuid.UUID) (*SessionView, []Movement, error) {
	sess, err := s.repo.GetSession(ctx, tenantID, sessionID)
	if err != nil {
		return nil, nil, err
	}
	view, err := s.buildView(ctx, sess)
	if err != nil {
		return nil, nil, err
	}
	moves, err := s.repo.SessionMovements(ctx, tenantID, sessionID)
	if err != nil {
		return nil, nil, err
	}
	return view, moves, nil
}
