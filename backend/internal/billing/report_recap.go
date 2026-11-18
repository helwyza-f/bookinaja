package billing

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// MonthlyRecap — kartu "Rekap Bulanan" yang layak dibagikan ke media sosial.
// Satu bulan kalender di zona tenant. Booking dihitung per jadwal (start_time),
// order kasir per created_at; batal/ditolak/void tak dihitung.
type MonthlyRecap struct {
	Month          string  `json:"month"` // YYYY-MM
	TenantName     string  `json:"tenant_name"`
	TenantSlug     string  `json:"tenant_slug"`
	LogoURL        string  `json:"logo_url"`
	Bookings       int64   `json:"bookings"`
	PrevBookings   int64   `json:"prev_bookings"`
	Orders         int64   `json:"orders"`
	PrevOrders     int64   `json:"prev_orders"`
	Customers      int64   `json:"customers"`
	NewCustomers   int64   `json:"new_customers"`
	Hours          float64 `json:"hours"` // total jam booking
	Revenue        int64   `json:"revenue"`
	TopResource    string  `json:"top_resource"`
	TopResourceCnt int64   `json:"top_resource_count"`
	TopItem        string  `json:"top_item"`
	TopItemQty     int64   `json:"top_item_qty"`
	BusiestDay     string  `json:"busiest_day"`  // Senin..Minggu
	BusiestHour    int     `json:"busiest_hour"` // 0-23, -1 bila tak ada
	TopCustomer    string  `json:"top_customer"`
	TopCustomerCnt int64   `json:"top_customer_visits"`
	// Daily — jumlah booking+pesanan per hari (indeks 0 = tgl 1), utk grafik mini.
	Daily []int64 `json:"daily"`
}

var recapWeekdays = []string{"Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"}

const recapBookingOK = `LOWER(COALESCE(b.status,'')) NOT IN ('cancelled','canceled','void','batal','rejected','expired')`
const recapOrderOK = `LOWER(COALESCE(so.status,'')) NOT IN ('cancelled','canceled','void','batal')`

