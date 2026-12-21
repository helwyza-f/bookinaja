package bookinajapay

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/jmoiron/sqlx"
)

type Service struct {
	db         *sqlx.DB
	repo       *Repository
	notify     NotificationHandler
	notifyQios QiosPayHandler
	staff      StaffNotifier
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
		return AccountView{Status: StatusNone, PayoutType: PayoutBank}
	}
	v := AccountView{
		Status:            row.Status,
		BankName:          row.BankName,
		BankAccountNumber: row.BankAccountNumber,
		BankAccountName:   row.BankAccountName,
		PayoutType:        payoutTypeOr(row.PayoutType),
		MaskedName:        MaskName(row.BankAccountName),
		TermsVersion:      row.TermsVersion,
		TermsAcceptedAt:   row.TermsAcceptedAt,
		TermsCurrent:      row.TermsVersion == TermsVersion && row.TermsAcceptedAt != nil,
		SubmittedAt:       row.SubmittedAt,
		VerifiedAt:        row.VerifiedAt,
		RejectionReason:   row.RejectionReason,
	}
	if row.PendingNumber != "" {
		v.PendingChange = &PendingChange{PayoutType: payoutTypeOr(row.PendingType), BankName: row.PendingBank,
			AccountNumber: row.PendingNumber, SubmittedAt: row.PendingAt}
	}
	return v
}

// Tipe tujuan cair.
const (
	PayoutBank    = "bank"
	PayoutEwallet = "ewallet"
)

func payoutTypeOr(t string) string {
	if t == PayoutEwallet {
		return PayoutEwallet
	}
	return PayoutBank
}

// MaskName menyamarkan nama penerima: "Budi Wicaksono" → "B*** W***".
func MaskName(name string) string {
	parts := strings.Fields(name)
	for i, p := range parts {
		r := []rune(p)
		parts[i] = string(r[0]) + "***"
	}
	return strings.Join(parts, " ")
}

// Overview = status program, akun, & saldo tenant.
func (s *Service) Overview(ctx context.Context, tenantID uuid.UUID) (Overview, error) {
	cfg := bpay.Load(ctx, s.db)
	row, err := s.repo.getAccount(ctx, tenantID)
	if err != nil {
		return Overview{}, err
	}
	bal, err := s.repo.balance(ctx, tenantID, cfg)
	if err != nil {
		return Overview{}, err
	}
	view := toView(row)
	st, err := s.repo.stats(ctx, tenantID)
	if err != nil {
		return Overview{}, err
	}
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
		Terms:          termsFor(cfg),
		Account:        view,
		Balance:        bal,
		Stats:          st,
	}, nil
}

