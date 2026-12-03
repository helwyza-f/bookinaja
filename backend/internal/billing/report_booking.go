package billing

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
)

// BookingInsightRes — laporan "Booking" untuk tenant sewa/booking: ringkasan &
// funnel status, okupansi % per resource (jam terpakai vs jam buka × hari),
// dan heatmap hari × jam berdasarkan jam MAIN (start/end_time), bukan jam bayar.
type BookingInsightRes struct {
	From      string                `json:"from"`
	To        string                `json:"to"`
	Summary   BookingInsightSummary `json:"summary"`
	Occupancy BookingOccupancy      `json:"occupancy"`
	// Heatmap[weekday 0=Minggu..6][jam 0..23] = jumlah jam-booking terisi.
	Heatmap   [7][24]int       `json:"heatmap"`
	Pipeline  BookingPipeline  `json:"pipeline"`
	Sources   BookingSources   `json:"sources"`
	Customers BookingCustomers `json:"customers"`
	Extras    BookingExtras    `json:"extras"`
}

// BookingPipeline — jadwal ke depan (tak tergantung rentang) & booking lewat
// yang masih punya sisa tagihan.
type BookingPipeline struct {
	Next7Count   int                  `json:"next7_count" db:"next7_count"`
	Next7Value   float64              `json:"next7_value" db:"next7_value"`
	Next30Count  int                  `json:"next30_count" db:"next30_count"`
	Next30Value  float64              `json:"next30_value" db:"next30_value"`
	Next30Paid   float64              `json:"next30_paid" db:"next30_paid"`
	Next30Due    float64              `json:"next30_due" db:"next30_due"`
	OverdueCount int                  `json:"overdue_count" db:"overdue_count"`
	OverdueDue   float64              `json:"overdue_due" db:"overdue_due"`
	Overdue      []BookingOverdueItem `json:"overdue" db:"-"`
}

type BookingOverdueItem struct {
	ID         string    `json:"id" db:"id"`
	Customer   string    `json:"customer" db:"customer"`
	Phone      string    `json:"phone" db:"phone"`
	Resource   string    `json:"resource" db:"resource"`
	StartTime  time.Time `json:"start_time" db:"start_time"`
	GrandTotal float64   `json:"grand_total" db:"grand_total"`
	BalanceDue float64   `json:"balance_due" db:"balance_due"`
}

// BookingSources — asal booking (dibuat pelanggan online vs admin) & lead time.
type BookingSources struct {
	Online   int `json:"online" db:"online"`
	Admin    int `json:"admin" db:"admin"`
	SameDay  int `json:"same_day" db:"same_day"`
	Days1to3 int `json:"days_1_3" db:"days_1_3"`
	Days4to7 int `json:"days_4_7" db:"days_4_7"`
	Over7    int `json:"over_7" db:"over_7"`
}

// BookingCustomers — pelanggan baru vs kembali + reward loyalti terpakai.
type BookingCustomers struct {
	Unique          int     `json:"unique" db:"unique_customers"`
	New             int     `json:"new" db:"new_customers"`
	Returning       int     `json:"returning" db:"returning_customers"`
	RepeatRatePct   float64 `json:"repeat_rate_pct" db:"-"`
	RewardsRedeemed int     `json:"rewards_redeemed" db:"rewards_redeemed"`
	RewardsValue    float64 `json:"rewards_value" db:"rewards_value"`
	PointsBookings  int     `json:"points_bookings" db:"points_bookings"`
}

// BookingExtras — pendapatan tambahan di luar paket utama.
type BookingExtras struct {
	AddonBookings  int     `json:"addon_bookings" db:"addon_bookings"`
	AddonRevenue   float64 `json:"addon_revenue" db:"addon_revenue"`
	ExtendBookings int     `json:"extend_bookings" db:"extend_bookings"`
	ExtendHours    float64 `json:"extend_hours" db:"extend_hours"`
	FnbBookings    int     `json:"fnb_bookings" db:"fnb_bookings"`
	FnbRevenue     float64 `json:"fnb_revenue" db:"fnb_revenue"`
	AddonAttachPct float64 `json:"addon_attach_pct" db:"-"`
	FnbAttachPct   float64 `json:"fnb_attach_pct" db:"-"`
}

