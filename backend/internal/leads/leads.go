// Package leads = CRM sales Bookinaja (calon merchant). Fase 1: sumber utama dari
// WhatsApp inbound (auto-buat lead saat kontak baru), plus entri manual. UI di
// admin.bookinaja.com. Lihat docs/whatsapp-crm-leads-spec.md.
package leads

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"

	"github.com/helwiza/backend/internal/platform/whatsapp"
)

var errNotFound = errors.New("leads: tidak ditemukan")

// validStages = tahap pipeline yang diizinkan (sinkron dengan CHECK di migrasi).
var validStages = map[string]bool{
	"new": true, "contacted": true, "demo": true,
	"trial": true, "won": true, "lost": true,
}

// validFit & validPriority = domain terbatas (kosong = belum dinilai).
var validFit = map[string]bool{"": true, "high": true, "medium": true, "low": true}
var validPriority = map[string]bool{"": true, "prioritize": true, "research": true, "nurture": true}

// Lead = satu calon merchant. Kolom di-key eksplisit karena repo pakai SELECT *:
// menambah kolom DB tanpa field di sini membuat SEMUA read gagal (sqlx safe-mode).
type Lead struct {
	ID                 uuid.UUID  `db:"id" json:"id"`
	ContactID          *uuid.UUID `db:"contact_id" json:"contact_id,omitempty"`
	Name               string     `db:"name" json:"name"`
	Phone              string     `db:"phone" json:"phone"`
	PhoneNorm          string     `db:"phone_norm" json:"phone_norm"`
	Source             string     `db:"source" json:"source"`
	Stage              string     `db:"stage" json:"stage"`
	OwnerAdmin         string     `db:"owner_admin" json:"owner_admin"`
	OwnerPICID         *uuid.UUID `db:"owner_pic_id" json:"owner_pic_id,omitempty"`
	ConvertedTenantID  *uuid.UUID `db:"converted_tenant_id" json:"converted_tenant_id,omitempty"`
	Note               string     `db:"note" json:"note"`
	BusinessCategory   string     `db:"business_category" json:"business_category"`
	AppMode            string     `db:"app_mode" json:"app_mode"`
	City               string     `db:"city" json:"city"`
	Area               string     `db:"area" json:"area"`
	Fit                string     `db:"fit" json:"fit"`
	Priority           string     `db:"priority" json:"priority"`
	UseCase            string     `db:"use_case" json:"use_case"`
	SourceURL          string     `db:"source_url" json:"source_url"`
	Province           string     `db:"province" json:"province"`
	Rating             float64    `db:"rating" json:"rating"`
	ReviewCount        int        `db:"review_count" json:"review_count"`
	MapsURL            string     `db:"maps_url" json:"maps_url"`
	Website            string     `db:"website" json:"website"`
	ImportBatchID      *uuid.UUID `db:"import_batch_id" json:"import_batch_id,omitempty"`
	LastActivityAt     *time.Time `db:"last_activity_at" json:"last_activity_at,omitempty"`
	FirstContactedAt   *time.Time `db:"first_contacted_at" json:"first_contacted_at,omitempty"`
	LastContactedAt    *time.Time `db:"last_contacted_at" json:"last_contacted_at,omitempty"`
	LastContactChannel string     `db:"last_contact_channel" json:"last_contact_channel"`
	LastContactOutcome string     `db:"last_contact_outcome" json:"last_contact_outcome"`
	NextFollowUpAt     *time.Time `db:"next_follow_up_at" json:"next_follow_up_at,omitempty"`
	CreatedAt          time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt          time.Time  `db:"updated_at" json:"updated_at"`
}

func (r *Repository) RecordOutreach(ctx context.Context, id uuid.UUID, channel, outcome, remark string, nextFollowUp *time.Time, actorEmail string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Tak tertarik / nomor salah tidak perlu di-follow-up lagi.
	if outcome == "not_interested" || outcome == "wrong_number" {
		nextFollowUp = nil
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE leads SET
			stage = CASE
				WHEN $3::text='not_interested' AND stage NOT IN ('trial','won') THEN 'lost'
				WHEN stage='new' THEN 'contacted'
				WHEN stage='lost' AND $3::text IN ('connected','callback','interested') THEN 'contacted'
				ELSE stage END,
			first_contacted_at = COALESCE(first_contacted_at, now()),
			last_contacted_at = now(), last_contact_channel=$2,
			last_contact_outcome=$3::text, next_follow_up_at=$4,
			last_activity_at=now(), updated_at=now()
		WHERE id=$1`, id, channel, outcome, nextFollowUp)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	detail := outcome
	if strings.TrimSpace(remark) != "" {
		detail += "|" + strings.TrimSpace(remark)
	}
	if nextFollowUp != nil {
		detail += "|followup:" + nextFollowUp.UTC().Format(time.RFC3339)
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO crm_lead_activities(lead_id,pic_id,actor_email,event_type,from_value,to_value)
		SELECT id,owner_pic_id,$2,'outreach',$3,$4 FROM leads WHERE id=$1`,
		id, actorEmail, channel, detail)
	if err != nil {
		return err
	}
	return tx.Commit()
}

