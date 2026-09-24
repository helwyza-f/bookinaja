package whatsapp

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"time"

	"github.com/google/uuid"
)

// ErrWindowClosed dikembalikan saat mengirim teks bebas di luar 24 jam window;
// pemanggil harus memakai template.
var ErrWindowClosed = errors.New("whatsapp: di luar 24 jam window, gunakan template")

// NewContactHook dipanggil saat kontak baru pertama kali muncul (untuk auto-buat
// lead). Dipasang opsional agar package whatsapp tak bergantung ke package leads.
type NewContactHook func(ctx context.Context, c *Contact)

// Service mengorkestrasi inbound (webhook→DB) & outbound (Graph API).
type Service struct {
	repo      *Repository
	onNewCont NewContactHook
}

func NewService(repo *Repository) *Service { return &Service{repo: repo} }

// SetNewContactHook memasang callback lead. Aman dipanggil sekali saat wiring.
func (s *Service) SetNewContactHook(h NewContactHook) { s.onNewCont = h }

// --- Inbound ---

// inboundPayload memetakan sebagian struktur webhook Meta yang kita butuhkan.
type inboundPayload struct {
	Entry []struct {
		Changes []struct {
			Value struct {
				Metadata struct {
					PhoneNumberID string `json:"phone_number_id"`
				} `json:"metadata"`
				Contacts []struct {
					WaID    string `json:"wa_id"`
					Profile struct {
						Name string `json:"name"`
					} `json:"profile"`
				} `json:"contacts"`
				Messages []struct {
					ID   string `json:"id"`
					From string `json:"from"`
					Type string `json:"type"`
					Text struct {
						Body string `json:"body"`
					} `json:"text"`
				} `json:"messages"`
				Statuses []struct {
					ID     string `json:"id"`
					Status string `json:"status"`
					Errors []struct {
						Title string `json:"title"`
					} `json:"errors"`
				} `json:"statuses"`
			} `json:"value"`
		} `json:"changes"`
	} `json:"entry"`
}

