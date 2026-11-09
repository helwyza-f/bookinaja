// Package gcalendar menyinkronkan booking tenant ke Google Calendar milik owner.
//
// Model: owner menghubungkan akun Google (OAuth, scope calendar.app.created —
// non-sensitive, tanpa verifikasi). Bookinaja membuat SATU kalender sekunder
// "Bookinaja – <bisnis>" di akun itu; owner bisa membagikannya ke staf dari
// Google Calendar. Sinkron = rekonsiliasi per tenant: booking aktif dalam
// jendela waktu dibandingkan dgn peta booking_gcal_events (hash isi) → create /
// patch / delete event. Dipicu real-time (Kick) dari event booking + worker
// berkala sebagai jaring pengaman. Advisory lock per tenant mencegah dua
// instance (blue-green) menyinkron tenant yang sama bersamaan.
package gcalendar

import (
	"context"
	"crypto/hmac"
	"crypto/md5"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/paymentgateway"
	"github.com/helwiza/backend/internal/platform/wamsg"
	"github.com/jmoiron/sqlx"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
	"google.golang.org/api/calendar/v3"
	"google.golang.org/api/googleapi"
	"google.golang.org/api/option"
)

const (
	scopeCalendar = "https://www.googleapis.com/auth/calendar.app.created"
	scopeEmail    = "https://www.googleapis.com/auth/userinfo.email"
	CallbackPath  = "/api/v1/integrations/google-calendar/callback"
)

var (
	ErrNotConfigured = errors.New("integrasi Google Calendar belum dikonfigurasi di server")
	ErrNotConnected  = errors.New("Google Calendar belum terhubung")
	ErrBadState      = errors.New("tautan koneksi tidak valid atau kedaluwarsa")
)

type Connection struct {
	TenantID        uuid.UUID  `db:"tenant_id" json:"-"`
	GoogleEmail     string     `db:"google_email" json:"google_email"`
	RefreshTokenEnc []byte     `db:"refresh_token_enc" json:"-"`
	CalendarID      string     `db:"calendar_id" json:"calendar_id"`
	Status          string     `db:"status" json:"status"`
	LastError       string     `db:"last_error" json:"last_error"`
	LastSyncedAt    *time.Time `db:"last_synced_at" json:"last_synced_at"`
	CreatedAt       time.Time  `db:"created_at" json:"connected_at"`
}

type Service struct {
	db *sqlx.DB

	kickMu  sync.Mutex
	pending map[uuid.UUID]bool
}

func NewService(db *sqlx.DB) *Service {
	return &Service{db: db, pending: map[uuid.UUID]bool{}}
}

// Configured: client id & secret tersedia di env.
func Configured() bool {
	return strings.TrimSpace(os.Getenv("GOOGLE_CALENDAR_CLIENT_ID")) != "" &&
		strings.TrimSpace(os.Getenv("GOOGLE_CALENDAR_CLIENT_SECRET")) != "" &&
		paymentgateway.MasterKeyReady()
}

func oauthConfig(redirectURL string) *oauth2.Config {
	return &oauth2.Config{
		ClientID:     strings.TrimSpace(os.Getenv("GOOGLE_CALENDAR_CLIENT_ID")),
		ClientSecret: strings.TrimSpace(os.Getenv("GOOGLE_CALENDAR_CLIENT_SECRET")),
		Endpoint:     google.Endpoint,
		RedirectURL:  redirectURL,
		Scopes:       []string{scopeCalendar, scopeEmail},
	}
}

// --- state (anti-CSRF, ditandatangani HMAC JWT_SECRET) ---

type oauthState struct {
	TenantID uuid.UUID `json:"t"`
	UserID   string    `json:"u"`
	ReturnTo string    `json:"r"`
	Redirect string    `json:"d"`
	Force    bool      `json:"f,omitempty"`
	Exp      int64     `json:"e"`
}

func stateKey() []byte { return []byte("gcal:" + os.Getenv("JWT_SECRET")) }

