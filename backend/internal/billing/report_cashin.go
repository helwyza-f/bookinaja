package billing

import (
	"context"
	"strconv"

	"github.com/google/uuid"
)

// cashInReportBaseSQL — "Uang masuk": setiap pembayaran yang benar-benar diterima,
// dikelompokkan per TANGGAL BAYAR (bukan tanggal jadwal seperti laporan omzet).
// Sumber sama dengan Z-Report (cash.DailyReport):
//   - Booking: booking_payment_attempts terverifikasi, waktu = verified_at.
//   - POS/menu: sales_order_events event_type='payment', waktu = created_at.
//
// Kolom `jadwal` = jadwal booking (NULL utk POS) supaya DP utk jadwal mendatang
// bisa dibedakan.
func (r *Repository) cashInReportBaseSQL() string {
	return `
		WITH report AS (
			SELECT
				'booking'::text AS tipe,
				a.id::text AS id,
				b.id::text AS entity_id,
				b.id::text AS ref,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				a.method_code AS payment_method,
				COALESCE(NULLIF(BTRIM(pm.display_name), ''), NULLIF(a.method_label, ''), a.method_code) AS payment_method_label,
				COALESCE(a.payment_scope, '') AS keterangan,
				a.amount::numeric AS amount,
				COALESCE(a.verified_at, a.created_at) AS tanggal,
				b.start_time AS jadwal
			FROM booking_payment_attempts a
			JOIN bookings b ON b.id = a.booking_id AND b.deleted_at IS NULL
			LEFT JOIN customers c ON c.id = b.customer_id
			LEFT JOIN resources res ON res.id = b.resource_id
			LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = a.tenant_id AND pm.code = a.method_code
			WHERE a.tenant_id = $1
			  AND a.status = 'verified'
			UNION ALL
			SELECT
				'pos'::text AS tipe,
				e.id::text AS id,
				so.id::text AS entity_id,
				so.order_number AS ref,
				COALESCE(c.name, '-') AS customer,
				COALESCE(res.name, '-') AS resource,
				e.method_code AS payment_method,
				COALESCE(NULLIF(BTRIM(pm.display_name), ''), e.method_code) AS payment_method_label,
				'settlement'::text AS keterangan,
				e.amount::numeric AS amount,
				e.created_at AS tanggal,
				NULL::timestamptz AS jadwal
			FROM sales_order_events e
			JOIN sales_orders so ON so.id = e.sales_order_id AND so.deleted_at IS NULL
			LEFT JOIN customers c ON c.id = so.customer_id
			LEFT JOIN resources res ON res.id = so.resource_id
			LEFT JOIN tenant_payment_methods pm ON pm.tenant_id = e.tenant_id AND pm.code = e.method_code
			WHERE e.tenant_id = $1
			  AND e.event_type = 'payment'
		)`
}

// ListTenantCashInReport — baris pembayaran + ringkasan (total, per kanal, per
// metode, dan porsi yang untuk jadwal booking setelah periode).
func (r *Repository) ListTenantCashInReport(ctx context.Context, tenantID uuid.UUID, q ReportQuery) (TenantReportRowsRes, error) {
	q, offset := reportQueryDefaults(q)
	q.Timezone = r.reportTZResolve(ctx, tenantID, q.Timezone)
	base := r.cashInReportBaseSQL()
	whereSQL, args := buildReportWhere(q, reportFilterOptions{
		DateColumn:    "tanggal",
		SearchColumns: []string{"ref", "customer", "resource", "payment_method_label"},
		MethodColumn:  "payment_method",
		SourceColumn:  "tipe",
	}, tenantID)

	res, err := r.reportRows(ctx, base, "SELECT * FROM report", whereSQL, args, "ORDER BY tanggal DESC", q.PageSize, offset)
	if err != nil {
		return TenantReportRowsRes{}, err
	}

	// "Untuk jadwal mendatang" = booking yg jadwalnya setelah akhir periode
	// (hari lokal tenant). Tanpa batas `to` → 0.
	futureExpr := "0"
	if q.To != "" {
		args = append(args, q.To, q.Timezone)
		futureExpr = "COALESCE(SUM(amount) FILTER (WHERE jadwal >= ((" +
			placeholder(len(args)-1) + "::timestamp + INTERVAL '1 day') AT TIME ZONE " + placeholder(len(args)) + ")), 0)"
	}
	summary := map[string]any{}
	if err := r.db.QueryRowxContext(ctx, base+` SELECT
			COALESCE(SUM(amount), 0) AS total,
			COUNT(*) AS entries,
			COALESCE(SUM(amount) FILTER (WHERE tipe = 'booking'), 0) AS booking_total,
			COALESCE(SUM(amount) FILTER (WHERE tipe = 'pos'), 0) AS pos_total,
			`+futureExpr+` AS future_total
		FROM report`+whereSQL, args...).MapScan(summary); err != nil {
		return TenantReportRowsRes{}, err
	}
	summary = normalizeReportRow(summary)

	// Per metode bayar (pakai where/args tanpa tambahan future).
	methodArgs := args
	if q.To != "" {
		methodArgs = args[:len(args)-2]
	}
	rows, err := r.db.QueryxContext(ctx, base+` SELECT
			payment_method AS code,
			MAX(payment_method_label) AS label,
			COALESCE(SUM(amount), 0) AS amount,
			COUNT(*) AS count
		FROM report`+whereSQL+`
		GROUP BY payment_method
		ORDER BY amount DESC`, methodArgs...)
	if err != nil {
		return TenantReportRowsRes{}, err
	}
	defer rows.Close()
	methods := []map[string]any{}
	for rows.Next() {
		m := map[string]any{}
		if err := rows.MapScan(m); err != nil {
			return TenantReportRowsRes{}, err
		}
		methods = append(methods, normalizeReportRow(m))
	}
	summary["by_method"] = methods
	res.Summary = summary
	return res, nil
}

func placeholder(n int) string {
	return "$" + strconv.Itoa(n)
}