// normalizePhone menyeragamkan nomor ke format 62xxxx (tanpa '+', spasi, atau
// tanda hubung). Kosong bila tak ada digit. Dipakai untuk dedup lintas import.
func normalizePhone(phone string) string {
	var b strings.Builder
	for _, r := range phone {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	p := b.String()
	if p == "" {
		return ""
	}
	if strings.HasPrefix(p, "0") {
		return "62" + p[1:]
	}
	if strings.HasPrefix(p, "620") {
		return "62" + p[3:]
	}
	return p
}

// normalizeAppMode memetakan label bebas ("Booking + POS", "POS Only") ke domain
// produk (booking_pos|booking|pos). Kosong bila tak dikenal.
func normalizeAppMode(v string) string {
	s := strings.ToLower(strings.TrimSpace(v))
	hasBooking := strings.Contains(s, "booking")
	hasPOS := strings.Contains(s, "pos")
	switch {
	case hasBooking && hasPOS:
		return "booking_pos"
	case hasBooking:
		return "booking"
	case hasPOS:
		return "pos"
	default:
		return ""
	}
}

// --- Repository ---

type Repository struct{ db *sqlx.DB }

func NewRepository(db *sqlx.DB) *Repository { return &Repository{db: db} }

// Create menambah lead manual.
func (r *Repository) Create(ctx context.Context, l *Lead) (uuid.UUID, error) {
	var id uuid.UUID
	err := r.db.QueryRowxContext(ctx, `
		INSERT INTO leads (name, phone, phone_norm, source, stage, owner_admin, note,
			business_category, app_mode, city, area, fit, priority, use_case, source_url,
			last_activity_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, now())
		RETURNING id
	`, l.Name, l.Phone, normalizePhone(l.Phone), orDefault(l.Source, "manual"),
		orDefault(l.Stage, "new"), l.OwnerAdmin, l.Note, canonCategory(l.BusinessCategory), l.AppMode,
		canonCity(l.City), l.Area, l.Fit, l.Priority, l.UseCase, l.SourceURL).Scan(&id)
	var pqErr *pq.Error
	if errors.As(err, &pqErr) && pqErr.Code == "23505" {
		return id, errPhoneTaken
	}
	return id, err
}

// Filter = kriteria worklist leads. Field kosong = tak menyaring.
type Filter struct {
	Stage       string
	Fit         string
	Priority    string
	City        string
	AppMode     string
	Owner       string
	ContactID   string // tautan ke whatsapp_contacts (cross-link WA)
	Province    string
	BatchID     string // import_batch_id
	Q           string // cari di nama/telepon/kategori
	StaleDays   int    // >0: hanya lead non-terminal yang mangkrak >= N hari
	FollowUpDue bool   // jadwal follow-up sudah jatuh tempo
	Limit       int
	Offset      int
}

// terminalStages = stage yang tak dihitung "mangkrak".
const terminalStagesSQL = "('won','lost')"

// List mengembalikan lead terfilter (worklist), fit tinggi & terbaru dulu.
func (r *Repository) List(ctx context.Context, f Filter) ([]Lead, int, error) {
	var (
		clauses []string
		args    []any
		i       = 1
	)
	add := func(cond string, val any) {
		clauses = append(clauses, fmt.Sprintf(cond, i))
		args = append(args, val)
		i++
	}
	if f.Stage != "" {
		add("stage = $%d", f.Stage)
	}
	if f.Fit != "" {
		add("fit = $%d", f.Fit)
	}
	if f.Priority != "" {
		add("priority = $%d", f.Priority)
	}
	if f.City != "" {
		add("city = $%d", f.City)
	}
	if f.AppMode != "" {
		add("app_mode = $%d", f.AppMode)
	}
	if f.Owner != "" {
		add("owner_admin = $%d", f.Owner)
	}
	if f.ContactID != "" {
		add("contact_id = $%d", f.ContactID)
	}
	if f.Province != "" {
		add("province = $%d", f.Province)
	}
	if f.BatchID != "" {
		add("import_batch_id::text = $%d", f.BatchID)
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		// Satu argumen dipakai tiga placeholder (nama/telepon/kategori).
		clauses = append(clauses, fmt.Sprintf(
			"(name ILIKE '%%' || $%d || '%%' OR phone ILIKE '%%' || $%d || '%%' OR business_category ILIKE '%%' || $%d || '%%')",
			i, i, i))
		args = append(args, q)
		i++
	}
	if f.StaleDays > 0 {
		clauses = append(clauses, fmt.Sprintf(
			"stage NOT IN %s AND COALESCE(last_activity_at, created_at) < now() - ($%d || ' days')::interval",
			terminalStagesSQL, i))
		args = append(args, f.StaleDays)
		i++
	}
	if f.FollowUpDue {
		clauses = append(clauses, fmt.Sprintf("stage NOT IN %s AND next_follow_up_at IS NOT NULL AND next_follow_up_at <= now()", terminalStagesSQL))
	}

	where := ""
	if len(clauses) > 0 {
		where = "WHERE " + strings.Join(clauses, " AND ")
	}
	var total int
	if err := r.db.GetContext(ctx, &total, "SELECT count(*) FROM leads "+where, args...); err != nil {
		return nil, 0, err
	}
	limit := f.Limit
	if limit <= 0 || limit > 1000 {
		limit = 100
	}
	query := fmt.Sprintf(`
		SELECT * FROM leads %s
		ORDER BY CASE WHEN next_follow_up_at IS NOT NULL AND next_follow_up_at <= now() AND stage NOT IN ('won','lost') THEN 0 ELSE 1 END,
			next_follow_up_at ASC NULLS LAST,
			CASE fit WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END,
			last_activity_at DESC NULLS LAST, created_at DESC
		LIMIT $%d OFFSET $%d`, where, i, i+1)
	args = append(args, limit, f.Offset)

	var out []Lead
	err := r.db.SelectContext(ctx, &out, query, args...)
	return out, total, err
}

// StageCount = jumlah lead per stage untuk header funnel worklist.
type Stats struct {
	ByStage     map[string]int `json:"by_stage"`
	ByCity      map[string]int `json:"by_city"`
	ByProvince  map[string]int `json:"by_province"`
	Batches     []ImportBatch  `json:"batches"`
	Total       int            `json:"total"`
	Stale       int            `json:"stale"`
	FollowUpDue int            `json:"follow_up_due"`
}

// Stats meringkas funnel + lead mangkrak (>7 hari, non-terminal).
func (r *Repository) Stats(ctx context.Context) (*Stats, error) {
	st := &Stats{ByStage: map[string]int{}, ByCity: map[string]int{}, ByProvince: map[string]int{}, Batches: []ImportBatch{}}

	rows, err := r.db.QueryxContext(ctx, `SELECT stage, count(*) FROM leads GROUP BY stage`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var s string
		var n int
		if err := rows.Scan(&s, &n); err != nil {
			rows.Close()
			return nil, err
		}
		st.ByStage[s] = n
		st.Total += n
	}
	rows.Close()

	cityRows, err := r.db.QueryxContext(ctx,
		`SELECT COALESCE(NULLIF(city,''),'(tanpa kota)'), count(*) FROM leads GROUP BY 1 ORDER BY 2 DESC`)
	if err != nil {
		return nil, err
	}
	for cityRows.Next() {
		var c string
		var n int
		if err := cityRows.Scan(&c, &n); err != nil {
			cityRows.Close()
			return nil, err
		}
		st.ByCity[c] = n
	}
	cityRows.Close()

	provRows, err := r.db.QueryxContext(ctx,
		`SELECT province, count(*) FROM leads WHERE province <> '' GROUP BY 1`)
	if err != nil {
		return nil, err
	}
	for provRows.Next() {
		var p string
		var n int
		if err := provRows.Scan(&p, &n); err != nil {
			provRows.Close()
			return nil, err
		}
		st.ByProvince[p] = n
	}
	provRows.Close()
	if err := r.db.SelectContext(ctx, &st.Batches, `
		SELECT import_batch_id::text AS id, min(created_at) AS created_at, count(*) AS total,
			COALESCE(string_agg(DISTINCT NULLIF(city,''), ', '), '') AS cities
		FROM leads WHERE import_batch_id IS NOT NULL
		GROUP BY import_batch_id ORDER BY min(created_at) DESC LIMIT 30`); err != nil {
		return nil, err
	}

	if err := r.db.GetContext(ctx, &st.Stale, fmt.Sprintf(`
		SELECT count(*) FROM leads
		WHERE stage NOT IN %s
			AND COALESCE(last_activity_at, created_at) < now() - interval '7 days'`,
		terminalStagesSQL)); err != nil {
		return nil, err
	}
	if err := r.db.GetContext(ctx, &st.FollowUpDue, fmt.Sprintf(`
		SELECT count(*) FROM leads WHERE stage NOT IN %s
		AND next_follow_up_at IS NOT NULL AND next_follow_up_at <= now()`, terminalStagesSQL)); err != nil {
		return nil, err
	}
	return st, nil
}

// ImportBatch = satu kali impor (utk filter per batch).
type ImportBatch struct {
	ID        string    `db:"id" json:"id"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
	Total     int       `db:"total" json:"total"`
	Cities    string    `db:"cities" json:"cities"`
}

// ImportRow = satu baris hasil parse file (sudah dipetakan kolomnya di frontend).
type ImportRow struct {
	Name             string `json:"name"`
	Phone            string `json:"phone"`
	BusinessCategory string `json:"business_category"`
	AppMode          string `json:"app_mode"`
	City             string `json:"city"`
	Area             string `json:"area"`
	Fit              string `json:"fit"`
	Priority         string `json:"priority"`
	UseCase          string `json:"use_case"`
	SourceURL        string `json:"source_url"`
	Province         string `json:"province"`
	Rating           string `json:"rating"`       // "4,6" / "4.6"
	ReviewCount      string `json:"review_count"` // "1.234" / "1234"
	MapsURL          string `json:"maps_url"`
	Website          string `json:"website"`
}

// ImportResult = ringkasan hasil bulk import.
type ImportResult struct {
	BatchID  uuid.UUID `json:"batch_id"`
	Total    int       `json:"total"`
	Created  int       `json:"created"`
	Updated  int       `json:"updated"`
	Skipped  int       `json:"skipped"`
	Messages []string  `json:"messages,omitempty"`
}

// canonFit/canonPriority menyeragamkan label bebas ke domain.
func canonFit(v string) string {
	s := strings.ToLower(strings.TrimSpace(v))
	if validFit[s] {
		return s
	}
	return ""
}

func canonPriority(v string) string {
	s := strings.ToLower(strings.TrimSpace(v))
	if validPriority[s] {
		return s
	}
	return ""
}

// BulkImport meng-upsert baris hasil import berdasarkan nomor ternormalisasi.
// Baru = INSERT (stage 'new'); nomor sudah ada = lengkapi field yang kosong saja
// (tak menimpa progres sales: stage/owner/note dibiarkan). Baris tanpa nomor
// valid & tanpa nama dilewati.
func (r *Repository) BulkImport(ctx context.Context, rows []ImportRow, batchID *uuid.UUID) (*ImportResult, error) {
	batch := uuid.New()
	if batchID != nil {
		batch = *batchID // lanjutan file besar yang dikirim bertahap
	}
	res := &ImportResult{BatchID: batch, Total: len(rows)}

	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	seen := map[string]bool{}
	for idx, row := range rows {
		name := strings.TrimSpace(row.Name)
		phone := strings.TrimSpace(row.Phone)
		norm := normalizePhone(phone)
		if norm == "" && name == "" {
			res.Skipped++
			continue
		}
		// Dedup dalam satu file: nomor sama muncul lagi -> lewati.
		if norm != "" {
			if seen[norm] {
				res.Skipped++
				continue
			}
			seen[norm] = true
		}

		row.BusinessCategory = canonCategory(row.BusinessCategory)
		city := canonCity(row.City)
		fit := canonFit(row.Fit)
		prio := canonPriority(row.Priority)
		mode := normalizeAppMode(row.AppMode)
		rating := parseRating(row.Rating)
		reviews := parseCount(row.ReviewCount)
		// Suhu otomatis bila file tak menyertakan fit: hanya mengisi lead yang
		// belum dinilai (tak menimpa penilaian manual).
		explicitFit := fit != ""
		if !explicitFit {
			fit = AutoFit(row.BusinessCategory, rating, reviews)
		}
		province := strings.TrimSpace(row.Province)
		mapsURL := strings.TrimSpace(row.MapsURL)
		website := strings.TrimSpace(row.Website)

		if norm == "" {
			// Tanpa nomor: kenali dari nama + kota supaya impor ulang tidak dobel.
			var exists bool
			if err := tx.GetContext(ctx, &exists, `SELECT EXISTS (SELECT 1 FROM leads
				WHERE lower(trim(name)) = lower($1) AND lower(city) = lower($2))`, name, city); err != nil {
				return nil, err
			}
			if exists {
				res.Skipped++
				continue
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO leads (name, phone, phone_norm, source, stage, business_category,
					app_mode, city, area, fit, priority, use_case, source_url, import_batch_id,
					province, rating, review_count, maps_url, website, last_activity_at)
				VALUES ($1,$2,'','import','new',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now())
			`, name, phone, row.BusinessCategory, mode, city,
				strings.TrimSpace(row.Area), fit, prio, strings.TrimSpace(row.UseCase),
				strings.TrimSpace(row.SourceURL), batch,
				province, rating, reviews, mapsURL, website); err != nil {
				res.Messages = append(res.Messages, fmt.Sprintf("baris %d gagal: %v", idx+1, err))
				continue
			}
			res.Created++
			continue
		}

		// Bisnis yang sudah ada tapi belum punya nomor HP (kosong / telepon
		// kantor): lengkapi, jangan buat baru.
		if name != "" && validWA.MatchString(norm) {
			if _, err := tx.ExecContext(ctx, `
				UPDATE leads SET phone=$1, phone_norm=$2, updated_at=now()
				WHERE id = (SELECT l.id FROM leads l WHERE NOT (`+validWASQL+`) AND contact_id IS NULL
						AND lower(trim(name)) = lower($3) AND lower(city) = lower($4)
						ORDER BY created_at LIMIT 1)
				  AND NOT EXISTS (SELECT 1 FROM leads WHERE phone_norm=$2)`, phone, norm, name, city); err != nil {
				return nil, err
			}
		}

		// Upsert by phone_norm. Data yang sudah ada menang: impor
		// hanya mengisi kolom kosong, tidak menimpa perbaikan tim.
		var inserted bool
		err := tx.QueryRowxContext(ctx, `
			INSERT INTO leads (name, phone, phone_norm, source, stage, business_category,
				app_mode, city, area, fit, priority, use_case, source_url, import_batch_id,
				province, rating, review_count, maps_url, website, last_activity_at)
			VALUES ($1,$2,$3,'import','new',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
			ON CONFLICT (phone_norm) WHERE phone_norm <> '' DO UPDATE SET
				name = COALESCE(NULLIF(leads.name,''), EXCLUDED.name),
				business_category = COALESCE(NULLIF(leads.business_category,''), EXCLUDED.business_category),
				app_mode = COALESCE(NULLIF(leads.app_mode,''), EXCLUDED.app_mode),
				city = COALESCE(NULLIF(leads.city,''), EXCLUDED.city),
				area = COALESCE(NULLIF(leads.area,''), EXCLUDED.area),
				fit = CASE WHEN $18 THEN COALESCE(NULLIF(EXCLUDED.fit,''), leads.fit)
					WHEN leads.fit = '' THEN EXCLUDED.fit ELSE leads.fit END,
				province = COALESCE(NULLIF(leads.province,''), EXCLUDED.province),
				rating = CASE WHEN EXCLUDED.rating > 0 THEN EXCLUDED.rating ELSE leads.rating END,
				review_count = CASE WHEN EXCLUDED.review_count > 0 THEN EXCLUDED.review_count ELSE leads.review_count END,
				maps_url = COALESCE(NULLIF(leads.maps_url,''), EXCLUDED.maps_url),
				website = COALESCE(NULLIF(leads.website,''), EXCLUDED.website),
				priority = COALESCE(NULLIF(EXCLUDED.priority,''), leads.priority),
				use_case = COALESCE(NULLIF(leads.use_case,''), EXCLUDED.use_case),
				source_url = COALESCE(NULLIF(leads.source_url,''), EXCLUDED.source_url),
				import_batch_id = EXCLUDED.import_batch_id,
				updated_at = now()
			RETURNING (xmax = 0) AS inserted
		`, name, phone, norm, row.BusinessCategory, mode, city,
			strings.TrimSpace(row.Area), fit, prio, strings.TrimSpace(row.UseCase),
			strings.TrimSpace(row.SourceURL), batch,
			province, rating, reviews, mapsURL, website, explicitFit).Scan(&inserted)
		if err != nil {
			res.Messages = append(res.Messages, fmt.Sprintf("baris %d gagal: %v", idx+1, err))
			continue
		}
		if inserted {
			res.Created++
		} else {
			res.Updated++
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return res, nil
}