func signState(st oauthState) string {
	raw, _ := json.Marshal(st)
	payload := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, stateKey())
	mac.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func parseState(s string) (oauthState, error) {
	var st oauthState
	parts := strings.Split(s, ".")
	if len(parts) != 2 {
		return st, ErrBadState
	}
	mac := hmac.New(sha256.New, stateKey())
	mac.Write([]byte(parts[0]))
	want := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(want), []byte(parts[1])) {
		return st, ErrBadState
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || json.Unmarshal(raw, &st) != nil {
		return st, ErrBadState
	}
	if time.Now().Unix() > st.Exp {
		return st, ErrBadState
	}
	return st, nil
}

// SafeReturnTo: hanya izinkan kembali ke domain bookinaja (atau localhost dev).
func SafeReturnTo(u string) string {
	u = strings.TrimSpace(u)
	low := strings.ToLower(u)
	for _, p := range []string{"https://", "http://localhost", "http://127.0.0.1"} {
		if strings.HasPrefix(low, p) {
			host := strings.TrimPrefix(strings.TrimPrefix(low, "https://"), "http://")
			if i := strings.IndexAny(host, "/?#"); i >= 0 {
				host = host[:i]
			}
			if host == "bookinaja.com" || strings.HasSuffix(host, ".bookinaja.com") ||
				strings.HasPrefix(host, "localhost") || strings.HasPrefix(host, "127.0.0.1") {
				return u
			}
		}
	}
	return ""
}

// AuthURL membuat URL persetujuan Google untuk tenant. Agar tak redundant:
//   - login_hint = akun Google yang terakhir terhubung, atau email login owner
//     (Google langsung memilih akun itu bila sedang login; "Gunakan akun lain"
//     tetap tersedia — akun kalender boleh beda dgn akun login Bookinaja);
//   - layar izin TIDAK dipaksa: Google cuma bertanya bila izin belum pernah
//     diberikan. Koneksi pertama pakai prompt=select_account supaya owner sadar
//     memilih akun mana. [force] (=prompt=consent) dipakai sbg fallback bila
//     Google tak mengirim refresh token.
func (s *Service) AuthURL(ctx context.Context, tenantID uuid.UUID, userID, accountID, returnTo, redirectURL string, force bool) (string, error) {
	if !Configured() {
		return "", ErrNotConfigured
	}
	st := signState(oauthState{
		TenantID: tenantID, UserID: userID, ReturnTo: SafeReturnTo(returnTo),
		Redirect: redirectURL, Force: force, Exp: time.Now().Add(15 * time.Minute).Unix(),
	})
	prevEmail := ""
	_ = s.db.QueryRowxContext(ctx, `SELECT google_email FROM tenant_google_calendar WHERE tenant_id=$1`, tenantID).Scan(&prevEmail)
	hint := strings.TrimSpace(prevEmail)
	if hint == "" {
		hint = s.ownerEmail(ctx, userID, accountID)
	}
	opts := []oauth2.AuthCodeOption{
		oauth2.AccessTypeOffline,
		oauth2.SetAuthURLParam("include_granted_scopes", "true"),
	}
	if hint != "" {
		opts = append(opts, oauth2.SetAuthURLParam("login_hint", hint))
	}
	switch {
	case force:
		opts = append(opts, oauth2.SetAuthURLParam("prompt", "consent"))
	case prevEmail == "":
		opts = append(opts, oauth2.SetAuthURLParam("prompt", "select_account"))
	}
	return oauthConfig(redirectURL).AuthCodeURL(st, opts...), nil
}

func (s *Service) ownerEmail(ctx context.Context, userID, accountID string) string {
	var email string
	if id, err := uuid.Parse(strings.TrimSpace(accountID)); err == nil {
		_ = s.db.QueryRowxContext(ctx, `SELECT COALESCE(email,'') FROM accounts WHERE id=$1`, id).Scan(&email)
	}
	if email == "" {
		if id, err := uuid.Parse(strings.TrimSpace(userID)); err == nil {
			_ = s.db.QueryRowxContext(ctx, `SELECT COALESCE(email,'') FROM users WHERE id=$1`, id).Scan(&email)
		}
	}
	return strings.TrimSpace(email)
}

