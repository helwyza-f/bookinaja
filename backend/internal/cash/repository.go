package cash

import (
	"context"
	"database/sql"
	"errors"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	"github.com/helwiza/backend/internal/platform/audit"
)

type Repository struct {
	db *sqlx.DB
}

func NewRepository(db *sqlx.DB) *Repository {
	return &Repository{db: db}
}

func (r *Repository) LogAudit(ctx context.Context, tenantID uuid.UUID, actorUserID *uuid.UUID, action, resourceType string, resourceID *uuid.UUID, metadata map[string]any) {
	audit.Log(ctx, r.db, tenantID, actorUserID, action, resourceType, resourceID, metadata)
}

// --- Settings (disimpan di kolom tenants) ---

func (r *Repository) GetSettings(ctx context.Context, tenantID uuid.UUID) (Settings, error) {
	var s Settings
	err := r.db.GetContext(ctx, &s, `
		SELECT cash_drawer_enabled, cash_drawer_pin, cash_drawer_open_on_cash,
		       cash_drawer_open_on_print, cash_session_enabled,
		       cash_session_require_daily_close, cash_drawer_pin_code,
		       manager_pin_actions
		FROM tenants WHERE id = $1`, tenantID)
	return s, err
}

// SetManagerPinActions menyimpan daftar aksi berpelindung PIN Manajer.
func (r *Repository) SetManagerPinActions(ctx context.Context, tenantID uuid.UUID, actions string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE tenants SET manager_pin_actions = $2 WHERE id = $1`, tenantID, actions)
	return err
}

// SetDrawerPin menyimpan (atau menghapus bila code kosong) hash PIN laci kas.
func (r *Repository) SetDrawerPin(ctx context.Context, tenantID uuid.UUID, code string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE tenants SET cash_drawer_pin_code = $2 WHERE id = $1`, tenantID, code)
	return err
}

// OwnerPasswordHash mengambil hash password pemilik untuk verifikasi reset PIN.
// Prioritas accountID (login akun bisnis); fallback userID (users per-tenant).
// Return "" (tanpa error) bila tak ada baris/hash - ditangani pemanggil.
func (r *Repository) OwnerPasswordHash(ctx context.Context, accountID, userID *uuid.UUID) (string, error) {
	var hash string
	if accountID != nil {
		err := r.db.GetContext(ctx, &hash,
			`SELECT COALESCE(password_hash, '') FROM accounts WHERE id = $1`, *accountID)
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		return hash, err
	}
	if userID != nil {
		err := r.db.GetContext(ctx, &hash,
			`SELECT COALESCE(password, '') FROM users WHERE id = $1`, *userID)
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		return hash, err
	}
	return "", nil
}

func (r *Repository) UpdateSettings(ctx context.Context, tenantID uuid.UUID, s Settings) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE tenants SET
			cash_drawer_enabled = $2,
			cash_drawer_pin = $3,
			cash_drawer_open_on_cash = $4,
			cash_drawer_open_on_print = $5,
			cash_session_enabled = $6,
			cash_session_require_daily_close = $7
		WHERE id = $1`,
		tenantID, s.DrawerEnabled, s.DrawerPin, s.DrawerOpenOnCash, s.DrawerOpenOnPrint, s.SessionEnabled, s.RequireDailyClose)
	return err
}

// GetTenantTimezone mengembalikan timezone IANA tenant (fallback Asia/Jakarta).
func (r *Repository) GetTenantTimezone(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var tz string
	err := r.db.GetContext(ctx, &tz,
		`SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Asia/Jakarta') FROM tenants WHERE id = $1`, tenantID)
	if err != nil {
		return "Asia/Jakarta", err
	}
	return tz, nil
}

// --- Sessions ---

