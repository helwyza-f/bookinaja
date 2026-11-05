package bookinajapay

import (
	"context"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/paymentgateway"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/jmoiron/sqlx"
)

type Service struct {
	db     *sqlx.DB
	repo   *Repository
	notify NotificationHandler
}

func NewService(db *sqlx.DB) *Service { return &Service{db: db, repo: NewRepository(db)} }

var (
	nonDigit = regexp.MustCompile(`\D`)
	// ErrValidation dibungkus pesan ramah untuk ditampilkan ke tenant.
	ErrValidation = errors.New("validation")
)

type validationError struct{ msg string }

func (e validationError) Error() string { return e.msg }
func (e validationError) Unwrap() error { return ErrValidation }

func invalid(msg string) error { return validationError{msg} }

func toView(row *accountRow) AccountView {
	if row == nil {
		return AccountView{Status: StatusNone}
	}
	return AccountView{
		Status:            row.Status,
		OwnerName:         row.OwnerName,
		OwnerNIKLast4:     row.OwnerNIKLast4,
		OwnerPhone:        row.OwnerPhone,
		BusinessName:      row.BusinessName,
		BusinessNIB:       row.BusinessNIB,
		BusinessAddress:   row.BusinessAddress,
		BankName:          row.BankName,
		BankAccountNumber: row.BankAccountNumber,
		BankAccountName:   row.BankAccountName,
		TermsVersion:      row.TermsVersion,
		TermsAcceptedAt:   row.TermsAcceptedAt,
		TermsCurrent:      row.TermsVersion == TermsVersion && row.TermsAcceptedAt != nil,
		SubmittedAt:       row.SubmittedAt,
		VerifiedAt:        row.VerifiedAt,
		RejectionReason:   row.RejectionReason,
	}
}

// Overview = status program, akun, & saldo tenant.
func (s *Service) Overview(ctx context.Context, tenantID uuid.UUID) (Overview, error) {
	cfg := bpay.Load(ctx, s.db)
	row, err := s.repo.getAccount(ctx, tenantID)
	if err != nil {
		return Overview{}, err
	}
	bal, err := s.repo.balance(ctx, tenantID, cfg.SettleDays)
	if err != nil {
		return Overview{}, err
	}
	view := toView(row)
	online, kasir := true, true
	if row != nil {
		_ = s.db.QueryRowxContext(ctx, `SELECT online_enabled, kasir_enabled FROM tenant_bpay_accounts WHERE tenant_id = $1`, tenantID).Scan(&online, &kasir)
	}
	return Overview{
		OnlineEnabled:  online,
		KasirEnabled:   kasir,
		ProgramEnabled: cfg.EnabledFor(tenantID),
		Active:         cfg.EnabledFor(tenantID) && view.Status == StatusVerified,
		MDRBps:         cfg.MDRBps,
		FeeBps:         max64(cfg.FeeBps, 0),
		SettleDays:     cfg.SettleDays,
		MinWithdraw:    cfg.MinWithdraw,
		TermsVersion:   TermsVersion,
		Terms:          Terms,
		Account:        view,
		Balance:        bal,
	}, nil
}

// SetChannels = toggle tenant: tampilkan QRIS otomatis di online / kasir.
func (s *Service) SetChannels(ctx context.Context, tenantID uuid.UUID, actor string, online, kasir bool) error {
	res, err := s.db.ExecContext(ctx, `UPDATE tenant_bpay_accounts SET online_enabled = $2, kasir_enabled = $3, updated_at = NOW() WHERE tenant_id = $1`, tenantID, online, kasir)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return invalid("daftar Bookinaja Pay dulu")
	}
	_ = audit(ctx, s.db, tenantID, actor, "account.channels", map[string]any{"online": online, "kasir": kasir})
	return nil
}

func max64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

// bankChanged: perubahan data penting setelah terverifikasi → wajib verifikasi ulang.
func bankChanged(old *accountRow, n accountRow) bool {
	if old == nil {
		return true
	}
	return old.BankName != n.BankName || old.BankAccountNumber != n.BankAccountNumber ||
		old.BankAccountName != n.BankAccountName || old.OwnerName != n.OwnerName ||
		old.OwnerNIKLast4 != n.OwnerNIKLast4
}