type BookingInsightSummary struct {
	Total         int     `json:"total"`
	Completed     int     `json:"completed"`
	Active        int     `json:"active"`
	Upcoming      int     `json:"upcoming"`
	Cancelled     int     `json:"cancelled"`
	NoShow        int     `json:"no_show"`
	Valid         int     `json:"valid"`
	Revenue       float64 `json:"revenue"`
	AvgValue      float64 `json:"avg_value"`
	HoursSold     float64 `json:"hours_sold"`
	AvgDuration   float64 `json:"avg_duration_hours"`
	AvgLeadDays   float64 `json:"avg_lead_days"`
	CancelRatePct float64 `json:"cancel_rate_pct"`
}

type BookingOccupancy struct {
	// OpenHours = total jam buka per resource dalam rentang (sama utk semua resource).
	OpenHours   float64                `json:"open_hours"`
	Days        int                    `json:"days"`
	OverallPct  float64                `json:"overall_pct"`
	BookedHours float64                `json:"booked_hours"`
	Resources   []BookingResourceUsage `json:"resources"`
}

type BookingResourceUsage struct {
	Name     string  `json:"name" db:"name"`
	Bookings int     `json:"bookings" db:"bookings"`
	Hours    float64 `json:"hours" db:"hours"`
	Revenue  float64 `json:"revenue" db:"revenue"`
	Pct      float64 `json:"pct" db:"-"`
}

const bookingValidCond = "LOWER(COALESCE(b.status,'')) NOT IN ('cancelled','canceled','void','batal') AND b.no_show_at IS NULL"

func round1(v float64) float64 { return math.Round(v*10) / 10 }