// CurrentSession mengembalikan shift terbuka tenant, atau nil bila tak ada.
func (r *Repository) CurrentSession(ctx context.Context, tenantID uuid.UUID) (*Session, error) {
	var s Session
	err := r.db.GetContext(ctx, &s, `
		SELECT * FROM cash_sessions
		WHERE tenant_id = $1 AND status = 'open'
		ORDER BY opened_at DESC LIMIT 1`, tenantID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &s, nil
}

// PreviousSessionClose = waktu tutup sesi terakhir tenant SEBELUM [before]
// (biasanya opened_at sesi berjalan). Dipakai menandai celah tanpa-sesi untuk
// atribusi penjualan tunai yang terjadi saat kas belum dibuka.
func (r *Repository) PreviousSessionClose(ctx context.Context, tenantID uuid.UUID, before time.Time) (*time.Time, error) {
	var t sql.NullTime
	err := r.db.GetContext(ctx, &t, `
		SELECT MAX(closed_at) FROM cash_sessions
		WHERE tenant_id = $1 AND closed_at IS NOT NULL AND closed_at <= $2`, tenantID, before)
	if err != nil {
		return nil, err
	}
	if !t.Valid {
		return nil, nil
	}
	return &t.Time, nil
}

func (r *Repository) GetSession(ctx context.Context, tenantID, id uuid.UUID) (*Session, error) {
	var s Session
	err := r.db.GetContext(ctx, &s, `
		SELECT * FROM cash_sessions WHERE id = $1 AND tenant_id = $2 LIMIT 1`, id, tenantID)
	if err != nil {
		return nil, err
	}
	return &s, nil
}

// OpenSession menyisipkan shift baru. Unique index mencegah shift ganda; error
// pelanggaran unik dipetakan ke ErrSessionAlreadyOpen oleh service.
func (r *Repository) OpenSession(ctx context.Context, s Session) (*Session, error) {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO cash_sessions (id, tenant_id, opened_by, opening_float, status, opened_at, note)
		VALUES (:id, :tenant_id, :opened_by, :opening_float, 'open', :opened_at, :note)`, s)
	if err != nil {
		return nil, err
	}
	return &s, nil
}

// CloseSession menyetel counted/variance/expected & status closed dalam satu update.
func (r *Repository) CloseSession(ctx context.Context, tenantID, id uuid.UUID, closedBy uuid.UUID, expected, counted, variance int64, note string) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE cash_sessions SET
			status = 'closed',
			closed_by = $3,
			expected_amount = $4,
			counted_amount = $5,
			variance = $6,
			closed_at = NOW(),
			note = CASE WHEN $7 <> '' THEN $7 ELSE note END
		WHERE id = $1 AND tenant_id = $2 AND status = 'open'`,
		id, tenantID, closedBy, expected, counted, variance, note)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return errors.New("shift tidak ditemukan atau sudah ditutup")
	}
	return nil
}

// AdjustCount membetulkan hitung fisik (counted) & variance pada shift yang
// SUDAH DITUTUP - mis. owner salah ketik uang laci saat closing. Expected tak
// diubah (itu angka server-authoritative dari movements). Catatan ditimpa bila
// diberikan.
func (r *Repository) AdjustCount(ctx context.Context, tenantID, id uuid.UUID, counted, variance int64, note string) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE cash_sessions SET
			counted_amount = $3,
			variance = $4,
			note = CASE WHEN $5 <> '' THEN $5 ELSE note END
		WHERE id = $1 AND tenant_id = $2 AND status = 'closed'`,
		id, tenantID, counted, variance, note)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return errors.New("shift tidak ditemukan atau belum ditutup")
	}
	return nil
}

// --- Movements ---

func (r *Repository) AddMovement(ctx context.Context, m Movement) (*Movement, error) {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO cash_movements (id, session_id, tenant_id, kind, amount, booking_id, reason, created_by, created_at)
		VALUES (:id, :session_id, :tenant_id, :kind, :amount, :booking_id, :reason, :created_by, :created_at)`, m)
	if err != nil {
		return nil, err
	}
	return &m, nil
}

