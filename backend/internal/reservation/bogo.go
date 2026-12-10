package reservation

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/platform/phonenum"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/lib/pq"
)

// BogoPromo - promo "beli N gratis M" lintas-booking (Jalur A). Booking tetap
// 1 lapangan/1 transaksi; mesin memasangkan booking customer yang sama pada
// (tanggal + jam mulai + durasi) yang sama di dalam window promo, lalu
// menggratiskan lapangan sesuai buy/get. Default buy=1,get=1 (beli 1 gratis 1).
type BogoPromo struct {
	ID          uuid.UUID     `db:"id" json:"id"`
	TenantID    uuid.UUID     `db:"tenant_id" json:"tenant_id"`
	Name        string        `db:"name" json:"name"`
	Active      bool          `db:"active" json:"active"`
	Priority    int           `db:"priority" json:"priority"`
	Days        pq.Int64Array `db:"days" json:"days"` // 0=Min..6=Sab; kosong=semua
	StartMinute int           `db:"start_minute" json:"start_minute"`
	EndMinute   int           `db:"end_minute" json:"end_minute"`
	BuyQty      int           `db:"buy_qty" json:"buy_qty"`
	GetQty      int           `db:"get_qty" json:"get_qty"`
	CreatedAt   time.Time     `db:"created_at" json:"created_at"`
	UpdatedAt   time.Time     `db:"updated_at" json:"updated_at"`
}

type UpsertBogoPromoReq struct {
	Name        string  `json:"name" binding:"required"`
	Active      *bool   `json:"active"`
	Priority    int     `json:"priority"`
	Days        []int64 `json:"days"`
	StartMinute int     `json:"start_minute"`
	EndMinute   int     `json:"end_minute"`
	BuyQty      int     `json:"buy_qty"`
	GetQty      int     `json:"get_qty"`
}

var ErrInvalidBogoPromo = errors.New("promo BOGO tidak valid")

func defaultBogoFields(req UpsertBogoPromoReq) UpsertBogoPromoReq {
	if req.EndMinute == 0 {
		req.EndMinute = 1440
	}
	if req.BuyQty == 0 {
		req.BuyQty = 1
	}
	if req.GetQty == 0 {
		req.GetQty = 1
	}
	return req
}

func validateBogoPromo(req UpsertBogoPromoReq) error {
	if name := strings.TrimSpace(req.Name); name == "" || len(name) > 120 {
		return fmt.Errorf("%w: nama wajib diisi (maksimal 120 karakter)", ErrInvalidBogoPromo)
	}
	if req.StartMinute < 0 || req.StartMinute >= 1440 || req.EndMinute <= 0 || req.EndMinute > 1440 || req.EndMinute == req.StartMinute {
		return fmt.Errorf("%w: rentang jam tidak valid", ErrInvalidBogoPromo)
	}
	for _, d := range req.Days {
		if d < 0 || d > 6 {
			return fmt.Errorf("%w: hari harus 0 sampai 6", ErrInvalidBogoPromo)
		}
	}
	if req.BuyQty < 1 || req.GetQty < 1 {
		return fmt.Errorf("%w: beli/gratis minimal 1", ErrInvalidBogoPromo)
	}
	return nil
}

// bogoFreeAt - apakah booking pada indeks ke-`existingCount` (0-based: jumlah
// booking yang SUDAH ada pada slot sama) mendapat lapangan gratis. Dalam tiap
// blok (buy+get), `get` posisi terakhir gratis. Murni (tanpa I/O) → mudah diuji.
func bogoFreeAt(existingCount, buy, get int) bool {
	if buy < 1 || get < 1 || existingCount < 0 {
		return false
	}
	pos := existingCount % (buy + get)
	return pos >= buy
}

