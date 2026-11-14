package reservation

// Analitik lanjutan Fase 1 (Pro): heatmap hari×jam, utilisasi unit, kontribusi
// menu, pelanggan berisiko hilang, dan insight teks otomatis. Sumber transaksi
// = booking + order kasir (sales_orders) agar tenant POS-only ikut terisi.
// Insight dirangkai di server supaya web & mobile menampilkan kalimat sama.

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
)

type AnalyticsHeatCell struct {
	Dow     int     `db:"dow" json:"dow"`   // 0=Minggu..6=Sabtu (zona tenant)
	Hour    int     `db:"hour" json:"hour"` // 0..23
	Count   int     `db:"cnt" json:"count"`
	Revenue float64 `db:"revenue" json:"revenue"`
}

type AnalyticsUtilization struct {
	ResourceID  string  `db:"resource_id" json:"resource_id"`
	Name        string  `db:"name" json:"name"`
	Bookings    int     `db:"bookings" json:"bookings"`
	BookedHours float64 `db:"booked_hours" json:"booked_hours"`
	OpenHours   float64 `json:"open_hours"`
	Rate        float64 `json:"rate"` // 0..1
}

type AnalyticsMenuItem struct {
	Name        string   `db:"name" json:"name"`
	Qty         int      `db:"qty" json:"qty"`
	Revenue     float64  `db:"revenue" json:"revenue"`
	PrevRevenue float64  `db:"prev_revenue" json:"prev_revenue"`
	Share       float64  `json:"share"`                // 0..1 dari total omzet item
	ChangePct   *float64 `json:"change_pct,omitempty"` // nil bila periode lalu 0
}

type AnalyticsAtRiskCustomer struct {
	CustomerID string    `db:"customer_id" json:"customer_id"`
	Name       string    `db:"name" json:"name"`
	Phone      string    `db:"phone" json:"phone"`
	Visits     int       `db:"visits" json:"visits"`
	TotalSpent float64   `db:"total_spent" json:"total_spent"`
	LastVisit  time.Time `db:"last_visit" json:"last_visit"`
	DaysSince  int       `json:"days_since"`
}

var dowNames = map[int]string{0: "Minggu", 1: "Senin", 2: "Selasa", 3: "Rabu", 4: "Kamis", 5: "Jumat", 6: "Sabtu"}

// analyticsTxCTE: semua transaksi tenant (booking + order kasir) dlm satu
// bentuk (at, customer_id, amount). Booking batal/no-show hanya ikut bila uang
// hangus (dibayar, tak direfund) sebesar yg dibayar — selaras laporan.
const analyticsTxCTE = `
	tz AS (
		SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Asia/Jakarta') AS z FROM tenants WHERE id = $1 LIMIT 1
	),
	tx AS (
		SELECT COALESCE(b.start_time, b.created_at) AS at, b.customer_id,
			(CASE WHEN b.status IN ('no_show', 'cancelled', 'rejected') THEN COALESCE(b.paid_amount, 0)
				ELSE COALESCE(b.grand_total, 0) END)::float8 AS amount
		FROM bookings b
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL
			AND (b.status NOT IN ('cancelled', 'rejected')
				OR (COALESCE(b.paid_amount, 0) > 0 AND NOT COALESCE(b.needs_refund, false)))
		UNION ALL
		SELECT so.created_at AS at, so.customer_id, COALESCE(so.grand_total, 0)::float8 AS amount
		FROM sales_orders so
		WHERE so.tenant_id = $1 AND so.deleted_at IS NULL AND so.status <> 'cancelled'
	)`