// BookingInsight menghitung laporan Booking. Rentang default 30 hari terakhir
// (zona tenant). Booking dihitung berdasarkan start_time di rentang.
func (r *Repository) BookingInsight(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (BookingInsightRes, error) {
	q, _ = reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	tz := reportTZ(q)
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc = time.FixedZone("WIB", 7*3600)
	}
	from, errF := time.ParseInLocation("2006-01-02", q.From, loc)
	to, errT := time.ParseInLocation("2006-01-02", q.To, loc)
	if errT != nil {
		now := time.Now().In(loc)
		to = time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	}
	if errF != nil || from.After(to) {
		from = to.AddDate(0, 0, -29)
	}
	if to.Sub(from) > 366*24*time.Hour {
		from = to.AddDate(-1, 0, 0)
	}
	res := BookingInsightRes{From: from.Format("2006-01-02"), To: to.Format("2006-01-02")}
	args := []any{tenantID, res.From, res.To, tz}
	base := `b.tenant_id = $1 AND b.deleted_at IS NULL
		AND b.start_time >= ($2::timestamp AT TIME ZONE $4)
		AND b.start_time < (($3::timestamp + INTERVAL '1 day') AT TIME ZONE $4)`

	// 1) Ringkasan & funnel.
	var s struct {
		Total       int     `db:"total"`
		Completed   int     `db:"completed"`
		Active      int     `db:"active"`
		Upcoming    int     `db:"upcoming"`
		Cancelled   int     `db:"cancelled"`
		NoShow      int     `db:"no_show"`
		Valid       int     `db:"valid"`
		Revenue     float64 `db:"revenue"`
		Hours       float64 `db:"hours"`
		AvgLeadDays float64 `db:"avg_lead_days"`
	}
	if err := r.db.GetContext(ctx, &s, `
		SELECT
			COUNT(*) AS total,
			COUNT(*) FILTER (WHERE b.no_show_at IS NULL AND LOWER(COALESCE(b.status,'')) = 'completed') AS completed,
			COUNT(*) FILTER (WHERE b.no_show_at IS NULL AND LOWER(COALESCE(b.status,'')) IN ('active','ongoing','running','in_progress')) AS active,
			COUNT(*) FILTER (WHERE `+bookingValidCond+` AND LOWER(COALESCE(b.status,'')) NOT IN ('completed','active','ongoing','running','in_progress')) AS upcoming,
			COUNT(*) FILTER (WHERE b.no_show_at IS NULL AND LOWER(COALESCE(b.status,'')) IN ('cancelled','canceled','void','batal')) AS cancelled,
			COUNT(*) FILTER (WHERE b.no_show_at IS NOT NULL) AS no_show,
			COUNT(*) FILTER (WHERE `+bookingValidCond+`) AS valid,
			COALESCE(SUM(b.grand_total) FILTER (WHERE `+bookingValidCond+`), 0)::float8 AS revenue,
			COALESCE(SUM(GREATEST(EXTRACT(EPOCH FROM (b.end_time - b.start_time)), 0) / 3600.0) FILTER (WHERE `+bookingValidCond+`), 0)::float8 AS hours,
			COALESCE(AVG(GREATEST(EXTRACT(EPOCH FROM (b.start_time - b.created_at)), 0) / 86400.0) FILTER (WHERE `+bookingValidCond+`), 0)::float8 AS avg_lead_days
		FROM bookings b
		WHERE `+base, args...); err != nil {
		return res, fmt.Errorf("booking summary: %w", err)
	}
	sum := BookingInsightSummary{
		Total: s.Total, Completed: s.Completed, Active: s.Active, Upcoming: s.Upcoming,
		Cancelled: s.Cancelled, NoShow: s.NoShow, Valid: s.Valid, Revenue: s.Revenue,
		HoursSold: round1(s.Hours), AvgLeadDays: round1(s.AvgLeadDays),
	}
	if s.Valid > 0 {
		sum.AvgValue = math.Round(s.Revenue / float64(s.Valid))
		sum.AvgDuration = round1(s.Hours / float64(s.Valid))
	}
	if s.Total > 0 {
		sum.CancelRatePct = round1(float64(s.Cancelled+s.NoShow) * 100 / float64(s.Total))
	}
	res.Summary = sum

	// 2) Pemakaian per resource (semua resource aktif, termasuk yang 0 booking).
	var usage []BookingResourceUsage
	if err := r.db.SelectContext(ctx, &usage, `
		SELECT res.name AS name,
			COUNT(b.id) AS bookings,
			COALESCE(SUM(GREATEST(EXTRACT(EPOCH FROM (b.end_time - b.start_time)), 0) / 3600.0), 0)::float8 AS hours,
			COALESCE(SUM(b.grand_total), 0)::float8 AS revenue
		FROM resources res
		LEFT JOIN bookings b ON b.resource_id = res.id AND `+base+` AND `+bookingValidCond+`
		WHERE res.tenant_id = $1 AND COALESCE(res.status,'') <> 'deleted'
		GROUP BY res.id, res.name, res.sort_order
		ORDER BY res.sort_order, res.name`, args...); err != nil {
		return res, fmt.Errorf("booking usage: %w", err)
	}

	// 3) Kapasitas: jam buka per hari dari jadwal mingguan / pengecualian tanggal.
	openPerDay, err := r.openHoursByDate(ctx, tenantID, from, to)
	if err != nil {
		return res, fmt.Errorf("booking capacity: %w", err)
	}
	var openTotal, booked float64
	for _, h := range openPerDay {
		openTotal += h
	}
	for i := range usage {
		usage[i].Hours = round1(usage[i].Hours)
		booked += usage[i].Hours
		if openTotal > 0 {
			usage[i].Pct = round1(math.Min(usage[i].Hours*100/openTotal, 100))
		}
	}
	if usage == nil {
		usage = []BookingResourceUsage{}
	}
	occ := BookingOccupancy{OpenHours: round1(openTotal), Days: len(openPerDay), BookedHours: round1(booked), Resources: usage}
	if openTotal > 0 && len(usage) > 0 {
		occ.OverallPct = round1(math.Min(booked*100/(openTotal*float64(len(usage))), 100))
	}
	res.Occupancy = occ

	if err := r.bookingInsightExtras(ctx, &res, args, base); err != nil {
		return res, err
	}

	// 4) Heatmap hari × jam (jam lokal yang terisi booking, durasi ≤ 48 jam).
	rows, err := r.db.QueryxContext(ctx, `
		SELECT EXTRACT(DOW FROM h)::int AS dow, EXTRACT(HOUR FROM h)::int AS hr, COUNT(*)::int AS n
		FROM bookings b,
		LATERAL generate_series(
			date_trunc('hour', b.start_time AT TIME ZONE $4),
			(b.end_time AT TIME ZONE $4) - INTERVAL '1 second',
			INTERVAL '1 hour') AS h
		WHERE `+base+` AND `+bookingValidCond+`
			AND b.end_time > b.start_time AND b.end_time - b.start_time <= INTERVAL '48 hours'
		GROUP BY 1, 2`, args...)
	if err != nil {
		return res, fmt.Errorf("booking heatmap: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var d, h, n int
		if err := rows.Scan(&d, &h, &n); err != nil {
			return res, err
		}
		if d >= 0 && d < 7 && h >= 0 && h < 24 {
			res.Heatmap[d][h] = n
		}
	}
	return res, rows.Err()
}

// openHoursByDate mengembalikan jam buka per tanggal (from..to inklusif):
// pengecualian tanggal > jadwal mingguan > jam tetap di tabel tenants.
func (r *Repository) openHoursByDate(ctx context.Context, tenantID uuid.UUID, from, to time.Time) (map[string]float64, error) {
	type dayRule struct {
		Weekday   int    `db:"weekday"`
		OnDate    string `db:"on_date"`
		IsClosed  bool   `db:"is_closed"`
		Is24h     bool   `db:"is_24h"`
		OpenTime  string `db:"open_time"`
		CloseTime string `db:"close_time"`
	}
	hours := func(d dayRule) float64 {
		if d.IsClosed {
			return 0
		}
		if d.Is24h {
			return 24
		}
		o, e1 := time.Parse("15:04", strings.TrimSpace(d.OpenTime))
		c, e2 := time.Parse("15:04", strings.TrimSpace(d.CloseTime))
		if e1 != nil || e2 != nil {
			return 0
		}
		diff := c.Sub(o).Hours()
		if diff <= 0 { // tutup lewat tengah malam (atau 00:00)
			diff += 24
		}
		return diff
	}
	var weekly []dayRule
	if err := r.db.SelectContext(ctx, &weekly, `
		SELECT weekday, '' AS on_date, is_closed, is_24h,
			COALESCE(to_char(open_time, 'HH24:MI'), '') AS open_time,
			COALESCE(to_char(close_time, 'HH24:MI'), '') AS close_time
		FROM tenant_weekly_hours WHERE tenant_id = $1`, tenantID); err != nil {
		return nil, err
	}
	var base dayRule
	if err := r.db.GetContext(ctx, &base, `
		SELECT 0 AS weekday, '' AS on_date, FALSE AS is_closed, COALESCE(is_24h, FALSE) AS is_24h,
			COALESCE(NULLIF(BTRIM(open_time), ''), '09:00') AS open_time,
			COALESCE(NULLIF(BTRIM(close_time), ''), '22:00') AS close_time
		FROM tenants WHERE id = $1`, tenantID); err != nil {
		return nil, err
	}
	byWeekday := map[int]dayRule{}
	for _, w := range weekly {
		byWeekday[w.Weekday] = w
	}
	var overrides []dayRule
	if err := r.db.SelectContext(ctx, &overrides, `
		SELECT 0 AS weekday, to_char(on_date, 'YYYY-MM-DD') AS on_date, is_closed, is_24h,
			COALESCE(to_char(open_time, 'HH24:MI'), '') AS open_time,
			COALESCE(to_char(close_time, 'HH24:MI'), '') AS close_time
		FROM tenant_date_overrides
		WHERE tenant_id = $1 AND on_date BETWEEN $2::date AND $3::date`,
		tenantID, from.Format("2006-01-02"), to.Format("2006-01-02")); err != nil {
		return nil, err
	}
	byDate := map[string]dayRule{}
	for _, o := range overrides {
		byDate[o.OnDate] = o
	}
	out := map[string]float64{}
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		key := d.Format("2006-01-02")
		rule, ok := byDate[key]
		if !ok {
			rule, ok = byWeekday[int(d.Weekday())]
		}
		if !ok {
			rule = base
		}
		out[key] = hours(rule)
	}
	return out, nil
}