// SaveAccount menyimpan draft atau mengajukan verifikasi.
func (s *Service) SaveAccount(ctx context.Context, tenantID uuid.UUID, actor *uuid.UUID, actorLabel string, req SaveAccountReq) (AccountView, error) {
	old, err := s.repo.getAccount(ctx, tenantID)
	if err != nil {
		return AccountView{}, err
	}
	if old != nil && old.Status == StatusSuspended {
		return AccountView{}, invalid("Akun Bookinaja Pay sedang ditangguhkan. Hubungi tim Bookinaja.")
	}

	row := accountRow{
		OwnerName:         strings.TrimSpace(req.OwnerName),
		OwnerPhone:        strings.TrimSpace(req.OwnerPhone),
		BusinessName:      strings.TrimSpace(req.BusinessName),
		BusinessNIB:       nonDigit.ReplaceAllString(req.BusinessNIB, ""),
		BusinessAddress:   strings.TrimSpace(req.BusinessAddress),
		BankName:          strings.TrimSpace(req.BankName),
		BankAccountNumber: nonDigit.ReplaceAllString(req.BankAccountNumber, ""),
		BankAccountName:   strings.TrimSpace(req.BankAccountName),
	}
	// NIK: kosong = pertahankan yang tersimpan.
	if nik := nonDigit.ReplaceAllString(req.OwnerNIK, ""); nik != "" {
		if len(nik) != 16 {
			return AccountView{}, invalid("NIK harus 16 digit")
		}
		enc, err := paymentgateway.EncryptSecret(nik)
		if err != nil {
			return AccountView{}, err
		}
		row.OwnerNIKEnc, row.OwnerNIKLast4 = enc, nik[12:]
	} else if old != nil {
		row.OwnerNIKEnc, row.OwnerNIKLast4 = old.OwnerNIKEnc, old.OwnerNIKLast4
	}
	// S&K
	if req.AcceptTerms {
		now := time.Now().UTC()
		row.TermsVersion, row.TermsAcceptedAt = TermsVersion, &now
	} else if old != nil {
		row.TermsVersion, row.TermsAcceptedAt = old.TermsVersion, old.TermsAcceptedAt
	}

	row.Status = StatusDraft
	if old != nil {
		row.Status = old.Status
		row.SubmittedAt = old.SubmittedAt
		row.RejectionReason = old.RejectionReason
	}

	if req.Submit {
		switch {
		case row.OwnerName == "":
			return AccountView{}, invalid("Nama pemilik wajib diisi")
		case row.OwnerNIKLast4 == "":
			return AccountView{}, invalid("NIK pemilik wajib diisi")
		case len(nonDigit.ReplaceAllString(row.OwnerPhone, "")) < 9:
			return AccountView{}, invalid("No. HP pemilik wajib diisi")
		case row.BusinessName == "":
			return AccountView{}, invalid("Nama usaha wajib diisi")
		case row.BankName == "" || len(row.BankAccountNumber) < 6 || row.BankAccountName == "":
			return AccountView{}, invalid("Data rekening pencairan wajib lengkap")
		case row.TermsVersion != TermsVersion || row.TermsAcceptedAt == nil:
			return AccountView{}, invalid("Setujui syarat & ketentuan Bookinaja Pay dulu")
		}
		if row.Status != StatusVerified || bankChanged(old, row) {
			now := time.Now().UTC()
			row.Status, row.SubmittedAt, row.RejectionReason = StatusSubmitted, &now, ""
		}
	} else if old != nil && old.Status == StatusVerified && bankChanged(old, row) {
		// Simpan draft yang mengubah data penting akun terverifikasi → kembali draft
		// (QRIS nonaktif sampai diajukan & diverifikasi ulang).
		row.Status = StatusDraft
	}

	if err := s.repo.upsertAccount(ctx, tenantID, row, actor); err != nil {
		return AccountView{}, err
	}
	if actorLabel == "" && actor != nil {
		actorLabel = "user:" + actor.String()
	}
	action := "account.saved"
	if req.Submit {
		action = "account.submitted"
	}
	_ = audit(ctx, s.db, tenantID, actorLabel, action, map[string]any{
		"status": row.Status, "bank": row.BankName, "account_last4": last4(row.BankAccountNumber),
		"terms_version": row.TermsVersion,
	})
	saved, err := s.repo.getAccount(ctx, tenantID)
	if err != nil {
		return AccountView{}, err
	}
	return toView(saved), nil
}