func (r *Repository) loadAnalyticsInsights(ctx context.Context, tenantID uuid.UUID, days int, startAt, endAt time.Time, out *BookingAnalyticsAdvanced) error {
	// 1) Heatmap hari × jam.
	heat := []AnalyticsHeatCell{}
	if err := r.db.SelectContext(ctx, &heat, `WITH `+analyticsTxCTE+`
		SELECT EXTRACT(DOW FROM at AT TIME ZONE (SELECT z FROM tz))::int AS dow,
			EXTRACT(HOUR FROM at AT TIME ZONE (SELECT z FROM tz))::int AS hour,
			COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS revenue
		FROM tx WHERE at >= $2 AND at < $3
		GROUP BY 1, 2 ORDER BY 1, 2`, tenantID, startAt, endAt); err != nil {
		return err
	}
	out.Heatmap = heat

	// 2) Utilisasi unit (booking): jam terisi vs jam buka di jendela (s.d. sekarang).
	util := []AnalyticsUtilization{}
	if err := r.db.SelectContext(ctx, &util, `
		SELECT r.id::text AS resource_id, r.name,
			COUNT(b.id) AS bookings,
			-- LEAST/GREATEST mengabaikan NULL → baris LEFT JOIN kosong wajib dinolkan.
			COALESCE(SUM(CASE WHEN b.id IS NULL THEN 0
				ELSE EXTRACT(EPOCH FROM (LEAST(b.end_time, $3) - GREATEST(b.start_time, $2))) / 3600.0 END), 0)::float8 AS booked_hours
		FROM resources r
		LEFT JOIN bookings b ON b.resource_id = r.id AND b.deleted_at IS NULL
			AND b.status IN ('confirmed', 'active', 'ongoing', 'completed')
			AND b.start_time < $3 AND b.end_time > $2
		WHERE r.tenant_id = $1 AND r.status <> 'deleted'
		GROUP BY r.id, r.name, r.sort_order
		ORDER BY r.sort_order, r.name`, tenantID, startAt, endAt); err != nil {
		return err
	}
	now := r.tenantNow(ctx, tenantID)
	openEnd := endAt
	if now.Before(openEnd) {
		openEnd = now
	}
	openHours := r.openHoursBetween(ctx, tenantID, startAt, openEnd)
	hasBookings := false
	for i := range util {
		util[i].OpenHours = math.Round(openHours*10) / 10
		util[i].BookedHours = math.Round(util[i].BookedHours*10) / 10
		if openHours > 0 {
			util[i].Rate = math.Min(1, util[i].BookedHours/openHours)
		}
		if util[i].Bookings > 0 {
			hasBookings = true
		}
	}
	if !hasBookings {
		util = []AnalyticsUtilization{} // tenant tanpa booking (POS only) → section disembunyikan
	}
	out.Utilization = util

	// 3) Kontribusi menu/produk (order kasir) + perubahan vs periode sebelumnya.
	prevStart := startAt.AddDate(0, 0, -days)
	menu := []AnalyticsMenuItem{}
	if err := r.db.SelectContext(ctx, &menu, `
		SELECT soi.item_name AS name,
			COALESCE(SUM(soi.quantity) FILTER (WHERE so.created_at >= $2), 0)::int AS qty,
			COALESCE(SUM(soi.subtotal) FILTER (WHERE so.created_at >= $2), 0)::float8 AS revenue,
			COALESCE(SUM(soi.subtotal) FILTER (WHERE so.created_at < $2), 0)::float8 AS prev_revenue
		FROM sales_order_items soi
		JOIN sales_orders so ON so.id = soi.sales_order_id
		WHERE so.tenant_id = $1 AND so.deleted_at IS NULL AND so.status <> 'cancelled'
			AND so.created_at >= $4 AND so.created_at < $3
		GROUP BY soi.item_name
		HAVING COALESCE(SUM(soi.subtotal) FILTER (WHERE so.created_at >= $2), 0) > 0
		ORDER BY revenue DESC
		LIMIT 15`, tenantID, startAt, endAt, prevStart); err != nil {
		return err
	}
	var menuTotal float64
	for _, m := range menu {
		menuTotal += m.Revenue
	}
	for i := range menu {
		if menuTotal > 0 {
			menu[i].Share = menu[i].Revenue / menuTotal
		}
		if menu[i].PrevRevenue > 0 {
			c := (menu[i].Revenue - menu[i].PrevRevenue) / menu[i].PrevRevenue
			menu[i].ChangePct = &c
		}
	}
	out.MenuMix = menu

	// 4) Pelanggan berisiko hilang: ≥2 kunjungan, terakhir 30–180 hari lalu.
	risk := []AnalyticsAtRiskCustomer{}
	if err := r.db.SelectContext(ctx, &risk, `WITH `+analyticsTxCTE+`
		SELECT c.id::text AS customer_id, COALESCE(c.name, '-') AS name, COALESCE(c.phone, '') AS phone,
			COUNT(*)::int AS visits, COALESCE(SUM(tx.amount), 0)::float8 AS total_spent, MAX(tx.at) AS last_visit
		FROM tx JOIN customers c ON c.id = tx.customer_id
		WHERE tx.at < NOW()
		GROUP BY c.id, c.name, c.phone
		HAVING COUNT(*) >= 2 AND MAX(tx.at) < NOW() - INTERVAL '30 days' AND MAX(tx.at) >= NOW() - INTERVAL '180 days'
		ORDER BY SUM(tx.amount) DESC
		LIMIT 10`, tenantID); err != nil {
		return err
	}
	for i := range risk {
		risk[i].DaysSince = int(time.Since(risk[i].LastVisit).Hours() / 24)
	}
	out.AtRisk = risk

	out.Insights = buildAnalyticsInsights(heat, util, menu, risk)
	return nil
}