// bogoWindowMatches - apakah localStart jatuh dalam hari & jam promo. Konvensi
// hari mengikuti waktu lokal tenant (0=Min..6=Sab). Window lintas tengah malam
// (end < start) dihitung berdasar hari saat promo MULAI, selaras pricing engine.
func bogoWindowMatches(p BogoPromo, localStart time.Time) bool {
	if len(p.Days) > 0 {
		wd := int64(localStart.Weekday()) // Go: 0=Sunday..6=Saturday
		matched := false
		for _, d := range p.Days {
			if d == wd {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}
	m := localStart.Hour()*60 + localStart.Minute()
	if p.StartMinute <= p.EndMinute {
		return m >= p.StartMinute && m < p.EndMinute
	}
	// Window lintas tengah malam: [start,1440) ∪ [0,end).
	return m >= p.StartMinute || m < p.EndMinute
}

// ── Repository ──────────────────────────────────────────────────────────────

func (r *Repository) ListActiveBogoPromos(ctx context.Context, tenantID uuid.UUID) ([]BogoPromo, error) {
	out := make([]BogoPromo, 0, 4)
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, tenant_id, name, active, priority, days,
		       start_minute, end_minute, buy_qty, get_qty, created_at, updated_at
		FROM bogo_promos
		WHERE tenant_id = $1 AND active = TRUE
		ORDER BY priority DESC, created_at ASC`, tenantID)
	return out, err
}

// CustomerIDByPhone - id customer via nomor HP (preview BOGO tanpa commit).
// Pelanggan hasil registrasi booking bersifat GLOBAL (customers.tenant_id NULL)
// dan terhubung ke tenant lewat bookings; sebagian lain per-tenant. Jadi cocokkan
// nomor dengan baris milik tenant ini ATAU global, utamakan yang per-tenant.
// (uuid.Nil, false) bila kosong/tak dikenal.
func (r *Repository) CustomerIDByPhone(ctx context.Context, tenantID uuid.UUID, phone string) (uuid.UUID, bool) {
	phone = strings.TrimSpace(phone)
	if phone == "" {
		return uuid.Nil, false
	}
	var id uuid.UUID
	if err := r.db.GetContext(ctx, &id,
		`SELECT id FROM customers
		 WHERE phone = $2 AND (tenant_id = $1 OR tenant_id IS NULL)
		 ORDER BY (tenant_id = $1) DESC NULLS LAST
		 LIMIT 1`,
		tenantID, phonenum.Canonical(phone)); err != nil {
		return uuid.Nil, false
	}
	return id, true
}

// CountSameSlotBookings - jumlah booking "hidup" (mengunci slot) milik customer
// pada slot identik (start & end sama). Dipakai mesin pairing BOGO untuk
// menentukan posisi booking berikutnya dalam blok buy/get.
func (r *Repository) CountSameSlotBookings(ctx context.Context, tenantID, customerID uuid.UUID, start, end time.Time) (int, error) {
	var n int
	err := r.db.GetContext(ctx, &n, `
		SELECT COUNT(*) FROM bookings
		WHERE tenant_id = $1 AND customer_id = $2
		  AND start_time = $3 AND end_time = $4
		  AND `+occupiedSlotSQL, tenantID, customerID, start, end)
	return n, err
}

// CancelledFreeLeg - leg "gratis" BOGO yang dibatalkan oleh re-evaluasi slot.
type CancelledFreeLeg struct {
	ID         uuid.UUID `db:"id"`
	ResourceID uuid.UUID `db:"resource_id"`
}

type bogoFreeLeg struct {
	ID                  uuid.UUID `db:"id"`
	ResourceID          uuid.UUID `db:"resource_id"`
	PricingRuleSnapshot JSONB     `db:"pricing_rule_snapshot"`
	CreatedAt           time.Time `db:"created_at"`
}

// bogoExcessFree - berapa leg "gratis" yang kelebihan (harus dibatalkan) bila
// ada [buyLegs] leg beli hidup & [freeLegs] leg gratis hidup, untuk promo
// beli[buy]gratis[get]. Tiap blok [buy] leg beli mendukung [get] leg gratis.
func bogoExcessFree(buyLegs, freeLegs, buy, get int) int {
	if buy < 1 {
		buy = 1
	}
	if get < 1 {
		get = 1
	}
	allowed := (buyLegs / buy) * get
	if ex := freeLegs - allowed; ex > 0 {
		return ex
	}
	return 0
}

// snapshotHasBogoName - true bila pricing_rule_snapshot memuat delta dari salah
// satu promo BOGO (nama cocok), untuk membedakan leg gratis BOGO dari diskon
// aturan harga lain yang kebetulan menggratiskan.
func snapshotHasBogoName(snapshot JSONB, names map[string]bool) bool {
	if len(snapshot) == 0 || len(names) == 0 {
		return false
	}
	var rules []struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(snapshot, &rules); err != nil {
		return false
	}
	for _, r := range rules {
		if names[strings.TrimSpace(r.Name)] {
			return true
		}
	}
	return false
}

// ReevaluateBogoFreeAtSlot - setelah sebuah leg "beli" (berbayar) di slot ini
// batal/hangus, batalkan leg "gratis" BOGO yang jadi yatim: jumlah leg gratis
// hidup melebihi yang masih didukung leg beli hidup. Promo butuh pasangan;
// pasangan hilang → gratis batal. Hanya membatalkan leg status pending/confirmed
// (sesi yang sudah aktif tak disentuh). Mengembalikan leg yang dibatalkan agar
// pemanggil bisa notif + emit realtime. Best-effort.
func (r *Repository) ReevaluateBogoFreeAtSlot(ctx context.Context, tenantID, customerID uuid.UUID, start, end time.Time) ([]CancelledFreeLeg, error) {
	if customerID == uuid.Nil {
		return nil, nil
	}
	promos, err := r.ListActiveBogoPromos(ctx, tenantID)
	if err != nil || len(promos) == 0 {
		return nil, err
	}

	// buy/get dari promo yang window-nya cocok; fallback promo pertama.
	loc := time.FixedZone("WIB", 7*3600)
	if tz, terr := r.GetTenantTimezone(ctx, tenantID); terr == nil {
		if l, lerr := time.LoadLocation(strings.TrimSpace(tz)); lerr == nil {
			loc = l
		}
	}
	localStart := start.In(loc)
	buy, get := promos[0].BuyQty, promos[0].GetQty
	for i := range promos {
		if bogoWindowMatches(promos[i], localStart) {
			buy, get = promos[i].BuyQty, promos[i].GetQty
			break
		}
	}
	if buy < 1 {
		buy = 1
	}
	if get < 1 {
		get = 1
	}
	names := make(map[string]bool, len(promos))
	for i := range promos {
		names[strings.TrimSpace(promos[i].Name)] = true
	}

	// Leg "beli" hidup (grand_total > 0) di slot identik.
	var buyLegs int
	if err := r.db.GetContext(ctx, &buyLegs, `
		SELECT COUNT(*) FROM bookings
		WHERE tenant_id = $1 AND customer_id = $2
		  AND start_time = $3 AND end_time = $4
		  AND grand_total > 0
		  AND `+occupiedSlotSQL, tenantID, customerID, start, end); err != nil {
		return nil, err
	}

	// Leg "gratis" (grand_total <= 0 via diskon aturan) hidup, terbaru dulu.
	var freeLegs []bogoFreeLeg
	if err := r.db.SelectContext(ctx, &freeLegs, `
		SELECT id, resource_id, pricing_rule_snapshot, created_at FROM bookings
		WHERE tenant_id = $1 AND customer_id = $2
		  AND start_time = $3 AND end_time = $4
		  AND grand_total <= 0 AND pricing_rule_discount < 0
		  AND `+occupiedSlotSQL+`
		ORDER BY created_at DESC`, tenantID, customerID, start, end); err != nil {
		return nil, err
	}

	// Hanya leg gratis yang memang dari promo BOGO.
	bogo := make([]bogoFreeLeg, 0, len(freeLegs))
	for _, f := range freeLegs {
		if snapshotHasBogoName(f.PricingRuleSnapshot, names) {
			bogo = append(bogo, f)
		}
	}

	excess := bogoExcessFree(buyLegs, len(bogo), buy, get)
	if excess <= 0 {
		return nil, nil
	}

	cancelled := make([]CancelledFreeLeg, 0, excess)
	for i := 0; i < excess && i < len(bogo); i++ {
		leg := bogo[i]
		res, uerr := r.db.ExecContext(ctx, `
			UPDATE bookings SET
				status = 'cancelled',
				cancelled_at = NOW(),
				cancelled_by = 'system',
				cancellation_reason = 'Promo batal, booking berbayar pasangannya tidak jadi.',
				last_status_changed_at = NOW()
			WHERE id = $1 AND tenant_id = $2 AND status IN ('pending','confirmed')`,
			leg.ID, tenantID)
		if uerr != nil {
			continue
		}
		if n, _ := res.RowsAffected(); n > 0 {
			r.InvalidateBookingCacheByID(ctx, leg.ID)
			cancelled = append(cancelled, CancelledFreeLeg{ID: leg.ID, ResourceID: leg.ResourceID})
		}
	}
	return cancelled, nil
}

// ── Service ─────────────────────────────────────────────────────────────────

// bogoFreeForBooking - apakah lapangan untuk booking ini GRATIS karena promo
// BOGO. Mengembalikan (gratis, nama promo). customerID nil / tanpa promo cocok
// → tidak gratis. Aman dipanggil walau fitur tak terpasang (tabel kosong).
func (s *Service) bogoFreeForBooking(ctx context.Context, tenantID, customerID uuid.UUID, start, end, localStart time.Time) (bool, string) {
	free, _, name := s.bogoProgressForBooking(ctx, tenantID, customerID, start, end, localStart)
	return free, name
}

// bogoProgressForBooking - status pairing BOGO untuk slot ini, dipakai preview
// agar app bisa menuntun customer. Mengembalikan:
//   - free      : lapangan ini GRATIS (melengkapi pasangan di slot sama).
//   - nextFree  : lapangan ini bayar, TAPI 1 booking identik berikutnya GRATIS
//     (nudge "pesan 1 lagi di jam ini → gratis").
//   - promoName : nama promo pemicu (window cocok), kosong bila tak ada promo.
//
// customerID nil tetap dihitung dengan n=0 (asumsi booking pertama), sehingga
// nudge tetap muncul untuk customer yang belum teridentifikasi. Aman dipanggil
// walau fitur tak terpasang (tabel kosong → promoName kosong, dua-duanya false).
func (s *Service) bogoProgressForBooking(ctx context.Context, tenantID, customerID uuid.UUID, start, end, localStart time.Time) (free bool, nextFree bool, promoName string) {
	promos, err := s.repo.ListActiveBogoPromos(ctx, tenantID)
	if err != nil || len(promos) == 0 {
		return false, false, ""
	}
	var matched *BogoPromo
	for i := range promos {
		if bogoWindowMatches(promos[i], localStart) {
			matched = &promos[i]
			break
		}
	}
	if matched == nil {
		return false, false, ""
	}
	n := 0
	if customerID != uuid.Nil {
		if cnt, cerr := s.repo.CountSameSlotBookings(ctx, tenantID, customerID, start, end); cerr == nil {
			n = cnt
		} else {
			return false, false, ""
		}
	}
	free = bogoFreeAt(n, matched.BuyQty, matched.GetQty)
	// Bila lapangan ini bayar (leg "buy"), satu booking identik berikutnya jatuh
	// di posisi n+1 - gratis bila itu leg "get".
	nextFree = !free && bogoFreeAt(n+1, matched.BuyQty, matched.GetQty)
	return free, nextFree, matched.Name
}

// ── Admin CRUD: repository ───────────────────────────────────────────────────

// ListBogoPromos - semua promo (aktif & nonaktif) untuk layar admin.
func (r *Repository) ListBogoPromos(ctx context.Context, tenantID uuid.UUID) ([]BogoPromo, error) {
	out := make([]BogoPromo, 0, 4)
	err := r.db.SelectContext(ctx, &out, `
		SELECT id, tenant_id, name, active, priority, days,
		       start_minute, end_minute, buy_qty, get_qty, created_at, updated_at
		FROM bogo_promos
		WHERE tenant_id = $1
		ORDER BY priority DESC, created_at ASC`, tenantID)
	return out, err
}

func (r *Repository) CreateBogoPromo(ctx context.Context, tenantID uuid.UUID, req UpsertBogoPromoReq) (*BogoPromo, error) {
	active := true
	if req.Active != nil {
		active = *req.Active
	}
	var out BogoPromo
	err := r.db.GetContext(ctx, &out, `
		INSERT INTO bogo_promos
			(tenant_id, name, active, priority, days, start_minute, end_minute, buy_qty, get_qty)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		RETURNING id, tenant_id, name, active, priority, days,
		          start_minute, end_minute, buy_qty, get_qty, created_at, updated_at`,
		tenantID, req.Name, active, req.Priority, pq.Int64Array(req.Days),
		req.StartMinute, req.EndMinute, req.BuyQty, req.GetQty)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *Repository) UpdateBogoPromo(ctx context.Context, id, tenantID uuid.UUID, req UpsertBogoPromoReq) (*BogoPromo, error) {
	active := true
	if req.Active != nil {
		active = *req.Active
	}
	var out BogoPromo
	err := r.db.GetContext(ctx, &out, `
		UPDATE bogo_promos SET
			name=$3, active=$4, priority=$5, days=$6,
			start_minute=$7, end_minute=$8, buy_qty=$9, get_qty=$10, updated_at=now()
		WHERE id=$1 AND tenant_id=$2
		RETURNING id, tenant_id, name, active, priority, days,
		          start_minute, end_minute, buy_qty, get_qty, created_at, updated_at`,
		id, tenantID, req.Name, active, req.Priority, pq.Int64Array(req.Days),
		req.StartMinute, req.EndMinute, req.BuyQty, req.GetQty)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *Repository) DeleteBogoPromo(ctx context.Context, id, tenantID uuid.UUID) error {
	_, err := r.db.ExecContext(ctx,
		`DELETE FROM bogo_promos WHERE id=$1 AND tenant_id=$2`, id, tenantID)
	return err
}

// ── Admin CRUD: service ──────────────────────────────────────────────────────

func (s *Service) ListBogoPromos(ctx context.Context, tenantID string) ([]BogoPromo, error) {
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListBogoPromos(ctx, tID)
}

func (s *Service) CreateBogoPromo(ctx context.Context, tenantID string, req UpsertBogoPromoReq) (*BogoPromo, error) {
	req = defaultBogoFields(req)
	if err := validateBogoPromo(req); err != nil {
		return nil, err
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.CreateBogoPromo(ctx, tID, req)
}

func (s *Service) UpdateBogoPromo(ctx context.Context, id, tenantID string, req UpsertBogoPromoReq) (*BogoPromo, error) {
	req = defaultBogoFields(req)
	if err := validateBogoPromo(req); err != nil {
		return nil, err
	}
	rID, err := uuid.Parse(id)
	if err != nil {
		return nil, err
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.UpdateBogoPromo(ctx, rID, tID, req)
}

func (s *Service) DeleteBogoPromo(ctx context.Context, id, tenantID string) error {
	rID, err := uuid.Parse(id)
	if err != nil {
		return err
	}
	tID, err := uuid.Parse(tenantID)
	if err != nil {
		return err
	}
	return s.repo.DeleteBogoPromo(ctx, rID, tID)
}

// ── Admin CRUD: handler ──────────────────────────────────────────────────────

func (h *Handler) ListBogoPromos(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	promos, err := h.service.ListBogoPromos(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMUAT PROMO BOGO"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": promos})
}

func (h *Handler) CreateBogoPromo(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	var req UpsertBogoPromoReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "PAYLOAD PROMO BOGO TIDAK VALID"})
		return
	}
	promo, err := h.service.CreateBogoPromo(c.Request.Context(), tenantID, req)
	if err != nil {
		if errors.Is(err, ErrInvalidBogoPromo) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMBUAT PROMO BOGO"})
		return
	}
	c.JSON(http.StatusCreated, promo)
}

func (h *Handler) UpdateBogoPromo(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	id := c.Param("id")
	var req UpsertBogoPromoReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "PAYLOAD PROMO BOGO TIDAK VALID"})
		return
	}
	promo, err := h.service.UpdateBogoPromo(c.Request.Context(), id, tenantID, req)
	if err != nil {
		if errors.Is(err, ErrInvalidBogoPromo) {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MEMPERBARUI PROMO BOGO"})
		return
	}
	c.JSON(http.StatusOK, promo)
}

func (h *Handler) DeleteBogoPromo(c *gin.Context) {
	tenantID := c.MustGet("tenantID").(string)
	id := c.Param("id")
	if err := h.service.DeleteBogoPromo(c.Request.Context(), id, tenantID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "GAGAL MENGHAPUS PROMO BOGO"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ── Publik: daftar promo BOGO aktif (untuk badge di sisi customer) ───────────

// PublicBogoPromo - subset aman-publik dari BogoPromo (tanpa id/tenant).
type PublicBogoPromo struct {
	Name        string        `json:"name"`
	Days        pq.Int64Array `json:"days"`
	StartMinute int           `json:"start_minute"`
	EndMinute   int           `json:"end_minute"`
	BuyQty      int           `json:"buy_qty"`
	GetQty      int           `json:"get_qty"`
}

func (s *Service) PublicActiveBogoPromos(ctx context.Context, tenantID uuid.UUID) ([]PublicBogoPromo, error) {
	promos, err := s.repo.ListActiveBogoPromos(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	out := make([]PublicBogoPromo, 0, len(promos))
	for i := range promos {
		p := &promos[i]
		out = append(out, PublicBogoPromo{
			Name: p.Name, Days: p.Days, StartMinute: p.StartMinute,
			EndMinute: p.EndMinute, BuyQty: p.BuyQty, GetQty: p.GetQty,
		})
	}
	return out, nil
}

func (h *Handler) PublicListActiveBogo(c *gin.Context) {
	tenantID, err := uuid.Parse(strings.TrimSpace(c.Query("tenant_id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	items, err := h.service.PublicActiveBogoPromos(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "gagal mengambil promo BOGO"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}