func (s *Service) Ledger(ctx context.Context, tenantID uuid.UUID, limit, offset int) ([]LedgerItem, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	items, err := s.repo.ledger(ctx, tenantID, limit, offset)
	if err != nil {
		return nil, err
	}
	settle := time.Duration(bpay.Load(ctx, s.db).SettleDays) * 24 * time.Hour
	for i := range items {
		items[i].AvailableAt = items[i].CreatedAt.Add(settle)
	}
	return items, nil
}

// ---- Admin platform ----

func (s *Service) adminView(ctx context.Context, r adminListRow, withNIK bool) AdminAccount {
	a := AdminAccount{
		TenantID:   r.accountRow.TenantID,
		TenantName: r.TenantName,
		TenantSlug: r.TenantSlug,
		Account:    toView(&r.accountRow),
	}
	if withNIK && len(r.OwnerNIKEnc) > 0 {
		if nik, err := paymentgateway.DecryptSecret(r.OwnerNIKEnc); err == nil {
			a.OwnerNIK = nik
		}
	}
	if id, err := uuid.Parse(a.TenantID); err == nil {
		a.Balance, _ = s.repo.balance(ctx, id, bpay.Load(ctx, s.db).SettleDays)
	}
	return a
}

func (s *Service) AdminList(ctx context.Context, status string) ([]AdminAccount, error) {
	rows, err := s.repo.listAccounts(ctx, strings.TrimSpace(status))
	if err != nil {
		return nil, err
	}
	out := make([]AdminAccount, 0, len(rows))
	for _, r := range rows {
		out = append(out, s.adminView(ctx, r, false))
	}
	return out, nil
}

func (s *Service) AdminGet(ctx context.Context, tenantID uuid.UUID) (*AdminAccount, error) {
	row, err := s.repo.getAccount(ctx, tenantID)
	if err != nil || row == nil {
		return nil, err
	}
	name, slug, _ := s.repo.tenantMeta(ctx, tenantID)
	v := s.adminView(ctx, adminListRow{TenantName: name, TenantSlug: slug, accountRow: *row}, true)
	return &v, nil
}

// AdminSetStatus: verify | reject | suspend | reopen (→ submitted).
func (s *Service) AdminSetStatus(ctx context.Context, tenantID uuid.UUID, action, by, reason string) error {
	row, err := s.repo.getAccount(ctx, tenantID)
	if err != nil {
		return err
	}
	if row == nil {
		return invalid("tenant belum mendaftar Bookinaja Pay")
	}
	var status string
	switch action {
	case "verify":
		if row.Status != StatusSubmitted && row.Status != StatusSuspended {
			return invalid("hanya pengajuan berstatus submitted/suspended yang bisa diverifikasi")
		}
		status, reason = StatusVerified, ""
	case "reject":
		if strings.TrimSpace(reason) == "" {
			return invalid("alasan penolakan wajib diisi")
		}
		status = StatusRejected
	case "suspend":
		status = StatusSuspended
	default:
		return invalid("aksi tidak dikenal")
	}
	if _, err = s.repo.setStatus(ctx, tenantID, status, by, strings.TrimSpace(reason)); err != nil {
		return err
	}
	_ = audit(ctx, s.db, tenantID, by, "account."+action, map[string]any{"reason": strings.TrimSpace(reason)})
	// Verifikasi = siap jalan: masukkan ke allowlist program agar QRIS langsung
	// aktif tanpa admin mengetik ID manual (tak perlu bila program dibuka utk semua).
	if status == StatusVerified {
		if cfg := bpay.Load(ctx, s.db); !cfg.AllTenants && !slices.ContainsFunc(cfg.TenantIDs, func(id string) bool { return strings.EqualFold(strings.TrimSpace(id), tenantID.String()) }) {
			cfg.TenantIDs = append(cfg.TenantIDs, tenantID.String())
			if err := bpay.Save(ctx, s.db, cfg); err == nil {
				_ = audit(ctx, s.db, tenantID, by, "program.allowlisted", nil)
			}
		}
	}
	return nil
}

// AdminConfig / AdminUpdateConfig = setelan program (flag, allowlist, biaya).
func (s *Service) AdminConfig(ctx context.Context) bpay.Config { return bpay.Load(ctx, s.db) }

func (s *Service) AdminUpdateConfig(ctx context.Context, cfg bpay.Config) (bpay.Config, error) {
	if err := bpay.Save(ctx, s.db, cfg); err != nil {
		return bpay.Config{}, err
	}
	return bpay.Load(ctx, s.db), nil
}

func last4(s string) string {
	if len(s) <= 4 {
		return s
	}
	return s[len(s)-4:]
}