// PatchInput = field yang boleh diubah dari UI. nil = tak diubah.
type PatchInput struct {
	Stage            *string
	OwnerAdmin       *string
	Note             *string
	Fit              *string
	Priority         *string
	BusinessCategory *string
	AppMode          *string
	City             *string
	Area             *string
	UseCase          *string
	SourceURL        *string
	OwnerPICID       *uuid.UUID
	OwnerPICIDSet    bool
	ActorEmail       string // siapa yang mengubah, untuk riwayat
}

// Patch memutakhirkan sebagian field lead. Field nil = tak diubah.
func (r *Repository) Patch(ctx context.Context, id uuid.UUID, in PatchInput) error {
	if in.BusinessCategory != nil {
		v := canonCategory(*in.BusinessCategory)
		in.BusinessCategory = &v
	}
	if in.City != nil {
		v := canonCity(*in.City)
		in.City = &v
	}
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var before struct {
		Stage      string `db:"stage"`
		OwnerAdmin string `db:"owner_admin"`
		Note       string `db:"note"`
	}
	if err = tx.GetContext(ctx, &before, `SELECT stage,owner_admin,note FROM leads WHERE id=$1 FOR UPDATE`, id); errors.Is(err, sql.ErrNoRows) {
		return errNotFound
	} else if err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE leads SET
			stage = COALESCE($2, stage),
			owner_admin = COALESCE($3, owner_admin),
			note = COALESCE($4, note),
			fit = COALESCE($5, fit),
			priority = COALESCE($6, priority),
			business_category = COALESCE($7, business_category),
			app_mode = COALESCE($8, app_mode),
			city = COALESCE($9, city),
			area = COALESCE($10, area),
			use_case = COALESCE($11, use_case),
			source_url = COALESCE($12, source_url),
			owner_pic_id = CASE WHEN $13 THEN $14 ELSE owner_pic_id END,
			first_contacted_at = CASE
				WHEN first_contacted_at IS NULL AND COALESCE($2,stage) <> 'new' THEN now()
				ELSE first_contacted_at END,
			last_activity_at = now(),
			updated_at = now()
		WHERE id = $1
	`, id, in.Stage, in.OwnerAdmin, in.Note, in.Fit, in.Priority,
		in.BusinessCategory, in.AppMode, in.City, in.Area, in.UseCase, in.SourceURL,
		in.OwnerPICIDSet, in.OwnerPICID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	if in.OwnerAdmin != nil {
		if _, err = tx.ExecContext(ctx, `UPDATE whatsapp_contacts c SET assignee=$2,updated_at=now() FROM leads l WHERE l.id=$1 AND l.contact_id=c.id`, id, *in.OwnerAdmin); err != nil {
			return err
		}
	}
	if in.Stage != nil && *in.Stage != before.Stage {
		_, _ = tx.ExecContext(ctx, `INSERT INTO crm_lead_activities(lead_id,pic_id,actor_email,event_type,from_value,to_value) SELECT id,owner_pic_id,$4,'stage_changed',$2,$3 FROM leads WHERE id=$1`, id, before.Stage, *in.Stage, in.ActorEmail)
	}
	if in.OwnerAdmin != nil && *in.OwnerAdmin != before.OwnerAdmin {
		_, _ = tx.ExecContext(ctx, `INSERT INTO crm_lead_activities(lead_id,pic_id,actor_email,event_type,from_value,to_value) SELECT id,owner_pic_id,$4,'assigned',$2,$3 FROM leads WHERE id=$1`, id, before.OwnerAdmin, *in.OwnerAdmin, in.ActorEmail)
	}
	if in.Note != nil && *in.Note != before.Note {
		_, _ = tx.ExecContext(ctx, `INSERT INTO crm_lead_activities(lead_id,pic_id,actor_email,event_type,to_value) SELECT id,owner_pic_id,$3,'note',$2 FROM leads WHERE id=$1`, id, *in.Note, in.ActorEmail)
	}
	return tx.Commit()
}

// Convert menandai lead 'won' + menautkan tenant hasil konversi.
func (r *Repository) Convert(ctx context.Context, id, tenantID uuid.UUID) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE leads SET stage = 'won', converted_tenant_id = $2,
			last_activity_at = now(), updated_at = now()
		WHERE id = $1
	`, id, tenantID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	return nil
}