// HandleEvent memproses satu POST webhook: simpan pesan masuk & status. Aman
// dipanggil berkali-kali untuk event yang sama (idempotent).
func (s *Service) HandleEvent(ctx context.Context, raw []byte) error {
	var p inboundPayload
	if err := json.Unmarshal(raw, &p); err != nil {
		return err
	}
	for _, e := range p.Entry {
		for _, ch := range e.Changes {
			v := ch.Value
			acc, err := s.repo.AccountByPhoneNumberID(ctx, v.Metadata.PhoneNumberID)
			if err != nil {
				if errors.Is(err, ErrNotFound) {
					log.Printf("[whatsapp] event untuk phone_number_id tak dikenal: %q", v.Metadata.PhoneNumberID)
					continue
				}
				return err
			}

			// Nama profil dari blok contacts (jika ada).
			nameByPhone := map[string]string{}
			for _, c := range v.Contacts {
				nameByPhone[c.WaID] = c.Profile.Name
			}

			for _, m := range v.Messages {
				now := time.Now()
				existed, contact, err := s.upsertContactTracked(ctx, acc.ID, m.From, nameByPhone[m.From], &now)
				if err != nil {
					return err
				}
				body := m.Text.Body
				msg := &Message{
					AccountID:   acc.ID,
					ContactID:   contact.ID,
					Direction:   "in",
					WAMessageID: m.ID,
					MsgType:     orDefault(m.Type, "text"),
					Body:        body,
					Status:      "delivered",
				}
				if err := s.repo.InsertMessage(ctx, msg); err != nil {
					return err
				}
				if !existed && s.onNewCont != nil {
					s.onNewCont(ctx, contact)
				}
			}

			for _, st := range v.Statuses {
				var errMsg string
				if len(st.Errors) > 0 {
					errMsg = st.Errors[0].Title
				}
				if err := s.repo.UpdateStatusByWAID(ctx, acc.ID, st.ID, st.Status, errMsg); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// upsertContactTracked mengembalikan apakah kontak sudah ada sebelumnya.
func (s *Service) upsertContactTracked(ctx context.Context, accountID uuid.UUID, phone, name string, inboundAt *time.Time) (existed bool, c *Contact, err error) {
	c, err = s.repo.UpsertContact(ctx, accountID, phone, name, inboundAt)
	if err != nil {
		return false, nil, err
	}
	// Baru bila created_at ~ updated_at pertama (heuristik: dibuat < 2 detik lalu
	// dan belum ada pesan). Cukup: cek apakah created==updated saat insert baru.
	existed = c.CreatedAt.Before(c.UpdatedAt.Add(-2 * time.Second))
	return existed, c, nil
}

// --- Outbound ---

// SendText mengirim balasan teks (harus dalam 24h window).
func (s *Service) SendText(ctx context.Context, contactID uuid.UUID, body string) (*Message, error) {
	contact, err := s.repo.ContactByID(ctx, contactID)
	if err != nil {
		return nil, err
	}
	if !contact.WindowOpen(time.Now()) {
		return nil, ErrWindowClosed
	}
	acc, err := s.repo.AccountByID(ctx, contact.AccountID)
	if err != nil {
		return nil, err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return nil, errors.New("whatsapp: akun belum punya access token")
	}
	res, sendErr := sendText(ctx, acc.PhoneNumberID, token, contact.WAPhone, body)

	msg := &Message{
		AccountID: acc.ID,
		ContactID: contact.ID,
		Direction: "out",
		MsgType:   "text",
		Body:      body,
		Category:  "service",
		Status:    "sent",
	}
	if sendErr != nil {
		msg.Status = "failed"
		msg.Error = sendErr.Error()
	} else if res != nil {
		msg.WAMessageID = res.WAMessageID
	}
	if err := s.repo.InsertMessage(ctx, msg); err != nil {
		return nil, err
	}
	return msg, sendErr
}

// SendTemplate mengirim pesan template approved (valid di luar window).
func (s *Service) SendTemplate(ctx context.Context, contactID uuid.UUID, name, lang string, components []TemplateComponent, category string) (*Message, error) {
	contact, err := s.repo.ContactByID(ctx, contactID)
	if err != nil {
		return nil, err
	}
	acc, err := s.repo.AccountByID(ctx, contact.AccountID)
	if err != nil {
		return nil, err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return nil, errors.New("whatsapp: akun belum punya access token")
	}
	res, sendErr := sendTemplate(ctx, acc.PhoneNumberID, token, contact.WAPhone, name, lang, components)

	if category == "" {
		category = "utility"
	}
	msg := &Message{
		AccountID:    acc.ID,
		ContactID:    contact.ID,
		Direction:    "out",
		MsgType:      "template",
		TemplateName: name,
		Category:     category,
		Status:       "sent",
	}
	if sendErr != nil {
		msg.Status = "failed"
		msg.Error = sendErr.Error()
	} else if res != nil {
		msg.WAMessageID = res.WAMessageID
	}
	if err := s.repo.InsertMessage(ctx, msg); err != nil {
		return nil, err
	}
	return msg, sendErr
}

// ListTemplates mengambil daftar template milik akun dari Meta.
func (s *Service) ListTemplates(ctx context.Context, accountID uuid.UUID) ([]Template, error) {
	acc, err := s.repo.AccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return nil, errors.New("whatsapp: akun belum punya access token")
	}
	return listTemplates(ctx, acc.WABAID, token)
}

// bodyComponents membangun komponen "body" dari daftar parameter teks ({{1}}…).
func bodyComponents(params []string) []TemplateComponent {
	if len(params) == 0 {
		return nil
	}
	ps := make([]map[string]any, 0, len(params))
	for _, p := range params {
		ps = append(ps, map[string]any{"type": "text", "text": p})
	}
	return []TemplateComponent{{"type": "body", "parameters": ps}}
}

func orDefault(v, def string) string {
	if v == "" {
		return def
	}
	return v
}
