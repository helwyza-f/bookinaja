package loyalty

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
)

// customerNotifier menyimpan+push notifikasi ke inbox customer (diimplementasi
// notification.Service). Best-effort, opsional.
type customerNotifier interface {
	NotifyCustomer(ctx context.Context, customerID uuid.UUID, typ, title, body string, data map[string]string)
}

// Service membungkus Repository dengan validasi & penyusunan DTO.
type Service struct {
	repo     *Repository
	notifier customerNotifier
}

func NewService(repo *Repository) *Service { return &Service{repo: repo} }

// SetNotifier menyuntik notifier inbox+push customer untuk awareness loyalti.
func (s *Service) SetNotifier(n customerNotifier) { s.notifier = n }

// GetProgram mengembalikan program tenant (nil bila belum ada).
func (s *Service) GetProgram(ctx context.Context, tenantID uuid.UUID) (*Program, error) {
	return s.repo.GetProgram(ctx, tenantID)
}

// UpsertProgramReq = payload set/ubah program loyalti.
type UpsertProgramReq struct {
	Kind       string  `json:"kind"`
	Active     bool    `json:"active"`
	Name       string  `json:"name"`
	BrandColor string  `json:"brand_color"`
	Config     JSONRaw `json:"config"`
}

// UpsertProgram memvalidasi & menyimpan program. Kind yang belum
// diimplementasikan ("segera hadir") ditolak.
func (s *Service) UpsertProgram(ctx context.Context, tenantID uuid.UUID, req UpsertProgramReq) (*Program, error) {
	kind := strings.TrimSpace(req.Kind)
	if !isKnownKind(kind) {
		return nil, errors.New("tipe loyalti tidak dikenal")
	}
	if !IsImplemented(kind) {
		return nil, errors.New("tipe ini belum tersedia (segera hadir)")
	}
	if err := ValidateConfig(kind, req.Config); err != nil {
		return nil, err
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "Kartu Loyalti"
	}
	return s.repo.UpsertProgram(ctx, &Program{
		TenantID:   tenantID,
		Kind:       kind,
		Active:     req.Active,
		Name:       name,
		BrandColor: strings.TrimSpace(req.BrandColor),
		Config:     req.Config,
	})
}

// DashboardView = data layar dashboard admin: program + metrik + aktivitas.
type DashboardView struct {
	Program *Program      `json:"program"`
	Stats   *Stats        `json:"stats"`
	Recent  []ActivityRow `json:"recent"`
}