// AcceptTerms mencatat persetujuan S&K versi terbaru (mis. setelah S&K
// diperbarui) tanpa mengubah tujuan cair atau status verifikasi.
func (s *Service) AcceptTerms(ctx context.Context, tenantID uuid.UUID, actor string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE tenant_bpay_accounts SET terms_version = $2, terms_accepted_at = NOW(), updated_at = NOW()
		WHERE tenant_id = $1`, tenantID, TermsVersion)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return invalid("daftar Bookinaja Pay dulu")
	}
	_ = audit(ctx, s.db, tenantID, actor, "terms.accepted", map[string]any{"terms_version": TermsVersion})
	return nil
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

// SaveAccount menyimpan tujuan cair & mengajukan verifikasi. Belum
// terverifikasi → langsung diajukan. Sudah terverifikasi & nomor berubah →
// disimpan sbg pending (QRIS tetap aktif, pencairan ditahan sampai dicek).
func (s *Service) SaveAccount(ctx context.Context, tenantID uuid.UUID, actor *uuid.UUID, actorLabel string, req SaveAccountReq) (AccountView, error) {
	old, err := s.repo.getAccount(ctx, tenantID)
	if err != nil {
		return AccountView{}, err
	}
	if old != nil && old.Status == StatusSuspended {
		return AccountView{}, invalid("Bookinaja Pay sedang ditangguhkan. Hubungi tim Bookinaja.")
	}
	ptype := payoutTypeOr(strings.ToLower(strings.TrimSpace(req.PayoutType)))
	bank := strings.TrimSpace(req.BankName)
	number := nonDigit.ReplaceAllString(req.BankAccountNumber, "")
	switch {
	case bank == "":
		return AccountView{}, invalid("Pilih bank atau e-wallet tujuan")
	case ptype == PayoutBank && (len(number) < 6 || len(number) > 20):
		return AccountView{}, invalid("Nomor rekening tidak valid")
	case ptype == PayoutEwallet && (len(number) < 10 || len(number) > 15):
		return AccountView{}, invalid("Nomor e-wallet tidak valid")
	}
	termsOK := req.AcceptTerms || (old != nil && old.TermsVersion == TermsVersion && old.TermsAcceptedAt != nil)
	if !termsOK {
		return AccountView{}, invalid("Setujui syarat Bookinaja Pay dulu")
	}
	if actorLabel == "" && actor != nil {
		actorLabel = "user:" + actor.String()
	}
	now := time.Now().UTC()
	tenantName, _, _ := s.repo.tenantMeta(ctx, tenantID)

	if old != nil && old.Status == StatusVerified {
		if req.AcceptTerms {
			if err := s.AcceptTerms(ctx, tenantID, actorLabel); err != nil {
				return AccountView{}, err
			}
		}
		same := old.PayoutType == ptype && old.BankName == bank && old.BankAccountNumber == number
		if same {
			// Batal ganti nomor (kembali ke nomor terverifikasi).
			_, err = s.db.ExecContext(ctx, `UPDATE tenant_bpay_accounts SET pending_payout_type = '', pending_bank_name = '',
				pending_account_number = '', pending_submitted_at = NULL, updated_at = NOW() WHERE tenant_id = $1`, tenantID)
		} else {
			_, err = s.db.ExecContext(ctx, `UPDATE tenant_bpay_accounts SET pending_payout_type = $2, pending_bank_name = $3,
				pending_account_number = $4, pending_submitted_at = NOW(), updated_at = NOW() WHERE tenant_id = $1`,
				tenantID, ptype, bank, number)
			if err == nil {
				_ = audit(ctx, s.db, tenantID, actorLabel, "account.change_requested", map[string]any{"bank": bank, "account_last4": last4(number)})
				notifyOps(fmt.Sprintf("🔁 *Ganti tujuan cair Bookinaja Pay*\n%s minta ganti ke %s %s.\nPencairan ditahan sampai dicek.\n%s",
					tenantName, bank, number, adminLink(tenantID)))
			}
		}
		if err != nil {
			return AccountView{}, err
		}
	} else {
		row := accountRow{Status: StatusSubmitted, BankName: bank, BankAccountNumber: number, PayoutType: ptype, SubmittedAt: &now}
		if req.AcceptTerms {
			row.TermsVersion, row.TermsAcceptedAt = TermsVersion, &now
		} else {
			row.TermsVersion, row.TermsAcceptedAt = old.TermsVersion, old.TermsAcceptedAt
		}
		if err := s.repo.upsertAccount(ctx, tenantID, row, actor); err != nil {
			return AccountView{}, err
		}
		_ = audit(ctx, s.db, tenantID, actorLabel, "account.submitted", map[string]any{"bank": bank, "account_last4": last4(number), "terms_version": row.TermsVersion})
		notifyOps(fmt.Sprintf("🔔 *Tujuan cair Bookinaja Pay perlu diverifikasi*\n%s · %s %s\nCek nama penerima di m-banking, lalu setujui.\n%s",
			tenantName, bank, number, adminLink(tenantID)))
	}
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
	cfg := bpay.Load(ctx, s.db)
	bal, err := s.repo.balance(ctx, tenantID, cfg)
	if err != nil {
		return nil, err
	}
	settle := time.Duration(cfg.SettleDays) * 24 * time.Hour
	for i := range items {
		items[i].AvailableAt = items[i].CreatedAt.Add(settle)
		if items[i].Direction != "credit" {
			continue
		}
		switch c := items[i].CumCredit; {
		case c <= bal.TotalPayout:
			items[i].Settlement = "paid"
		case c <= bal.TotalPayout+bal.Reserved:
			items[i].Settlement = "processing"
		default:
			items[i].Settlement = "pending"
		}
	}
	return items, nil
}

// ---- Admin platform ----

func (s *Service) adminView(ctx context.Context, r adminListRow) AdminAccount {
	a := AdminAccount{
		TenantID:   r.accountRow.TenantID,
		TenantName: r.TenantName,
		TenantSlug: r.TenantSlug,
		Account:    toView(&r.accountRow),
	}
	if id, err := uuid.Parse(a.TenantID); err == nil {
		a.Balance, _ = s.repo.balance(ctx, id, bpay.Load(ctx, s.db))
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
		out = append(out, s.adminView(ctx, r))
	}
	return out, nil
}

func (s *Service) AdminGet(ctx context.Context, tenantID uuid.UUID) (*AdminAccount, error) {
	row, err := s.repo.getAccount(ctx, tenantID)
	if err != nil || row == nil {
		return nil, err
	}
	name, slug, _ := s.repo.tenantMeta(ctx, tenantID)
	v := s.adminView(ctx, adminListRow{TenantName: name, TenantSlug: slug, accountRow: *row})
	return &v, nil
}

// AdminSetStatus: verify | reject | suspend | reopen (→ submitted).
func (s *Service) AdminSetStatus(ctx context.Context, tenantID uuid.UUID, action, by, reason, accountName string) error {
	row, err := s.repo.getAccount(ctx, tenantID)
	if err != nil {
		return err
	}
	if row == nil {
		return invalid("tenant belum mendaftar Bookinaja Pay")
	}
	accountName = strings.Join(strings.Fields(accountName), " ")
	// Ganti nomor pada akun terverifikasi: setujui = tukar ke nomor baru.
	if row.Status == StatusVerified && row.PendingNumber != "" && (action == "verify" || action == "reject") {
		if action == "verify" {
			if accountName == "" {
				return invalid("isi nama penerima dari m-banking")
			}
			if _, err := s.db.ExecContext(ctx, `UPDATE tenant_bpay_accounts SET payout_type = pending_payout_type,
				bank_name = pending_bank_name, bank_account_number = pending_account_number, bank_account_name = $2,
				pending_payout_type = '', pending_bank_name = '', pending_account_number = '', pending_submitted_at = NULL,
				verified_at = NOW(), verified_by = $3, updated_at = NOW() WHERE tenant_id = $1`, tenantID, accountName, by); err != nil {
				return err
			}
			_ = audit(ctx, s.db, tenantID, by, "account.change_verified", map[string]any{"account_last4": last4(row.PendingNumber)})
			s.notifyTenant(ctx, tenantID, "Tujuan cair diperbarui",
				fmt.Sprintf("Pencairan berikutnya dikirim ke %s •••%s a.n. %s.", row.PendingBank, last4(row.PendingNumber), MaskName(accountName)))
			return nil
		}
		if strings.TrimSpace(reason) == "" {
			return invalid("alasan penolakan wajib diisi")
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE tenant_bpay_accounts SET pending_payout_type = '', pending_bank_name = '',
			pending_account_number = '', pending_submitted_at = NULL, updated_at = NOW() WHERE tenant_id = $1`, tenantID); err != nil {
			return err
		}
		_ = audit(ctx, s.db, tenantID, by, "account.change_rejected", map[string]any{"reason": reason})
		s.notifyTenant(ctx, tenantID, "Ganti tujuan cair ditolak", strings.TrimSpace(reason)+" Pencairan tetap ke tujuan sebelumnya.")
		return nil
	}
	var status string
	switch action {
	case "verify":
		if accountName == "" && row.BankAccountName == "" {
			return invalid("isi nama penerima dari m-banking")
		}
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
	if status == StatusVerified && accountName != "" {
		if _, err := s.db.ExecContext(ctx, `UPDATE tenant_bpay_accounts SET bank_account_name = $2 WHERE tenant_id = $1`, tenantID, accountName); err != nil {
			return err
		}
		row.BankAccountName = accountName
	}
	switch status {
	case StatusVerified:
		s.notifyTenant(ctx, tenantID, "Bookinaja Pay aktif",
			fmt.Sprintf("Pelanggan sudah bisa bayar lewat QRIS. Uang dicairkan ke %s •••%s a.n. %s setiap hari sebelum 12.00.",
				row.BankName, last4(row.BankAccountNumber), MaskName(row.BankAccountName)))
	case StatusRejected:
		s.notifyTenant(ctx, tenantID, "Tujuan cair belum bisa disetujui", strings.TrimSpace(reason))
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

// termsFor mengisi S&K dgn persentase biaya aktual (MDR + fee) dari setelan
// platform, agar teks tak menyebut angka usang saat biaya diubah admin.
func termsFor(cfg bpay.Config) []string {
	const base = 1_000_000
	mdr, fee, _ := cfg.Fees(base)
	pct := strconv.FormatFloat(float64(mdr+fee)*100/base, 'f', -1, 64)
	pct = strings.ReplaceAll(pct, ".", ",") + "%"
	out := make([]string, len(Terms))
	for i, t := range Terms {
		out[i] = strings.ReplaceAll(t, "{fee}", pct)
	}
	return out
}