// bookingInsightExtras mengisi pipeline, sumber/lead time, pelanggan, & tambahan.
func (r *Repository) bookingInsightExtras(ctx context.Context, res *BookingInsightRes, args []any, base string) error {
	tenantID := args[0]
	valid := bookingValidCond
	// Pipeline: jadwal mendatang & tunggakan (tidak bergantung rentang).
	if err := r.db.GetContext(ctx, &res.Pipeline, `
		SELECT
			COUNT(*) FILTER (WHERE b.start_time >= NOW() AND b.start_time < NOW() + INTERVAL '7 days') AS next7_count,
			COALESCE(SUM(b.grand_total) FILTER (WHERE b.start_time >= NOW() AND b.start_time < NOW() + INTERVAL '7 days'), 0)::float8 AS next7_value,
			COUNT(*) FILTER (WHERE b.start_time >= NOW() AND b.start_time < NOW() + INTERVAL '30 days') AS next30_count,
			COALESCE(SUM(b.grand_total) FILTER (WHERE b.start_time >= NOW() AND b.start_time < NOW() + INTERVAL '30 days'), 0)::float8 AS next30_value,
			COALESCE(SUM(b.paid_amount) FILTER (WHERE b.start_time >= NOW() AND b.start_time < NOW() + INTERVAL '30 days'), 0)::float8 AS next30_paid,
			COALESCE(SUM(GREATEST(b.balance_due, 0)) FILTER (WHERE b.start_time >= NOW() AND b.start_time < NOW() + INTERVAL '30 days'), 0)::float8 AS next30_due,
			COUNT(*) FILTER (WHERE b.end_time < NOW() AND b.balance_due > 0) AS overdue_count,
			COALESCE(SUM(b.balance_due) FILTER (WHERE b.end_time < NOW() AND b.balance_due > 0), 0)::float8 AS overdue_due
		FROM bookings b
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL AND `+valid, tenantID); err != nil {
		return fmt.Errorf("booking pipeline: %w", err)
	}
	if err := r.db.SelectContext(ctx, &res.Pipeline.Overdue, `
		SELECT b.id::text AS id, COALESCE(c.name, '-') AS customer, COALESCE(c.phone, '') AS phone,
			COALESCE(res.name, '-') AS resource, b.start_time, b.grand_total::float8 AS grand_total,
			b.balance_due::float8 AS balance_due
		FROM bookings b
		LEFT JOIN customers c ON c.id = b.customer_id
		LEFT JOIN resources res ON res.id = b.resource_id
		WHERE b.tenant_id = $1 AND b.deleted_at IS NULL AND `+valid+`
			AND b.end_time < NOW() AND b.balance_due > 0
		ORDER BY b.start_time DESC LIMIT 10`, tenantID); err != nil {
		return fmt.Errorf("booking overdue: %w", err)
	}
	if res.Pipeline.Overdue == nil {
		res.Pipeline.Overdue = []BookingOverdueItem{}
	}

	// Sumber & lead time (booking dalam rentang, semua status kecuali dihapus).
	if err := r.db.GetContext(ctx, &res.Sources, `
		SELECT
			COUNT(*) FILTER (WHERE COALESCE(ev.actor_type, '') = 'customer') AS online,
			COUNT(*) FILTER (WHERE COALESCE(ev.actor_type, '') <> 'customer') AS admin,
			COUNT(*) FILTER (WHERE (b.start_time AT TIME ZONE $4)::date - (b.created_at AT TIME ZONE $4)::date <= 0) AS same_day,
			COUNT(*) FILTER (WHERE (b.start_time AT TIME ZONE $4)::date - (b.created_at AT TIME ZONE $4)::date BETWEEN 1 AND 3) AS days_1_3,
			COUNT(*) FILTER (WHERE (b.start_time AT TIME ZONE $4)::date - (b.created_at AT TIME ZONE $4)::date BETWEEN 4 AND 7) AS days_4_7,
			COUNT(*) FILTER (WHERE (b.start_time AT TIME ZONE $4)::date - (b.created_at AT TIME ZONE $4)::date > 7) AS over_7
		FROM bookings b
		LEFT JOIN LATERAL (
			SELECT e.actor_type FROM booking_events e
			WHERE e.booking_id = b.id AND e.event_type = 'booking.created'
			ORDER BY e.created_at LIMIT 1
		) ev ON TRUE
		WHERE `+base, args...); err != nil {
		return fmt.Errorf("booking sources: %w", err)
	}

	// Pelanggan baru (booking valid pertama di tenant jatuh di rentang) vs kembali.
	if err := r.db.GetContext(ctx, &res.Customers, `
		WITH inrange AS (
			SELECT DISTINCT b.customer_id FROM bookings b
			WHERE `+base+` AND `+valid+` AND b.customer_id IS NOT NULL
		), firsts AS (
			SELECT b.customer_id, MIN(b.start_time) AS first_start
			FROM bookings b
			WHERE b.tenant_id = $1 AND b.deleted_at IS NULL AND `+valid+`
				AND b.customer_id IN (SELECT customer_id FROM inrange)
			GROUP BY b.customer_id
		)
		SELECT
			(SELECT COUNT(*) FROM inrange) AS unique_customers,
			COUNT(*) FILTER (WHERE f.first_start >= ($2::timestamp AT TIME ZONE $4)) AS new_customers,
			COUNT(*) FILTER (WHERE f.first_start < ($2::timestamp AT TIME ZONE $4)) AS returning_customers,
			(SELECT COUNT(*) FROM bookings b WHERE `+base+` AND `+valid+` AND b.loyalty_reward_redeemed_at IS NOT NULL) AS rewards_redeemed,
			(SELECT COALESCE(SUM(b.loyalty_reward_value), 0)::float8 FROM bookings b WHERE `+base+` AND `+valid+` AND b.loyalty_reward_redeemed_at IS NOT NULL) AS rewards_value,
			(SELECT COUNT(*) FROM bookings b WHERE `+base+` AND `+valid+` AND COALESCE(b.loyalty_points_used, 0) > 0) AS points_bookings
		FROM firsts f`, args...); err != nil {
		return fmt.Errorf("booking customers: %w", err)
	}
	if res.Customers.Unique > 0 {
		res.Customers.RepeatRatePct = round1(float64(res.Customers.Returning) * 100 / float64(res.Customers.Unique))
	}

	// Tambahan: add-on, perpanjangan, F&B selama sesi.
	if err := r.db.GetContext(ctx, &res.Extras, `
		WITH bk AS (SELECT b.id FROM bookings b WHERE `+base+` AND `+valid+`)
		SELECT
			(SELECT COUNT(DISTINCT bo.booking_id) FROM booking_options bo JOIN resource_items ri ON ri.id = bo.resource_item_id
				WHERE bo.booking_id IN (SELECT id FROM bk) AND ri.item_type = 'add_on') AS addon_bookings,
			(SELECT COALESCE(SUM(bo.price_at_booking), 0)::float8 FROM booking_options bo JOIN resource_items ri ON ri.id = bo.resource_item_id
				WHERE bo.booking_id IN (SELECT id FROM bk) AND ri.item_type = 'add_on') AS addon_revenue,
			(SELECT COUNT(DISTINCT e.booking_id) FROM booking_events e
				WHERE e.booking_id IN (SELECT id FROM bk) AND e.event_type = 'session.extended') AS extend_bookings,
			(SELECT COALESCE(SUM(GREATEST(EXTRACT(EPOCH FROM ((e.metadata->>'new_end_time')::timestamptz - (e.metadata->>'old_end_time')::timestamptz)), 0)) / 3600.0, 0)::float8
				FROM booking_events e
				WHERE e.booking_id IN (SELECT id FROM bk) AND e.event_type = 'session.extended'
					AND e.metadata ? 'new_end_time' AND e.metadata ? 'old_end_time') AS extend_hours,
			(SELECT COUNT(DISTINCT oi.booking_id) FROM order_items oi WHERE oi.booking_id IN (SELECT id FROM bk)) AS fnb_bookings,
			(SELECT COALESCE(SUM(oi.price_at_purchase * oi.quantity), 0)::float8 FROM order_items oi WHERE oi.booking_id IN (SELECT id FROM bk)) AS fnb_revenue`, args...); err != nil {
		return fmt.Errorf("booking extras: %w", err)
	}
	res.Extras.ExtendHours = round1(res.Extras.ExtendHours)
	if n := res.Summary.Valid; n > 0 {
		res.Extras.AddonAttachPct = round1(float64(res.Extras.AddonBookings) * 100 / float64(n))
		res.Extras.FnbAttachPct = round1(float64(res.Extras.FnbBookings) * 100 / float64(n))
	}
	return nil
}