// --- Handler (platform admin) ---

type Handler struct{ repo *Repository }

func NewHandler(repo *Repository) *Handler { return &Handler{repo: repo} }

// ContactHook mengembalikan callback untuk dipasang ke whatsapp.Service.
func (r *Repository) ContactHook() whatsapp.NewContactHook {
	return func(ctx context.Context, c *whatsapp.Contact) {
		name := c.ProfileName
		if name == "" {
			name = c.WAPhone
		}
		if err := r.EnsureFromContact(ctx, c.ID, name, c.WAPhone, leadSource(c.Source)); err != nil {
			log.Printf("[leads] gagal menyambungkan kontak WA %s ke lead: %v", c.ID, err)
			return
		}
		if enabled, _ := r.PICSettings(ctx); enabled {
			_, _ = r.AutoAssignUnowned(ctx, 1)
		}
	}
}

func (h *Handler) List(c *gin.Context) {
	stage := strings.TrimSpace(c.Query("stage"))
	if stage != "" && !validStages[stage] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "stage tidak valid"})
		return
	}
	staleDays, _ := strconv.Atoi(c.Query("stale_days"))
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	f := Filter{
		Stage:       stage,
		Fit:         canonFit(c.Query("fit")),
		Priority:    canonPriority(c.Query("priority")),
		City:        strings.TrimSpace(c.Query("city")),
		AppMode:     normalizeAppMode(c.Query("app_mode")),
		Owner:       strings.TrimSpace(c.Query("owner")),
		ContactID:   strings.TrimSpace(c.Query("contact_id")),
		Province:    strings.TrimSpace(c.Query("province")),
		BatchID:     strings.TrimSpace(c.Query("batch_id")),
		Q:           c.Query("q"),
		StaleDays:   staleDays,
		FollowUpDue: c.Query("follow_up") == "due",
		Limit:       limit,
		Offset:      offset,
	}
	out, total, err := h.repo.List(c.Request.Context(), f)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"leads": out, "total": total})
}