func (r *Repository) MonthlyRecap(ctx context.Context, tenantID uuid.UUID, month string) (MonthlyRecap, error) {
	tz := r.reportTZResolve(ctx, tenantID, "")
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc = time.FixedZone("WIB", 7*3600)
	}
	start, err := time.ParseInLocation("2006-01", month, loc)
	if err != nil {
		now := time.Now().In(loc)
		start = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc)
	}
	end := start.AddDate(0, 1, 0)
	prev := start.AddDate(0, -1, 0)
	out := MonthlyRecap{Month: start.Format("2006-01"), BusiestHour: -1}

	_ = r.db.QueryRowxContext(ctx, `SELECT COALESCE(name,''), COALESCE(slug,''), COALESCE(logo_url,'') FROM tenants WHERE id=$1`, tenantID).
		Scan(&out.TenantName, &out.TenantSlug, &out.LogoURL)

	// Booking: jumlah, jam, pelanggan unik, omzet.
	_ = r.db.QueryRowxContext(ctx, `
		SELECT COUNT(*),
			COALESCE(SUM(EXTRACT(EPOCH FROM (b.end_time - b.start_time)) / 3600.0), 0),
			COALESCE(SUM(b.grand_total), 0)::bigint
		FROM bookings b
		WHERE b.tenant_id=$1 AND b.deleted_at IS NULL AND `+recapBookingOK+`
		  AND b.start_time >= $2 AND b.start_time < $3`, tenantID, start, end).
		Scan(&out.Bookings, &out.Hours, &out.Revenue)
	_ = r.db.GetContext(ctx, &out.PrevBookings, `
		SELECT COUNT(*) FROM bookings b
		WHERE b.tenant_id=$1 AND b.deleted_at IS NULL AND `+recapBookingOK+`
		  AND b.start_time >= $2 AND b.start_time < $3`, tenantID, prev, start)

	// Order kasir.
	var posRevenue int64
	_ = r.db.QueryRowxContext(ctx, `
		SELECT COUNT(*), COALESCE(SUM(so.grand_total),0)::bigint FROM sales_orders so
		WHERE so.tenant_id=$1 AND so.deleted_at IS NULL AND `+recapOrderOK+`
		  AND so.created_at >= $2 AND so.created_at < $3`, tenantID, start, end).
		Scan(&out.Orders, &posRevenue)
	out.Revenue += posRevenue
	_ = r.db.GetContext(ctx, &out.PrevOrders, `
		SELECT COUNT(*) FROM sales_orders so
		WHERE so.tenant_id=$1 AND so.deleted_at IS NULL AND `+recapOrderOK+`
		  AND so.created_at >= $2 AND so.created_at < $3`, tenantID, prev, start)

	// Pelanggan unik (booking + kasir) & pelanggan baru (kunjungan pertama bulan ini).
	visits := `
		SELECT b.customer_id AS cid, b.start_time AS at FROM bookings b
		WHERE b.tenant_id=$1 AND b.deleted_at IS NULL AND b.customer_id IS NOT NULL AND ` + recapBookingOK + `
		UNION ALL
		SELECT so.customer_id, so.created_at FROM sales_orders so
		WHERE so.tenant_id=$1 AND so.deleted_at IS NULL AND so.customer_id IS NOT NULL AND ` + recapOrderOK
	_ = r.db.QueryRowxContext(ctx, `
		WITH v AS (`+visits+`),
		firsts AS (SELECT cid, MIN(at) AS first_at FROM v GROUP BY cid)
		SELECT
			(SELECT COUNT(DISTINCT cid) FROM v WHERE at >= $2 AND at < $3),
			(SELECT COUNT(*) FROM firsts WHERE first_at >= $2 AND first_at < $3)`, tenantID, start, end).
		Scan(&out.Customers, &out.NewCustomers)

	// Pelanggan paling setia bulan ini.
	_ = r.db.QueryRowxContext(ctx, `
		WITH v AS (`+visits+`)
		SELECT COALESCE(c.name,''), COUNT(*) FROM v JOIN customers c ON c.id = v.cid
		WHERE v.at >= $2 AND v.at < $3
		GROUP BY c.id, c.name ORDER BY COUNT(*) DESC, c.name LIMIT 1`, tenantID, start, end).
		Scan(&out.TopCustomer, &out.TopCustomerCnt)

	// Resource terlaris.
	_ = r.db.QueryRowxContext(ctx, `
		SELECT COALESCE(res.name,''), COUNT(*) FROM bookings b JOIN resources res ON res.id = b.resource_id
		WHERE b.tenant_id=$1 AND b.deleted_at IS NULL AND `+recapBookingOK+`
		  AND b.start_time >= $2 AND b.start_time < $3
		GROUP BY res.id, res.name ORDER BY COUNT(*) DESC LIMIT 1`, tenantID, start, end).
		Scan(&out.TopResource, &out.TopResourceCnt)

	// Item kasir terlaris.
	_ = r.db.QueryRowxContext(ctx, `
		SELECT i.item_name, COALESCE(SUM(i.quantity),0)::bigint FROM sales_order_items i
		JOIN sales_orders so ON so.id = i.sales_order_id
		WHERE so.tenant_id=$1 AND so.deleted_at IS NULL AND `+recapOrderOK+`
		  AND so.created_at >= $2 AND so.created_at < $3
		GROUP BY i.item_name ORDER BY 2 DESC LIMIT 1`, tenantID, start, end).
		Scan(&out.TopItem, &out.TopItemQty)

	// Hari & jam tersibuk (gabungan booking + order, waktu lokal tenant).
	times := `
		SELECT b.start_time AS at FROM bookings b
		WHERE b.tenant_id=$1 AND b.deleted_at IS NULL AND ` + recapBookingOK + ` AND b.start_time >= $2 AND b.start_time < $3
		UNION ALL
		SELECT so.created_at FROM sales_orders so
		WHERE so.tenant_id=$1 AND so.deleted_at IS NULL AND ` + recapOrderOK + ` AND so.created_at >= $2 AND so.created_at < $3`
	var dow int
	if err := r.db.QueryRowxContext(ctx, `
		WITH t AS (`+times+`)
		SELECT EXTRACT(DOW FROM (at AT TIME ZONE $4))::int FROM t GROUP BY 1 ORDER BY COUNT(*) DESC, 1 LIMIT 1`,
		tenantID, start, end, tz).Scan(&dow); err == nil && dow >= 0 && dow < 7 {
		out.BusiestDay = recapWeekdays[dow]
	}
	var hour int
	if err := r.db.QueryRowxContext(ctx, `
		WITH t AS (`+times+`)
		SELECT EXTRACT(HOUR FROM (at AT TIME ZONE $4))::int FROM t GROUP BY 1 ORDER BY COUNT(*) DESC, 1 LIMIT 1`,
		tenantID, start, end, tz).Scan(&hour); err == nil {
		out.BusiestHour = hour
	}
	days := int(end.Sub(start).Hours()/24 + 0.5)
	out.Daily = make([]int64, days)
	if rows, err := r.db.QueryxContext(ctx, `
		WITH t AS (`+times+`)
		SELECT EXTRACT(DAY FROM (at AT TIME ZONE $4))::int AS d, COUNT(*) FROM t GROUP BY 1`,
		tenantID, start, end, tz); err == nil {
		for rows.Next() {
			var d int
			var n int64
			if rows.Scan(&d, &n) == nil && d >= 1 && d <= days {
				out.Daily[d-1] = n
			}
		}
		rows.Close()
	}
	out.TenantName = strings.TrimSpace(out.TenantName)
	return out, nil
}

func (s *Service) MonthlyRecap(ctx context.Context, tenantID uuid.UUID, month string) (MonthlyRecap, error) {
	return s.repo.MonthlyRecap(ctx, tenantID, month)
}

// GetMonthlyRecap — GET /reports/monthly-recap?month=YYYY-MM (default bulan ini).
func (h *Handler) GetMonthlyRecap(c *gin.Context) {
	tenantID, ok := parseTenantIDFromContext(c)
	if !ok {
		return
	}
	month := strings.TrimSpace(c.Query("month"))
	if month != "" {
		if _, err := time.Parse("2006-01", month); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("month tidak valid: %s", month)})
			return
		}
	}
	res, err := h.svc.MonthlyRecap(c.Request.Context(), tenantID, month)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}