// ErrNeedConsent: Google tak mengirim refresh token & tak ada token lama yang
// bisa dipakai → handler mengulang otomatis dgn prompt=consent.
type ErrNeedConsent struct{ URL string }

func (e *ErrNeedConsent) Error() string { return "perlu persetujuan ulang Google" }

// HandleCallback menukar code → token, membuat kalender, menyimpan koneksi.
// Mengembalikan returnTo (bisa kosong).
func (s *Service) HandleCallback(ctx context.Context, state, code string) (string, error) {
	st, err := parseState(state)
	if err != nil {
		return "", err
	}
	if !Configured() {
		return st.ReturnTo, ErrNotConfigured
	}
	cfg := oauthConfig(st.Redirect)
	tok, err := cfg.Exchange(ctx, code)
	if err != nil {
		return st.ReturnTo, fmt.Errorf("gagal menukar kode Google: %w", err)
	}
	client := cfg.Client(ctx, tok)
	email := fetchEmail(ctx, client)

	// Tanpa prompt=consent, Google tak mengirim refresh token untuk akun yang
	// sudah pernah memberi izin. Pakai token lama bila akunnya sama & koneksi
	// masih sehat (token error/dicabut jangan dipakai ulang); selain itu
	// ulang sekali dgn prompt=consent.
	refreshToken := tok.RefreshToken
	if refreshToken == "" {
		var oldEnc []byte
		var oldEmail string
		_ = s.db.QueryRowxContext(ctx, `SELECT refresh_token_enc, google_email FROM tenant_google_calendar WHERE tenant_id=$1 AND status='active'`, st.TenantID).Scan(&oldEnc, &oldEmail)
		if len(oldEnc) > 0 && email != "" && strings.EqualFold(oldEmail, email) {
			refreshToken, _ = paymentgateway.DecryptSecret(oldEnc)
		}
	}
	if refreshToken == "" {
		if st.Force {
			return st.ReturnTo, errors.New("Google tak mengirim refresh token — coba hubungkan ulang")
		}
		u, err := s.AuthURL(ctx, st.TenantID, st.UserID, "", st.ReturnTo, st.Redirect, true)
		if err != nil {
			return st.ReturnTo, err
		}
		return st.ReturnTo, &ErrNeedConsent{URL: u}
	}

	svc, err := calendar.NewService(ctx, option.WithHTTPClient(client))
	if err != nil {
		return st.ReturnTo, err
	}
	var tenantName, tz string
	_ = s.db.QueryRowxContext(ctx, `SELECT name, COALESCE(NULLIF(timezone,''),'Asia/Jakarta') FROM tenants WHERE id=$1`, st.TenantID).Scan(&tenantName, &tz)
	if tz == "" {
		tz = "Asia/Jakarta"
	}

	// Pakai ulang kalender lama bila tenant pernah terhubung dgn akun yang sama.
	var prevCal, prevEmail string
	_ = s.db.QueryRowxContext(ctx, `SELECT calendar_id, google_email FROM tenant_google_calendar WHERE tenant_id=$1`, st.TenantID).Scan(&prevCal, &prevEmail)
	calID := ""
	if prevCal != "" && strings.EqualFold(prevEmail, email) {
		if _, err := svc.Calendars.Get(prevCal).Context(ctx).Do(); err == nil {
			calID = prevCal
		}
	}
	if calID == "" {
		cal, err := svc.Calendars.Insert(&calendar.Calendar{
			Summary:     "Bookinaja – " + strings.TrimSpace(tenantName),
			Description: "Jadwal booking dari Bookinaja (sinkron otomatis). Jangan ubah event di sini — ubah dari aplikasi Bookinaja.",
			TimeZone:    tz,
		}).Context(ctx).Do()
		if err != nil {
			return st.ReturnTo, fmt.Errorf("gagal membuat kalender: %w", err)
		}
		calID = cal.Id
		// Kalender baru → peta event lama tak berlaku.
		_, _ = s.db.ExecContext(ctx, `DELETE FROM booking_gcal_events WHERE tenant_id=$1`, st.TenantID)
	}

	enc, err := paymentgateway.EncryptSecret(refreshToken)
	if err != nil {
		return st.ReturnTo, err
	}
	var connectedBy *uuid.UUID
	if id, err := uuid.Parse(st.UserID); err == nil && id != uuid.Nil {
		connectedBy = &id
	}
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO tenant_google_calendar (tenant_id, google_email, refresh_token_enc, calendar_id, status, last_error, connected_by, created_at, updated_at)
		VALUES ($1,$2,$3,$4,'active','',$5,NOW(),NOW())
		ON CONFLICT (tenant_id) DO UPDATE SET google_email=EXCLUDED.google_email,
			refresh_token_enc=EXCLUDED.refresh_token_enc, calendar_id=EXCLUDED.calendar_id,
			status='active', last_error='', connected_by=EXCLUDED.connected_by, updated_at=NOW()`,
		st.TenantID, email, enc, calID, connectedBy); err != nil {
		return st.ReturnTo, err
	}
	s.Kick(st.TenantID)
	return st.ReturnTo, nil
}

func fetchEmail(ctx context.Context, client *http.Client) string {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "https://www.googleapis.com/oauth2/v2/userinfo", nil)
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	var out struct {
		Email string `json:"email"`
	}
	_ = json.NewDecoder(res.Body).Decode(&out)
	return out.Email
}

func (s *Service) Get(ctx context.Context, tenantID uuid.UUID) (*Connection, error) {
	var c Connection
	err := s.db.GetContext(ctx, &c, `SELECT tenant_id, google_email, refresh_token_enc, calendar_id, status, last_error, last_synced_at, created_at
		FROM tenant_google_calendar WHERE tenant_id=$1`, tenantID)
	if err != nil {
		return nil, ErrNotConnected
	}
	return &c, nil
}

// Disconnect mencabut token (best-effort) & menghapus koneksi + peta event.
// Kalender di Google dibiarkan (milik owner).
func (s *Service) Disconnect(ctx context.Context, tenantID uuid.UUID) error {
	if c, err := s.Get(ctx, tenantID); err == nil {
		if rt, err := paymentgateway.DecryptSecret(c.RefreshTokenEnc); err == nil && rt != "" {
			req, _ := http.NewRequestWithContext(ctx, http.MethodPost, "https://oauth2.googleapis.com/revoke?token="+rt, nil)
			req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
			if res, err := http.DefaultClient.Do(req); err == nil {
				res.Body.Close()
			}
		}
	}
	_, _ = s.db.ExecContext(ctx, `DELETE FROM booking_gcal_events WHERE tenant_id=$1`, tenantID)
	_, err := s.db.ExecContext(ctx, `DELETE FROM tenant_google_calendar WHERE tenant_id=$1`, tenantID)
	return err
}

// --- sinkron ---

// Kick menjadwalkan sinkron tenant segera (debounce 3 dtk, non-blocking).
func (s *Service) Kick(tenantID uuid.UUID) {
	if s == nil || tenantID == uuid.Nil {
		return
	}
	s.kickMu.Lock()
	if s.pending[tenantID] {
		s.kickMu.Unlock()
		return
	}
	s.pending[tenantID] = true
	s.kickMu.Unlock()
	go func() {
		time.Sleep(3 * time.Second)
		s.kickMu.Lock()
		delete(s.pending, tenantID)
		s.kickMu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		if err := s.SyncTenant(ctx, tenantID); err != nil && !errors.Is(err, ErrNotConnected) {
			log.Printf("[gcal] sync tenant=%s: %v", tenantID, err)
		}
	}()
}

// KickString = Kick dgn tenant id string (dipakai hook reservation).
func (s *Service) KickString(tenantID string) {
	if id, err := uuid.Parse(strings.TrimSpace(tenantID)); err == nil {
		s.Kick(id)
	}
}

// StartWorker menjalankan rekonsiliasi semua tenant terhubung tiap [every].
func (s *Service) StartWorker(every time.Duration) {
	go func() {
		t := time.NewTicker(every)
		defer t.Stop()
		for range t.C {
			ctx, cancel := context.WithTimeout(context.Background(), every)
			var ids []uuid.UUID
			_ = s.db.SelectContext(ctx, &ids, `SELECT tenant_id FROM tenant_google_calendar WHERE status <> 'revoked'`)
			for _, id := range ids {
				if err := s.SyncTenant(ctx, id); err != nil && !errors.Is(err, ErrNotConnected) {
					log.Printf("[gcal] worker tenant=%s: %v", id, err)
				}
			}
			cancel()
		}
	}()
}

type bookingRow struct {
	ID            uuid.UUID `db:"id"`
	Status        string    `db:"status"`
	PaymentStatus string    `db:"payment_status"`
	StartTime     time.Time `db:"start_time"`
	EndTime       time.Time `db:"end_time"`
	GrandTotal    float64   `db:"grand_total"`
	BalanceDue    float64   `db:"balance_due"`
	ResourceName  string    `db:"resource_name"`
	CustomerName  string    `db:"customer_name"`
	CustomerPhone string    `db:"customer_phone"`
	Note          string    `db:"internal_note"`
}

type mapRow struct {
	BookingID   uuid.UUID `db:"booking_id"`
	EventID     string    `db:"event_id"`
	ContentHash string    `db:"content_hash"`
}

func statusLabel(st string) string {
	switch st {
	case "pending":
		return "Menunggu konfirmasi"
	case "confirmed":
		return "Terkonfirmasi"
	case "active", "ongoing":
		return "Sedang berjalan"
	case "completed":
		return "Selesai"
	case "":
		return "-"
	}
	return st
}

func (b bookingRow) paid() bool { return b.GrandTotal > 0 && b.BalanceDue <= 0 }

func (b bookingRow) payLabel() string {
	switch {
	case b.paid():
		return "Lunas"
	case b.PaymentStatus != "" && b.PaymentStatus != "unpaid" && b.PaymentStatus != "pending":
		return "DP masuk — sisa " + wamsg.Rupiah(b.BalanceDue)
	}
	return "Belum bayar"
}

func (b bookingRow) event(tz, slug string) *calendar.Event {
	// Ikon judul: ▶ berjalan, ✓ selesai, ⏳ HANYA bila menunggu & belum lunas
	// (booking lunas yang masih pending tak diberi jam pasir agar tak membingungkan).
	prefix := ""
	switch {
	case b.Status == "active" || b.Status == "ongoing":
		prefix = "▶ "
	case b.Status == "completed":
		prefix = "✓ "
	case b.Status == "pending" && !b.paid():
		prefix = "⏳ "
	}
	title := fmt.Sprintf("%s[%s] %s", prefix, strings.TrimSpace(b.ResourceName), strings.TrimSpace(b.CustomerName))
	desc := []string{
		"Pelanggan: " + strings.TrimSpace(b.CustomerName),
	}
	if p := strings.TrimSpace(b.CustomerPhone); p != "" {
		desc = append(desc, "WhatsApp: "+p)
	}
	desc = append(desc,
		"Total: "+wamsg.Rupiah(b.GrandTotal),
		"Pembayaran: "+b.payLabel(),
		"Status: "+statusLabel(b.Status),
	)
	if n := strings.TrimSpace(b.Note); n != "" {
		desc = append(desc, "Catatan: "+n)
	}
	if slug != "" {
		desc = append(desc, "", "Detail: "+tenantAdminURL(slug, "/admin/bookings/"+b.ID.String()))
	}
	return &calendar.Event{
		Summary:     title,
		Description: strings.Join(desc, "\n"),
		Start:       &calendar.EventDateTime{DateTime: b.StartTime.Format(time.RFC3339), TimeZone: tz},
		End:         &calendar.EventDateTime{DateTime: b.EndTime.Format(time.RFC3339), TimeZone: tz},
		ExtendedProperties: &calendar.EventExtendedProperties{
			Private: map[string]string{"bookinaja_booking_id": b.ID.String()},
		},
	}
}

func tenantAdminURL(slug, path string) string {
	root := strings.TrimSpace(os.Getenv("APP_ROOT_DOMAIN"))
	if root == "" {
		root = "bookinaja.com"
	}
	return "https://" + slug + "." + root + path
}

func (b bookingRow) hash() string {
	h := md5.Sum([]byte(fmt.Sprintf("v2|%s|%s|%s|%s|%.0f|%.0f|%s|%s|%s|%s", b.Status, b.PaymentStatus,
		b.StartTime.UTC().Format(time.RFC3339), b.EndTime.UTC().Format(time.RFC3339), b.GrandTotal, b.BalanceDue,
		b.ResourceName, b.CustomerName, b.CustomerPhone, b.Note)))
	return hex.EncodeToString(h[:])
}

// SyncTenant merekonsiliasi booking tenant (−1 hari … +120 hari) dgn kalender.
func (s *Service) SyncTenant(ctx context.Context, tenantID uuid.UUID) error {
	conn, err := s.db.Connx(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	// Advisory lock per tenant (sesi) — instance lain skip bila sedang jalan.
	lockKey := int64(binaryHash(tenantID))
	var got bool
	if err := conn.QueryRowxContext(ctx, `SELECT pg_try_advisory_lock($1)`, lockKey).Scan(&got); err != nil || !got {
		return nil
	}
	defer conn.ExecContext(context.Background(), `SELECT pg_advisory_unlock($1)`, lockKey)

	c, err := s.Get(ctx, tenantID)
	if err != nil {
		return err
	}
	rt, err := paymentgateway.DecryptSecret(c.RefreshTokenEnc)
	if err != nil {
		return s.fail(ctx, tenantID, "gagal membaca token: "+err.Error())
	}
	cfg := oauthConfig("")
	client := cfg.Client(ctx, &oauth2.Token{RefreshToken: rt})
	svc, err := calendar.NewService(ctx, option.WithHTTPClient(client))
	if err != nil {
		return s.fail(ctx, tenantID, err.Error())
	}

	var tz, slug string
	_ = s.db.QueryRowxContext(ctx, `SELECT COALESCE(NULLIF(timezone,''),'Asia/Jakarta'), slug FROM tenants WHERE id=$1`, tenantID).Scan(&tz, &slug)

	var rows []bookingRow
	if err := s.db.SelectContext(ctx, &rows, `
		SELECT b.id, COALESCE(b.status,'') AS status, COALESCE(b.payment_status,'') AS payment_status,
		       b.start_time, b.end_time, COALESCE(b.grand_total,0) AS grand_total, COALESCE(b.balance_due,0) AS balance_due,
		       COALESCE(r.name,'') AS resource_name, COALESCE(cu.name,'') AS customer_name,
		       COALESCE(cu.phone,'') AS customer_phone, COALESCE(b.internal_note,'') AS internal_note
		FROM bookings b
		LEFT JOIN resources r ON r.id = b.resource_id
		LEFT JOIN customers cu ON cu.id = b.customer_id
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL
		  AND COALESCE(b.status,'') NOT IN ('cancelled','expired','no_show')
		  AND b.end_time > NOW() - INTERVAL '1 day'
		  AND b.start_time < NOW() + INTERVAL '120 days'`, tenantID); err != nil {
		return err
	}
	var maps []mapRow
	if err := s.db.SelectContext(ctx, &maps, `SELECT booking_id, event_id, content_hash FROM booking_gcal_events WHERE tenant_id=$1`, tenantID); err != nil {
		return err
	}
	mapped := make(map[uuid.UUID]mapRow, len(maps))
	for _, m := range maps {
		mapped[m.BookingID] = m
	}
	keep := make(map[uuid.UUID]bool, len(rows))
	cal := c.CalendarID

	for _, b := range rows {
		keep[b.ID] = true
		h := b.hash()
		m, ok := mapped[b.ID]
		if ok && m.ContentHash == h {
			continue
		}
		ev := b.event(tz, slug)
		if ok {
			if _, err := svc.Events.Update(cal, m.EventID, ev).Context(ctx).Do(); err != nil {
				if isGone(err) {
					ok = false // event dihapus manual di Google → buat ulang
				} else {
					return s.handleAPIErr(ctx, tenantID, err)
				}
			}
		}
		if !ok {
			created, err := svc.Events.Insert(cal, ev).Context(ctx).Do()
			if err != nil {
				return s.handleAPIErr(ctx, tenantID, err)
			}
			m.EventID = created.Id
		}
		if _, err := s.db.ExecContext(ctx, `
			INSERT INTO booking_gcal_events (booking_id, tenant_id, event_id, content_hash, synced_at)
			VALUES ($1,$2,$3,$4,NOW())
			ON CONFLICT (booking_id) DO UPDATE SET event_id=EXCLUDED.event_id, content_hash=EXCLUDED.content_hash, synced_at=NOW()`,
			b.ID, tenantID, m.EventID, h); err != nil {
			return err
		}
	}

	// Booking yang batal/dihapus/hilang dari jendela → hapus event. Booking yang
	// sudah lewat (selesai) tetap dibiarkan di kalender sebagai riwayat.
	for id, m := range mapped {
		if keep[id] {
			continue
		}
		var gone bool
		_ = s.db.QueryRowxContext(ctx, `SELECT NOT EXISTS (SELECT 1 FROM bookings WHERE id=$1 AND deleted_at IS NULL
			AND COALESCE(status,'') NOT IN ('cancelled','expired','no_show'))`, id).Scan(&gone)
		if !gone {
			continue // cuma keluar jendela waktu (sudah lewat) — biarkan
		}
		if err := svc.Events.Delete(cal, m.EventID).Context(ctx).Do(); err != nil && !isGone(err) {
			return s.handleAPIErr(ctx, tenantID, err)
		}
		_, _ = s.db.ExecContext(ctx, `DELETE FROM booking_gcal_events WHERE booking_id=$1`, id)
	}

	_, _ = s.db.ExecContext(ctx, `UPDATE tenant_google_calendar SET status='active', last_error='', last_synced_at=NOW(), updated_at=NOW() WHERE tenant_id=$1`, tenantID)
	return nil
}

func isGone(err error) bool {
	var gerr *googleapi.Error
	return errors.As(err, &gerr) && (gerr.Code == http.StatusNotFound || gerr.Code == http.StatusGone)
}

func (s *Service) handleAPIErr(ctx context.Context, tenantID uuid.UUID, err error) error {
	msg := err.Error()
	var rerr *oauth2.RetrieveError
	if errors.As(err, &rerr) || strings.Contains(msg, "invalid_grant") {
		msg = "Akses Google dicabut atau kedaluwarsa — hubungkan ulang Google Calendar."
	} else if isGone(err) {
		msg = "Kalender Bookinaja tidak ditemukan di Google (mungkin dihapus) — hubungkan ulang."
	}
	return s.fail(ctx, tenantID, msg)
}

func (s *Service) fail(ctx context.Context, tenantID uuid.UUID, msg string) error {
	if len(msg) > 400 {
		msg = msg[:400]
	}
	_, _ = s.db.ExecContext(ctx, `UPDATE tenant_google_calendar SET status='error', last_error=$2, updated_at=NOW() WHERE tenant_id=$1`, tenantID, msg)
	return errors.New(msg)
}

func binaryHash(id uuid.UUID) uint32 {
	var h uint32 = 2166136261
	for _, b := range id {
		h ^= uint32(b)
		h *= 16777619
	}
	return h ^ 0x6763616c // "gcal"
}