func (r *Repository) SessionTotals(ctx context.Context, sessionID uuid.UUID) (Totals, error) {
	var t Totals
	err := r.db.GetContext(ctx, &t, `
		SELECT
			COALESCE(SUM(amount) FILTER (WHERE kind = 'sale'), 0)      AS sales,
			COALESCE(SUM(amount) FILTER (WHERE kind = 'cash_in'), 0)   AS cash_in,
			COALESCE(SUM(amount) FILTER (WHERE kind = 'cash_out'), 0)  AS cash_out,
			COALESCE(SUM(amount) FILTER (WHERE kind = 'refund'), 0)    AS refund,
			COALESCE(COUNT(*) FILTER (WHERE kind = 'drawer_open'), 0)  AS drawer_open
		FROM cash_movements WHERE session_id = $1`, sessionID)
	return t, err
}

// SessionCashReceipts = total penerimaan TUNAI pada rentang [start,end) dari
// order/booking yang MASIH HIDUP (deleted_at IS NULL). Ini sumber kebenaran
// untuk "penjualan tunai" laci - menggantikan SUM(cash_movements kind='sale')
// yang tak mengenal penghapusan. Konsekuensinya: order yang dihapus dianggap
// TAK PERNAH masuk kas (tak dihitung di "kas seharusnya", tanpa ledger keluar),
// konsisten dengan Laporan & per-metode yang juga memfilter deleted_at IS NULL.
// "Tunai" = metode dgn code/provider/verification_type = 'cash'.
func (r *Repository) SessionCashReceipts(ctx context.Context, tenantID uuid.UUID, start, end time.Time) (int64, error) {
	var total int64
	err := r.db.GetContext(ctx, &total, `
		WITH paid AS (
			SELECT e.method_code AS method_code, e.amount AS amount
			FROM sales_order_events e
			JOIN sales_orders so ON so.id = e.sales_order_id AND so.deleted_at IS NULL
			WHERE e.tenant_id = $1 AND e.event_type = 'payment'
			  AND e.created_at >= $2 AND e.created_at < $3
			UNION ALL
			SELECT a.method_code AS method_code, a.amount AS amount
			FROM booking_payment_attempts a
			JOIN bookings b ON b.id = a.booking_id AND b.deleted_at IS NULL
			WHERE a.tenant_id = $1 AND a.status = 'verified'
			  AND COALESCE(a.verified_at, a.created_at) >= $2
			  AND COALESCE(a.verified_at, a.created_at) < $3
		)
		SELECT COALESCE(SUM(paid.amount), 0)
		FROM paid
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = $1 AND pm.code = paid.method_code
		WHERE LOWER(paid.method_code) = 'cash'
		   OR LOWER(COALESCE(pm.provider, '')) = 'cash'
		   OR LOWER(COALESCE(pm.verification_type, '')) = 'cash'`, tenantID, start, end)
	return total, err
}