// Stats mengembalikan ringkasan funnel untuk header worklist.
func (h *Handler) Stats(c *gin.Context) {
	st, err := h.repo.Stats(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, st)
}

// Import menerima baris hasil parse file (frontend sudah memetakan kolom).
func (h *Handler) Import(c *gin.Context) {
	var req struct {
		Rows    []ImportRow `json:"rows"`
		BatchID string      `json:"batch_id"` // opsional: potongan lanjutan satu file
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if len(req.Rows) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tidak ada baris untuk diimpor"})
		return
	}
	if len(req.Rows) > 5000 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "maksimal 5000 baris per impor"})
		return
	}
	var batchID *uuid.UUID
	if id, err := uuid.Parse(strings.TrimSpace(req.BatchID)); err == nil {
		batchID = &id
	}
	res, err := h.repo.BulkImport(c.Request.Context(), req.Rows, batchID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if enabled, _ := h.repo.PICSettings(c.Request.Context()); enabled && res.Created > 0 {
		_, _ = h.repo.AutoAssignUnowned(c.Request.Context(), res.Created)
	}
	c.JSON(http.StatusOK, res)
}

type createReq struct {
	Name             string `json:"name"`
	Phone            string `json:"phone"`
	Source           string `json:"source"`
	Note             string `json:"note"`
	OwnerAdmin       string `json:"owner_admin"`
	BusinessCategory string `json:"business_category"`
	AppMode          string `json:"app_mode"`
	City             string `json:"city"`
	Area             string `json:"area"`
	Fit              string `json:"fit"`
	Priority         string `json:"priority"`
	UseCase          string `json:"use_case"`
	SourceURL        string `json:"source_url"`
}