// Dashboard menyusun data dashboard (program bisa nil bila belum diset).
func (s *Service) Dashboard(ctx context.Context, tenantID uuid.UUID) (*DashboardView, error) {
	prog, err := s.repo.GetProgram(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	out := &DashboardView{Program: prog, Stats: &Stats{}, Recent: []ActivityRow{}}
	if prog == nil {
		return out, nil
	}
	stats, err := s.repo.Summary(ctx, tenantID, UnitForKind(prog.Kind))
	if err != nil {
		return nil, err
	}
	recent, err := s.repo.RecentActivity(ctx, tenantID, 8)
	if err != nil {
		return nil, err
	}
	out.Stats = stats
	out.Recent = recent
	return out, nil
}

// ListCards mengembalikan pemegang kartu tenant.
func (s *Service) ListCards(ctx context.Context, tenantID uuid.UUID, limit, offset int) ([]CardRow, error) {
	return s.repo.ListCards(ctx, tenantID, limit, offset)
}

// LedgerForCard mengembalikan riwayat satu kartu (guard tenant di handler).
func (s *Service) LedgerForCard(ctx context.Context, cardID uuid.UUID, limit int) ([]LedgerEntry, error) {
	return s.repo.LedgerForCard(ctx, cardID, limit)
}

// MyLedger = riwayat poin/stempel pelanggan di satu tenant (dari kartunya).
// Dipakai layar detail kartu customer. Kosong (bukan error) bila belum ada kartu.
func (s *Service) MyLedger(ctx context.Context, tenantID, customerID uuid.UUID, limit int) ([]LedgerEntry, error) {
	card, err := s.repo.GetCard(ctx, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return []LedgerEntry{}, nil
	}
	return s.repo.LedgerForCard(ctx, card.ID, limit)
}

// ScanAction = aksi scan kasir.
const (
	ScanActionRedeem = "redeem"
	ScanActionEarn   = "earn"
)

// ScanResult = hasil scan untuk kasir (+ view kartu terbaru).
type ScanResult struct {
	Action      string   `json:"action"`
	Card        CardView `json:"card"`
	RewardLabel string   `json:"reward_label,omitempty"`
	Message     string   `json:"message"`
}

// Scan menjalankan aksi kasir pada kartu (redeem hadiah atau +1 manual).
func (s *Service) Scan(ctx context.Context, tenantID uuid.UUID, cardToken, action, staffID string) (*ScanResult, error) {
	switch action {
	case ScanActionRedeem:
		res, err := s.repo.RedeemReward(ctx, tenantID, cardToken, staffID)
		if err != nil {
			return nil, err
		}
		go s.Flush(context.Background(), tenantID, res.Card.CustomerID)
		view := s.viewFor(ctx, res.Program, res.Card)
		return &ScanResult{Action: action, Card: view, RewardLabel: res.RewardLabel, Message: "Hadiah berhasil ditebus"}, nil
	case ScanActionEarn:
		card, prog, err := s.repo.EarnManual(ctx, tenantID, cardToken, staffID)
		if err != nil {
			return nil, err
		}
		go s.Flush(context.Background(), tenantID, card.CustomerID)
		view := s.viewFor(ctx, prog, card)
		return &ScanResult{Action: action, Card: view, Message: "Stempel ditambahkan"}, nil
	default:
		return nil, errors.New("aksi scan tidak dikenal")
	}
}

// CustomerCard: kartu + counter mentah utk detail pelanggan admin.
func (s *Service) CustomerCard(ctx context.Context, tenantID, customerID uuid.UUID) (*CardView, float64, error) {
	prog, card, err := s.repo.CardFor(ctx, tenantID, customerID)
	if err != nil || prog == nil || card == nil {
		return nil, 0, err
	}
	v := s.viewFor(ctx, prog, card)
	return &v, card.Counter, nil
}

// CustomerHistory: riwayat stempel pelanggan utk detail pelanggan admin.
func (s *Service) CustomerHistory(ctx context.Context, tenantID, customerID uuid.UUID, limit int) ([]HistoryRow, error) {
	return s.repo.CustomerHistory(ctx, tenantID, customerID, limit)
}

// SetStamps: admin atur jumlah stempel pelanggan (0–1000).
func (s *Service) SetStamps(ctx context.Context, tenantID, customerID uuid.UUID, count int, staffID string) (*CardView, error) {
	if count < 0 || count > 1000 {
		return nil, errors.New("jumlah stempel 0–1000")
	}
	card, prog, err := s.repo.SetStamps(ctx, tenantID, customerID, count, staffID)
	if err != nil {
		return nil, err
	}
	v := s.viewFor(ctx, prog, card)
	return &v, nil
}

// LookupResult = pratinjau kartu + aksi yang tersedia untuk kasir.
type LookupResult struct {
	Card       CardView `json:"card"`
	Redeemable bool     `json:"redeemable"`
}

// LookupByToken mengembalikan state kartu via token (read-only) untuk kasir.
func (s *Service) LookupByToken(ctx context.Context, tenantID uuid.UUID, cardToken string) (*LookupResult, error) {
	prog, card, err := s.repo.CardByToken(ctx, tenantID, cardToken)
	if err != nil {
		return nil, err
	}
	v := s.viewFor(ctx, prog, card)
	return &LookupResult{Card: v, Redeemable: Redeemable(prog, card)}, nil
}

// CardViewForCustomer menyusun DTO kartu pelanggan di satu tenant (nil bila tak
// ada program aktif).
func (s *Service) CardViewForCustomer(ctx context.Context, tenantID, customerID uuid.UUID) (*CardView, error) {
	prog, card, err := s.repo.CardFor(ctx, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	if prog == nil || card == nil {
		return nil, nil
	}
	v := s.viewFor(ctx, prog, card)
	return &v, nil
}

// PointsInfo = ringkasan saldo poin pelanggan di satu tenant untuk kasir (tukar
// poin di checkout). Available=false bila program bukan tipe poin / tak aktif.
type PointsInfo struct {
	Available       bool    `json:"available"`
	Balance         float64 `json:"balance"`           // saldo poin pelanggan
	RpPerPoint      int64   `json:"rp_per_point"`      // nilai tukar 1 poin (rupiah)
	MinRedeemPoints int64   `json:"min_redeem_points"` // minimal poin per penukaran (0 = bebas)
	// Hadiah stempel (kind=stamp): siap ditebus jadi diskon bila kartu penuh.
	RewardAvailable bool   `json:"reward_available"`
	RewardValue     int64  `json:"reward_value"` // nilai diskon rupiah hadiah
	RewardLabel     string `json:"reward_label"`
	RewardReserved  int    `json:"reward_reserved,omitempty"` // hadiah terpasang di booking/order belum selesai
}

// PointsBalance mengembalikan saldo poin pelanggan di tenant (untuk kasir). Hanya
// terisi bila program aktif bertipe poin & pelanggan punya kartu.
func (s *Service) PointsBalance(ctx context.Context, tenantID, customerID uuid.UUID) (*PointsInfo, error) {
	prog, err := s.repo.GetProgram(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	out := &PointsInfo{}
	if prog == nil || !prog.Active {
		return out, nil
	}
	// Program stempel: hadiah siap ditebus jadi diskon bila kartu penuh & nilai
	// hadiah sudah diset. (Poin & stempel saling eksklusif — satu program/tenant.)
	if prog.Kind == KindStamp {
		scfg := ParseStampConfig(prog.Config)
		out.RewardValue = scfg.RewardValue
		out.RewardLabel = scfg.RewardLabel
		if scfg.RewardValue > 0 {
			card, err := s.repo.GetCard(ctx, tenantID, customerID)
			if err != nil {
				return nil, err
			}
			if card != nil && card.Counter >= float64(scfg.Target) {
				// Kurangi hadiah yg sudah terpasang di booking/order belum selesai.
				pending, perr := s.repo.PendingRewards(ctx, s.repo.db, card.ID)
				if perr != nil {
					return nil, perr
				}
				out.RewardReserved = pending
				out.RewardAvailable = card.Counter-float64(pending*scfg.Target) >= float64(scfg.Target)
			}
		}
		return out, nil
	}
	if prog.Kind != KindPoints {
		return out, nil
	}
	cfg := ParsePointsConfig(prog.Config)
	out.RpPerPoint = cfg.RpPerPoint
	out.MinRedeemPoints = cfg.MinRedeemPoints
	card, err := s.repo.GetCard(ctx, tenantID, customerID)
	if err != nil {
		return nil, err
	}
	// Belum bisa tukar bila saldo di bawah minimum (kasir tahu dari Available=false).
	if card == nil || card.Counter <= 0 || cfg.RpPerPoint < 1 || card.Counter < float64(cfg.MinRedeemPoints) {
		return out, nil
	}
	out.Available = true
	out.Balance = card.Counter
	return out, nil
}

// MyCards menyusun daftar kartu pelanggan lintas tenant (dompet bertumpuk).
func (s *Service) MyCards(ctx context.Context, customerID uuid.UUID) ([]CardView, error) {
	rows, err := s.repo.ListByCustomer(ctx, customerID)
	if err != nil {
		return nil, err
	}
	cardholder, _ := s.repo.CustomerName(ctx, customerID)
	out := make([]CardView, 0, len(rows))
	for i := range rows {
		prog := &Program{
			TenantID:   rows[i].TenantID,
			Kind:       rows[i].Kind,
			BrandColor: rows[i].BrandColor,
			Config:     rows[i].ProgramCfg,
		}
		card := rows[i].Card
		out = append(out, BuildView(prog, &card, rows[i].TenantName, cardholder))
	}
	return out, nil
}

// viewFor menyusun satu CardView (mengisi nama tenant & pelanggan).
func (s *Service) viewFor(ctx context.Context, prog *Program, card *Card) CardView {
	tenantName, _ := s.repo.TenantName(ctx, prog.TenantID)
	cardholder, _ := s.repo.CustomerName(ctx, card.CustomerID)
	v := BuildView(prog, card, tenantName, cardholder)
	if prog.Kind == KindStamp {
		if n, err := s.repo.PendingRewards(ctx, s.repo.db, card.ID); err == nil && n > 0 {
			target := float64(ParseStampConfig(prog.Config).Target)
			v.RewardReserved = n
			v.RewardReady = card.Counter-float64(n)*target >= target
		}
	}
	return v
}

// Flush mengirim notifikasi awareness ke customer untuk earn/redeem yang belum
// dinotifikasi (idempoten via notified_at). Dipanggil setelah tx settle/earn
// commit (best-effort, jalankan dalam goroutine oleh pemanggil).
func (s *Service) Flush(ctx context.Context, tenantID, customerID uuid.UUID) {
	if s.notifier == nil || tenantID == uuid.Nil || customerID == uuid.Nil {
		return
	}
	earnDelta, redeemed, err := s.repo.MarkNotified(ctx, tenantID, customerID)
	if err != nil || (earnDelta == 0 && redeemed == 0) {
		return
	}
	prog, _ := s.repo.GetProgram(ctx, tenantID)
	card, _ := s.repo.GetCard(ctx, tenantID, customerID)
	tenantName, _ := s.repo.TenantName(ctx, tenantID)
	if tenantName == "" {
		tenantName = "bisnis ini"
	}
	data := map[string]string{"tenant_id": tenantID.String()}

	reward := "hadiah"
	if prog != nil && prog.Kind == KindStamp {
		if rl := ParseStampConfig(prog.Config).RewardLabel; rl != "" {
			reward = rl
		}
	}

	// Redeem = momen paling kuat, kabarkan dulu.
	if redeemed > 0 {
		s.notifier.NotifyCustomer(ctx, customerID, "loyalty_redeemed", "Hadiah ditukar 🎁",
			fmt.Sprintf("Hadiah %s berhasil ditukar di %s. Sampai jumpa lagi!", reward, tenantName), data)
	}

	if earnDelta <= 0 || prog == nil || card == nil {
		return
	}
	n := int(earnDelta)
	switch prog.Kind {
	case KindStamp:
		cfg := ParseStampConfig(prog.Config)
		counter := int(card.Counter)
		if counter >= cfg.Target {
			s.notifier.NotifyCustomer(ctx, customerID, "loyalty_reward_ready", "Kartu stempel penuh 🎉",
				fmt.Sprintf("Kartu stempelmu di %s sudah penuh! Tukar %s sekarang.", tenantName, reward), data)
		} else {
			s.notifier.NotifyCustomer(ctx, customerID, "loyalty_earned", "Dapat stempel 🎟️",
				fmt.Sprintf("Kamu dapat %d stempel di %s! %d/%d — %d lagi menuju %s.",
					n, tenantName, counter, cfg.Target, cfg.Target-counter, reward), data)
		}
	case KindPoints:
		s.notifier.NotifyCustomer(ctx, customerID, "loyalty_earned", "Dapat poin ✨",
			fmt.Sprintf("Kamu dapat %d poin di %s! Total: %d poin.", n, tenantName, int(card.Counter)), data)
	}
}

// WALine mengembalikan satu baris ringkas progres loyalti untuk ditempel ke pesan
// WhatsApp (struk pembayaran) — menjangkau customer tanpa app. "" bila tenant tak
// punya program aktif / customer belum punya kartu. Read-only (tak menandai notif).
func (s *Service) WALine(ctx context.Context, tenantID, customerID uuid.UUID) string {
	if tenantID == uuid.Nil || customerID == uuid.Nil {
		return ""
	}
	prog, err := s.repo.GetProgram(ctx, tenantID)
	if err != nil || prog == nil || !prog.Active {
		return ""
	}
	card, err := s.repo.GetCard(ctx, tenantID, customerID)
	if err != nil || card == nil {
		return ""
	}
	counter := int(card.Counter)
	if counter <= 0 {
		return ""
	}
	tenantName, _ := s.repo.TenantName(ctx, tenantID)
	if tenantName == "" {
		tenantName = "sini"
	}
	switch prog.Kind {
	case KindStamp:
		cfg := ParseStampConfig(prog.Config)
		reward := cfg.RewardLabel
		if reward == "" {
			reward = "hadiah"
		}
		if counter >= cfg.Target {
			return fmt.Sprintf("🎉 Kartu stempelmu di %s sudah penuh! Tunjukkan kartu loyalti di app untuk tukar %s.", tenantName, reward)
		}
		return fmt.Sprintf("🎟️ Loyalti %s: %d/%d stempel — %d lagi menuju %s. Sampai jumpa lagi!", tenantName, counter, cfg.Target, cfg.Target-counter, reward)
	case KindPoints:
		return fmt.Sprintf("✨ Loyalti %s: kamu punya %d poin. Kumpulkan terus untuk ditukar hadiah!", tenantName, counter)
	}
	return ""
}

func isKnownKind(kind string) bool {
	switch kind {
	case KindStamp, KindPoints, KindTier, KindCoupon, KindBalance, KindVisitPack, KindMembership:
		return true
	}
	return false
}