// SessionSalesBreakdown mengagregasi item terjual pada shift, mengembalikan dua
// himpunan: (all) SEMUA metode pada rentang [start,end), dan (cash) subset yang
// di-settle TUNAI di sesi ini (entitas yang punya cash_movement kind='sale').
// Tiap himpunan gabungan Produk (sales_order_items) + Resource (bookings) →
// mode-aware otomatis (yang tak ada tak muncul). Order/booking dibatalkan dibuang.
// SessionSales = detail item terjual pada rentang shift [start,end), SEMUA
// metode. Gabungan Produk (sales_order_items) + Resource (bookings→resources),
// mode-aware (yang tak ada tak muncul). Order/booking dibatalkan dibuang.
func (r *Repository) SessionSales(ctx context.Context, tenantID uuid.UUID, start, end time.Time) ([]SessionSaleLine, error) {
	// Metode per item = metode pembayaran terbesar entitasnya (order/booking).
	products := `
		WITH order_method AS (
			SELECT sales_order_id, method_code,
			       ROW_NUMBER() OVER (PARTITION BY sales_order_id ORDER BY amount DESC) rn
			FROM sales_order_events
			WHERE tenant_id = $1 AND event_type = 'payment'
		)
		SELECT i.item_name AS name, MIN(i.item_type) AS type,
		       COALESCE(NULLIF(BTRIM(pm.display_name), ''), om.method_code, '') AS method,
		       COALESCE(SUM(i.quantity),0) AS qty, COALESCE(SUM(i.subtotal),0)::bigint AS amount
		FROM sales_order_items i JOIN sales_orders o ON o.id = i.sales_order_id
		LEFT JOIN order_method om ON om.sales_order_id = o.id AND om.rn = 1
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = $1 AND pm.code = om.method_code
		WHERE o.tenant_id = $1 AND o.deleted_at IS NULL AND o.created_at >= $2 AND o.created_at < $3 AND o.status <> 'cancelled'
		GROUP BY i.item_name, method`
	resources := `
		WITH booking_method AS (
			SELECT booking_id, method_code,
			       ROW_NUMBER() OVER (PARTITION BY booking_id ORDER BY amount DESC) rn
			FROM booking_payment_attempts
			WHERE tenant_id = $1 AND status = 'verified'
		)
		SELECT COALESCE(NULLIF(BTRIM(r.name), ''), 'Resource') AS name, 'resource' AS type,
		       COALESCE(NULLIF(BTRIM(pm.display_name), ''), bm.method_code, '') AS method,
		       COUNT(*) AS qty, COALESCE(SUM(b.grand_total),0)::bigint AS amount
		FROM bookings b LEFT JOIN resources r ON r.id = b.resource_id
		LEFT JOIN booking_method bm ON bm.booking_id = b.id AND bm.rn = 1
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = $1 AND pm.code = bm.method_code
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL AND b.created_at >= $2 AND b.created_at < $3 AND b.status <> 'cancelled'
		GROUP BY r.name, method`
	return r.unionSaleLines(ctx, products, resources, tenantID, start, end)
}

// SessionPayments = penerimaan shift PER METODE pada rentang [start,end).
// Menyatukan pembayaran POS (sales_order_events) & booking (booking_payment_
// attempts terverifikasi) - sama sumber dgn Laporan, tapi di-scope ke shift.
func (r *Repository) SessionPayments(ctx context.Context, tenantID uuid.UUID, start, end time.Time) ([]PaymentLine, error) {
	lines := []PaymentLine{}
	if err := r.db.SelectContext(ctx, &lines, `
		WITH paid AS (
			SELECT e.method_code AS method_code, e.amount AS amount
			FROM sales_order_events e
			JOIN sales_orders so ON so.id = e.sales_order_id AND so.deleted_at IS NULL
			WHERE e.tenant_id = $1 AND e.event_type = 'payment'
			  AND e.created_at >= $2 AND e.created_at < $3
			UNION ALL
			SELECT a.method_code AS method_code, a.amount AS amount
			FROM booking_payment_attempts a
			JOIN bookings b ON b.id = a.booking_id AND b.deleted_at IS NULL
			WHERE a.tenant_id = $1 AND a.status = 'verified'
			  AND COALESCE(a.verified_at, a.created_at) >= $2
			  AND COALESCE(a.verified_at, a.created_at) < $3
		)
		SELECT paid.method_code AS method_code,
		       COALESCE(NULLIF(BTRIM(pm.display_name), ''), paid.method_code) AS label,
		       COALESCE(SUM(paid.amount), 0) AS amount
		FROM paid
		LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = $1 AND pm.code = paid.method_code
		GROUP BY paid.method_code, label
		HAVING COALESCE(SUM(paid.amount), 0) <> 0
		ORDER BY amount DESC`, tenantID, start, end); err != nil {
		return nil, err
	}
	return lines, nil
}