// openHoursBetween menjumlah jam buka per tanggal di [from, to) sesuai jadwal
// mingguan tenant (fallback jam buka profil, lalu 12 jam/hari).
func (r *Repository) openHoursBetween(ctx context.Context, tenantID uuid.UUID, from, to time.Time) float64 {
	type wh struct {
		Weekday  int    `db:"weekday"`
		IsClosed bool   `db:"is_closed"`
		Is24h    bool   `db:"is_24h"`
		Open     string `db:"open_t"`
		Close    string `db:"close_t"`
	}
	rows := []wh{}
	_ = r.db.SelectContext(ctx, &rows, `SELECT weekday, is_closed, is_24h,
		COALESCE(to_char(open_time, 'HH24:MI'), '') AS open_t, COALESCE(to_char(close_time, 'HH24:MI'), '') AS close_t
		FROM tenant_weekly_hours WHERE tenant_id = $1`, tenantID)
	perDay := map[int]float64{}
	for _, w := range rows {
		switch {
		case w.IsClosed:
			perDay[w.Weekday] = 0
		case w.Is24h:
			perDay[w.Weekday] = 24
		default:
			perDay[w.Weekday] = spanHours(w.Open, w.Close)
		}
	}
	fallback := 12.0
	if len(rows) == 0 {
		var p struct {
			Open  string `db:"open_time"`
			Close string `db:"close_time"`
			Is24h bool   `db:"is_24h"`
		}
		if err := r.db.GetContext(ctx, &p, `SELECT COALESCE(open_time, '') AS open_time, COALESCE(close_time, '') AS close_time,
			COALESCE(is_24h, false) AS is_24h FROM tenants WHERE id = $1`, tenantID); err == nil {
			if p.Is24h {
				fallback = 24
			} else if h := spanHours(p.Open, p.Close); h > 0 {
				fallback = h
			}
		}
	}
	loc := from.Location()
	total := 0.0
	for d := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, loc); d.Before(to); d = d.AddDate(0, 0, 1) {
		h, ok := perDay[int(d.Weekday())]
		if !ok {
			h = fallback
		}
		total += h
	}
	return total
}

func spanHours(open, close string) float64 {
	var oh, om, ch, cm int
	if _, err := fmt.Sscanf(strings.TrimSpace(open), "%d:%d", &oh, &om); err != nil {
		return 0
	}
	if _, err := fmt.Sscanf(strings.TrimSpace(close), "%d:%d", &ch, &cm); err != nil {
		return 0
	}
	d := float64(ch*60+cm-(oh*60+om)) / 60
	if d <= 0 {
		d += 24 // tutup lewat tengah malam
	}
	return d
}

func formatRp(v float64) string {
	s := fmt.Sprintf("%.0f", math.Round(v))
	n := len(s)
	var b strings.Builder
	for i, ch := range s {
		if i > 0 && (n-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(ch)
	}
	return "Rp" + b.String()
}

// buildAnalyticsInsights merangkai 2–4 kalimat yang bisa langsung ditindaklanjuti.
func buildAnalyticsInsights(heat []AnalyticsHeatCell, util []AnalyticsUtilization, menu []AnalyticsMenuItem, risk []AnalyticsAtRiskCustomer) []string {
	out := []string{}
	total := 0
	var peak AnalyticsHeatCell
	byDow := map[int]float64{}
	for _, c := range heat {
		total += c.Count
		byDow[c.Dow] += c.Revenue
		if c.Count > peak.Count || (c.Count == peak.Count && c.Revenue > peak.Revenue) {
			peak = c
		}
	}
	if total >= 5 && peak.Count > 0 {
		out = append(out, fmt.Sprintf("Paling ramai %s jam %02d:00 (%d transaksi).", dowNames[peak.Dow], peak.Hour, peak.Count))
	}
	if total >= 10 && len(byDow) >= 3 {
		quiet, qv := -1, math.MaxFloat64
		for d := 0; d < 7; d++ {
			if v, ok := byDow[d]; ok && v < qv {
				quiet, qv = d, v
			}
		}
		if quiet >= 0 {
			out = append(out, fmt.Sprintf("%s paling sepi (%s) — coba happy hour atau promo di hari itu.", dowNames[quiet], formatRp(qv)))
		}
	}
	if len(util) > 1 {
		sorted := append([]AnalyticsUtilization(nil), util...)
		sort.Slice(sorted, func(i, j int) bool { return sorted[i].Rate < sorted[j].Rate })
		low := sorted[0]
		if low.OpenHours > 0 && low.Rate < 0.3 {
			out = append(out, fmt.Sprintf("%s baru terisi %.0f%% dari jam buka — pertimbangkan harga khusus jam sepi.", low.Name, low.Rate*100))
		}
	}
	if len(menu) > 0 && menu[0].Share >= 0.15 {
		out = append(out, fmt.Sprintf("%s menyumbang %.0f%% omzet menu — pastikan stoknya aman.", menu[0].Name, menu[0].Share*100))
	}
	if len(risk) > 0 {
		out = append(out, fmt.Sprintf("%d pelanggan rutin belum kembali lebih dari 30 hari — sapa lewat WhatsApp.", len(risk)))
	}
	return out
}