func (h *Handler) Create(c *gin.Context) {
	var req createReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if strings.TrimSpace(req.Name) == "" && strings.TrimSpace(req.Phone) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nama atau nomor wajib diisi"})
		return
	}
	id, err := h.repo.Create(c.Request.Context(), &Lead{
		Name: strings.TrimSpace(req.Name), Phone: strings.TrimSpace(req.Phone),
		Source: req.Source, Note: req.Note, OwnerAdmin: req.OwnerAdmin,
		BusinessCategory: strings.TrimSpace(req.BusinessCategory),
		AppMode:          normalizeAppMode(req.AppMode),
		City:             strings.TrimSpace(req.City),
		Area:             strings.TrimSpace(req.Area),
		Fit:              canonFit(req.Fit),
		Priority:         canonPriority(req.Priority),
		UseCase:          strings.TrimSpace(req.UseCase),
		SourceURL:        strings.TrimSpace(req.SourceURL),
	})
	if errors.Is(err, errPhoneTaken) {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if enabled, _ := h.repo.PICSettings(c.Request.Context()); enabled {
		_, _ = h.repo.AutoAssignUnowned(c.Request.Context(), 1)
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

type patchReq struct {
	Stage            *string `json:"stage"`
	OwnerAdmin       *string `json:"owner_admin"`
	Note             *string `json:"note"`
	Fit              *string `json:"fit"`
	Priority         *string `json:"priority"`
	BusinessCategory *string `json:"business_category"`
	AppMode          *string `json:"app_mode"`
	City             *string `json:"city"`
	Area             *string `json:"area"`
	UseCase          *string `json:"use_case"`
	SourceURL        *string `json:"source_url"`
	OwnerPICID       *string `json:"owner_pic_id"`
}

func (h *Handler) Patch(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req patchReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	if limitedMember(c) && (req.OwnerAdmin != nil || req.OwnerPICID != nil) {
		c.JSON(http.StatusForbidden, gin.H{"error": "hanya owner yang bisa membagi lead"})
		return
	}
	if req.Stage != nil && !validStages[*req.Stage] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "stage tidak valid"})
		return
	}
	if req.Fit != nil && !validFit[strings.ToLower(*req.Fit)] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "fit tidak valid"})
		return
	}
	if req.Fit != nil {
		value := strings.ToLower(strings.TrimSpace(*req.Fit))
		req.Fit = &value
	}
	if req.Priority != nil && !validPriority[strings.ToLower(*req.Priority)] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "priority tidak valid"})
		return
	}
	if req.Priority != nil {
		value := strings.ToLower(strings.TrimSpace(*req.Priority))
		req.Priority = &value
	}
	if req.AppMode != nil {
		normalized := normalizeAppMode(*req.AppMode)
		if strings.TrimSpace(*req.AppMode) != "" && normalized == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "app_mode tidak valid"})
			return
		}
		req.AppMode = &normalized
	}
	var ownerPICID *uuid.UUID
	ownerPICIDSet := req.OwnerPICID != nil
	if req.OwnerPICID != nil && strings.TrimSpace(*req.OwnerPICID) != "" {
		parsed, parseErr := uuid.Parse(strings.TrimSpace(*req.OwnerPICID))
		if parseErr != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "owner_pic_id tidak valid"})
			return
		}
		ownerPICID = &parsed
		var email string
		if err := h.repo.db.GetContext(c.Request.Context(), &email, `SELECT email FROM crm_pic_members WHERE id=$1`, parsed); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "PIC tidak ditemukan"})
			return
		}
		req.OwnerAdmin = &email
	} else if ownerPICIDSet {
		empty := ""
		req.OwnerAdmin = &empty
	}
	if err := h.repo.Patch(c.Request.Context(), id, PatchInput{
		Stage: req.Stage, OwnerAdmin: req.OwnerAdmin, Note: req.Note,
		Fit: req.Fit, Priority: req.Priority, BusinessCategory: req.BusinessCategory,
		AppMode: req.AppMode, City: req.City, Area: req.Area, UseCase: req.UseCase,
		SourceURL:  req.SourceURL,
		OwnerPICID: ownerPICID, OwnerPICIDSet: ownerPICIDSet,
		ActorEmail: c.GetString("userEmail"),
	}); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, errNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "lead diperbarui"})
}

type convertReq struct {
	TenantID string `json:"tenant_id"`
}

func (h *Handler) Convert(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id tidak valid"})
		return
	}
	var req convertReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payload tidak valid"})
		return
	}
	tenantID, err := uuid.Parse(strings.TrimSpace(req.TenantID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenant_id tidak valid"})
		return
	}
	if err := h.repo.Convert(c.Request.Context(), id, tenantID); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, errNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "lead dikonversi"})
}

func orDefault(v, def string) string {
	if v == "" {
		return def
	}
	return v
}