// unionSaleLines menjalankan query produk + resource dgn [args] yang sama, lalu
// menggabung & mengurut (amount desc, nama asc).
func (r *Repository) unionSaleLines(ctx context.Context, productSQL, resourceSQL string, args ...any) ([]SessionSaleLine, error) {
	var prod []SessionSaleLine
	if err := r.db.SelectContext(ctx, &prod, productSQL, args...); err != nil {
		return nil, err
	}
	var res []SessionSaleLine
	if err := r.db.SelectContext(ctx, &res, resourceSQL, args...); err != nil {
		return nil, err
	}
	lines := make([]SessionSaleLine, 0, len(prod)+len(res))
	lines = append(lines, prod...)
	lines = append(lines, res...)
	sort.SliceStable(lines, func(i, j int) bool {
		if lines[i].Amount != lines[j].Amount {
			return lines[i].Amount > lines[j].Amount
		}
		return lines[i].Name < lines[j].Name
	})
	return lines, nil
}

// SessionMovements = feed "Riwayat Mutasi" shift. Mutasi laci asli (kas
// masuk/keluar, buka laci) dari cash_movements; baris "Penjualan" DISINTESIS
// dari penerimaan tunai order HIDUP (deleted_at IS NULL) pada window shift -
// bukan dari cash_movements kind='sale'. Jadi order dihapus otomatis hilang
// dari feed, konsisten dgn total "penjualan tunai" (lihat SessionCashReceipts).
func (r *Repository) SessionMovements(ctx context.Context, tenantID, sessionID uuid.UUID) ([]Movement, error) {
	var out []Movement
	const zeroUUID = "00000000-0000-0000-0000-000000000000"
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, session_id, tenant_id, kind, amount, booking_id, reason, created_by, created_by_name, created_at FROM (
			-- Mutasi laci asli (buka laci, kas masuk/keluar manual). 'sale' lama
			-- di cash_movements sengaja DIBUANG → digantikan sintesis dari order.
			SELECT cm.id, cm.session_id, cm.tenant_id, cm.kind, cm.amount,
			       cm.booking_id, cm.reason, cm.created_by,
			       COALESCE(cbu.name, '') AS created_by_name, cm.created_at
			FROM cash_movements cm
			LEFT JOIN users cbu ON cbu.id = cm.created_by
			WHERE cm.session_id = $1 AND cm.tenant_id = $2 AND cm.kind <> 'sale'
			UNION ALL
			-- Penjualan tunai POS (order hidup) dalam window shift.
			SELECT e.id, s.id AS session_id, e.tenant_id, 'sale'::varchar AS kind, e.amount,
			       NULL::uuid AS booking_id, ''::text AS reason,
			       '` + zeroUUID + `'::uuid AS created_by, ''::text AS created_by_name, e.created_at
			FROM cash_sessions s
			JOIN sales_order_events e ON e.tenant_id = s.tenant_id AND e.event_type = 'payment'
			  AND e.created_at >= s.opened_at AND e.created_at < COALESCE(s.closed_at, now())
			JOIN sales_orders so ON so.id = e.sales_order_id AND so.deleted_at IS NULL
			LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = s.tenant_id AND pm.code = e.method_code
			WHERE s.id = $1 AND s.tenant_id = $2
			  AND (LOWER(e.method_code) = 'cash' OR LOWER(COALESCE(pm.provider, '')) = 'cash' OR LOWER(COALESCE(pm.verification_type, '')) = 'cash')
			UNION ALL
			-- Penjualan tunai booking (booking hidup) dalam window shift.
			SELECT a.id, s.id AS session_id, a.tenant_id, 'sale'::varchar AS kind, a.amount,
			       a.booking_id, ''::text AS reason,
			       '` + zeroUUID + `'::uuid AS created_by, ''::text AS created_by_name, COALESCE(a.verified_at, a.created_at) AS created_at
			FROM cash_sessions s
			JOIN booking_payment_attempts a ON a.tenant_id = s.tenant_id AND a.status = 'verified'
			  AND COALESCE(a.verified_at, a.created_at) >= s.opened_at AND COALESCE(a.verified_at, a.created_at) < COALESCE(s.closed_at, now())
			JOIN bookings b ON b.id = a.booking_id AND b.deleted_at IS NULL
			LEFT JOIN tenant_payment_methods pm2 ON pm2.tenant_id = s.tenant_id AND pm2.code = a.method_code
			WHERE s.id = $1 AND s.tenant_id = $2
			  AND (LOWER(a.method_code) = 'cash' OR LOWER(COALESCE(pm2.provider, '')) = 'cash' OR LOWER(COALESCE(pm2.verification_type, '')) = 'cash')
		) x
		ORDER BY created_at ASC`, sessionID, tenantID)
	return out, err
}

// ListSessions mengembalikan sesi kas pada rentang [start, end) (UTC), terbaru
// dulu, lengkap dengan agregat mutasi & nama staff. Untuk riwayat Rekap Kas.
func (r *Repository) ListSessions(ctx context.Context, tenantID uuid.UUID, start, end time.Time) ([]SessionHistoryRow, error) {
	var out []SessionHistoryRow
	err := r.db.SelectContext(ctx, &out, `
		SELECT
			s.id,
			s.opening_float,
			-- expected/variance otoritatif (recompute dari penjualan tunai order
			-- hidup); fallback ke nilai tersimpan bila belum ada hitung fisik.
			(s.opening_float + COALESCE(cs.sales, 0) + COALESCE(m.cash_in, 0) - COALESCE(m.cash_out, 0) - COALESCE(m.refund, 0)) AS expected_amount,
			s.counted_amount,
			CASE WHEN s.counted_amount IS NOT NULL
				THEN s.counted_amount - (s.opening_float + COALESCE(cs.sales, 0) + COALESCE(m.cash_in, 0) - COALESCE(m.cash_out, 0) - COALESCE(m.refund, 0))
				ELSE s.variance END                         AS variance,
			s.status,
			s.opened_at,
			s.closed_at,
			COALESCE(s.note, '')                            AS note,
			COALESCE(ou.name, '')                           AS opened_by_name,
			COALESCE(cu.name, '')                           AS closed_by_name,
			COALESCE(cs.sales, 0)                           AS sales,
			COALESCE(m.cash_in, 0)                          AS cash_in,
			COALESCE(m.cash_out, 0)                         AS cash_out,
			COALESCE(m.refund, 0)                           AS refund,
			COALESCE(cs.txn, 0)                             AS txn_count,
			-- expected/variance TAMPILAN pakai penjualan tunai otoritatif (order
			-- hidup) → sesi lama yg menghitung order terhapus ikut terkoreksi.
			(s.opening_float + COALESCE(cs.sales, 0) + COALESCE(m.cash_in, 0) - COALESCE(m.cash_out, 0) - COALESCE(m.refund, 0)) AS expected_live
		FROM cash_sessions s
		LEFT JOIN users ou ON ou.id = s.opened_by
		LEFT JOIN users cu ON cu.id = s.closed_by
		LEFT JOIN (
			SELECT session_id,
				COALESCE(SUM(amount) FILTER (WHERE kind = 'cash_in'), 0) AS cash_in,
				COALESCE(SUM(amount) FILTER (WHERE kind = 'cash_out'), 0) AS cash_out,
				COALESCE(SUM(amount) FILTER (WHERE kind = 'refund'), 0) AS refund
			FROM cash_movements GROUP BY session_id
		) m ON m.session_id = s.id
		-- Penjualan tunai otoritatif per sesi: penerimaan tunai order HIDUP pada
		-- window shift (sama definisi dgn SessionCashReceipts). Order dihapus tak
		-- terhitung (tak kenal cash_movements yg tak kenal penghapusan).
		LEFT JOIN LATERAL (
			SELECT COALESCE(SUM(p.amount), 0) AS sales, COUNT(*) AS txn FROM (
				SELECT e.amount
				FROM sales_order_events e
				JOIN sales_orders so ON so.id = e.sales_order_id AND so.deleted_at IS NULL
				LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = $1 AND pm.code = e.method_code
				WHERE e.tenant_id = $1 AND e.event_type = 'payment'
				  AND (LOWER(e.method_code) = 'cash' OR LOWER(COALESCE(pm.provider, '')) = 'cash' OR LOWER(COALESCE(pm.verification_type, '')) = 'cash')
				  AND e.created_at >= s.opened_at AND e.created_at < COALESCE(s.closed_at, now())
				UNION ALL
				SELECT a.amount
				FROM booking_payment_attempts a
				JOIN bookings b ON b.id = a.booking_id AND b.deleted_at IS NULL
				LEFT JOIN tenant_payment_methods pm2 ON pm2.tenant_id = $1 AND pm2.code = a.method_code
				WHERE a.tenant_id = $1 AND a.status = 'verified'
				  AND (LOWER(a.method_code) = 'cash' OR LOWER(COALESCE(pm2.provider, '')) = 'cash' OR LOWER(COALESCE(pm2.verification_type, '')) = 'cash')
				  AND COALESCE(a.verified_at, a.created_at) >= s.opened_at AND COALESCE(a.verified_at, a.created_at) < COALESCE(s.closed_at, now())
			) p
		) cs ON TRUE
		WHERE s.tenant_id = $1 AND s.opened_at >= $2 AND s.opened_at < $3
		ORDER BY s.opened_at DESC`, tenantID, start, end)
	return out, err
}

// --- Daily report (standalone, tak bergantung sesi kas) ---

// DailyReport merakit ringkasan penjualan pada rentang [start, end) (UTC, sudah
// dihitung dari business-day tenant). Penerimaan dari sales_order_events
// (event_type='payment'); produk dari sales_order_items; hitungan transaksi dari
// sales_orders. Order berstatus 'cancelled' dikecualikan.
func (r *Repository) DailyReport(ctx context.Context, tenantID uuid.UUID, start, end time.Time) (*DailyReport, error) {
	rep := &DailyReport{Payments: []PaymentLine{}, Products: []ProductLine{}}

	// 1. Penerimaan per metode bayar, MENYATUKAN dua sumber (otomatis mode-aware:
	//    pos_only → hanya baris sales; booking_only → hanya baris booking):
	//    - POS/menu: sales_order_events(event_type='payment'), waktu = created_at.
	//    - Booking: booking_payment_attempts terverifikasi, waktu = verified_at.
	if err := r.db.SelectContext(ctx, &rep.Payments, `
		WITH paid AS (
			SELECT e.method_code AS method_code, e.amount AS amount
			FROM sales_order_events e
			JOIN sales_orders so ON so.id = e.sales_order_id AND so.deleted_at IS NULL
			WHERE e.tenant_id = $1
			  AND e.event_type = 'payment'
			  AND e.created_at >= $2 AND e.created_at < $3
			UNION ALL
			SELECT a.method_code AS method_code, a.amount AS amount
			FROM booking_payment_attempts a
			JOIN bookings b ON b.id = a.booking_id AND b.deleted_at IS NULL
			WHERE a.tenant_id = $1
			  AND a.status = 'verified'
			  AND COALESCE(a.verified_at, a.created_at) >= $2
			  AND COALESCE(a.verified_at, a.created_at) < $3
		)
		SELECT
			paid.method_code AS method_code,
			COALESCE(NULLIF(BTRIM(pm.display_name), ''), paid.method_code) AS label,
			COALESCE(SUM(paid.amount), 0) AS amount
		FROM paid
		LEFT JOIN tenant_payment_methods pm
			ON pm.tenant_id = $1 AND pm.code = paid.method_code
		GROUP BY paid.method_code, label
		HAVING COALESCE(SUM(paid.amount), 0) <> 0
		ORDER BY amount DESC`, tenantID, start, end); err != nil {
		return nil, err
	}
	for _, p := range rep.Payments {
		rep.TotalReceived += p.Amount
	}

	// 2. Produk/menu terjual (kuantitas), kecuali order dibatalkan.
	if err := r.db.SelectContext(ctx, &rep.Products, `
		SELECT i.item_name AS name, COALESCE(SUM(i.quantity), 0) AS qty
		FROM sales_order_items i
		JOIN sales_orders o ON o.id = i.sales_order_id
		WHERE o.tenant_id = $1
		  AND o.deleted_at IS NULL
		  AND o.created_at >= $2 AND o.created_at < $3
		  AND o.status <> 'cancelled'
		GROUP BY i.item_name
		ORDER BY qty DESC, name ASC`, tenantID, start, end); err != nil {
		return nil, err
	}
	for _, p := range rep.Products {
		rep.TotalItems += p.Qty
	}

	// 3. Hitungan transaksi (sales + booking): terbayar penuh (paid/settled) vs
	//    masih menunggak. Order/booking dibatalkan dikecualikan. Bucket per
	//    created_at record (mode-aware: sumber yang tak dipakai menghasilkan 0).
	var counts struct {
		Done   int64 `db:"done"`
		Unpaid int64 `db:"unpaid"`
	}
	if err := r.db.GetContext(ctx, &counts, `
		WITH tx AS (
			SELECT payment_status, status, created_at
			FROM sales_orders WHERE tenant_id = $1 AND deleted_at IS NULL
			UNION ALL
			SELECT payment_status, status, created_at
			FROM bookings WHERE tenant_id = $1 AND deleted_at IS NULL
		)
		SELECT
			COUNT(*) FILTER (WHERE payment_status IN ('paid', 'settled')) AS done,
			COUNT(*) FILTER (WHERE payment_status NOT IN ('paid', 'settled', 'cancelled')) AS unpaid
		FROM tx
		WHERE created_at >= $2 AND created_at < $3
		  AND status <> 'cancelled'`, tenantID, start, end); err != nil {
		return nil, err
	}
	rep.TransactionsDone = counts.Done
	rep.TransactionsUnpaid = counts.Unpaid

	return rep, nil
}

// OpenBills - order kasir yang masih terbuka (open / menunggu bayar / sudah
// dibayar tapi belum ditutup) + jumlah pembayaran yang menunggu verifikasi.
func (r *Repository) OpenBills(ctx context.Context, tenantID uuid.UUID) (OpenBillsSummary, error) {
	out := OpenBillsSummary{Items: []OpenBill{}}
	if err := r.db.SelectContext(ctx, &out.Items, `
		SELECT so.id, so.order_number, so.status, so.created_at,
			COALESCE(NULLIF(res.name, ''), NULLIF(c.name, ''), '') AS label,
			COALESCE(so.grand_total, 0)::bigint AS total,
			COALESCE(so.balance_due, 0)::bigint AS balance_due
		FROM sales_orders so
		LEFT JOIN resources res ON res.id = so.resource_id
		LEFT JOIN customers c ON c.id = so.customer_id
		WHERE so.tenant_id = $1
		  AND so.deleted_at IS NULL
		  AND so.status IN ('open', 'pending_payment', 'paid')
		ORDER BY so.created_at ASC
		LIMIT 50`, tenantID); err != nil {
		return out, err
	}
	for _, b := range out.Items {
		out.Count++
		out.Total += b.Total
		out.Outstanding += b.BalanceDue
	}
	if err := r.db.GetContext(ctx, &out.PendingVerification, `
		SELECT COUNT(*) FROM sales_order_payment_attempts pa
		JOIN sales_orders so ON so.id = pa.sales_order_id
		WHERE so.tenant_id = $1 AND so.deleted_at IS NULL
		  AND pa.status IN ('submitted', 'awaiting_verification')`, tenantID); err != nil {
		return out, err
	}
	return out, nil
}
