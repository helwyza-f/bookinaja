package whatsapp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
)

// ErrWindowClosed dikembalikan saat mengirim teks bebas di luar 24 jam window;
// pemanggil harus memakai template.
var ErrWindowClosed = errors.New("whatsapp: di luar 24 jam window, gunakan template")

// NewContactHook dipanggil saat kontak baru pertama kali muncul (untuk auto-buat
// lead). Dipasang opsional agar package whatsapp tak bergantung ke package leads.
type NewContactHook func(ctx context.Context, c *Contact)

// InboundHook dipanggil untuk setiap pesan masuk (realtime broadcast & notif admin).
type InboundHook func(ctx context.Context, c *Contact, m *Message)

// Service mengorkestrasi inbound (webhook→DB) & outbound (Graph API).
type Service struct {
	repo         *Repository
	onNewCont    NewContactHook
	onInbound    InboundHook
	greetingText string // sapaan otomatis untuk kontak baru (fallback tanpa DB)
	bot          *botStore
	onCall       CallHook
	onGreetAns   func(ctx context.Context, contactID uuid.UUID, text string)
}

// SetGreetingAnswerHook: dipanggil dgn balasan pertama lead setelah sapaan bot
// (jawaban jenis bisnis/cabang/kebutuhan) → disimpan ke catatan lead.
func (s *Service) SetGreetingAnswerHook(h func(ctx context.Context, contactID uuid.UUID, text string)) {
	s.onGreetAns = h
}

func NewService(repo *Repository) *Service {
	return &Service{repo: repo, greetingText: strings.TrimSpace(os.Getenv("WHATSAPP_GREETING_TEXT"))}
}

// SetGreeting mengatur teks sapaan otomatis untuk kontak baru (kosong = mati).
func (s *Service) SetGreeting(text string) { s.greetingText = strings.TrimSpace(text) }

// SetNewContactHook memasang callback lead. Aman dipanggil sekali saat wiring.
func (s *Service) SetNewContactHook(h NewContactHook) { s.onNewCont = h }

// SetInboundHook memasang callback pesan masuk (realtime/notif). Opsional.
func (s *Service) SetInboundHook(h InboundHook) { s.onInbound = h }

// optOutWords / optInWords = kata kunci balasan customer untuk berhenti/berlangganan
// broadcast marketing (dicek exact-match setelah trim + lowercase).
var optOutWords = map[string]bool{
	"berhenti": true, "stop": true, "unsubscribe": true, "unsub": true, "cancel": true,
}
var optInWords = map[string]bool{
	"mulai": true, "start": true, "langganan": true, "subscribe": true, "sub": true,
}

// matchOptKeyword mengembalikan (matched, optOut). Hanya cocok bila SELURUH pesan
// adalah kata kuncinya (hindari false-positive pada kalimat panjang).
func matchOptKeyword(body string) (matched bool, optOut bool) {
	w := strings.ToLower(strings.TrimSpace(body))
	if optOutWords[w] {
		return true, true
	}
	if optInWords[w] {
		return true, false
	}
	return false, false
}

// firstMedia mengembalikan objek media pertama yang tidak nil.
func firstMedia(objs ...*mediaObj) *mediaObj {
	for _, o := range objs {
		if o != nil && o.ID != "" {
			return o
		}
	}
	return nil
}

// --- Inbound ---

// mediaObj = objek media di webhook Meta (image/document/audio/video/sticker).
type mediaObj struct {
	ID       string `json:"id"`
	MimeType string `json:"mime_type"`
	Filename string `json:"filename"`
	Caption  string `json:"caption"`
}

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
					Image    *mediaObj `json:"image"`
					Document *mediaObj `json:"document"`
					Audio    *mediaObj `json:"audio"`
					Video    *mediaObj `json:"video"`
					Sticker  *mediaObj `json:"sticker"`
					Referral *referral `json:"referral"`
					Button   *struct {
						Text string `json:"text"`
					} `json:"button"`
					Interactive *struct {
						Type        string `json:"type"`
						ButtonReply *struct {
							Title string `json:"title"`
						} `json:"button_reply"`
						CallPermissionReply *struct {
							Response    string `json:"response"` // accept|reject
							IsPermanent bool   `json:"is_permanent"`
						} `json:"call_permission_reply"`
					} `json:"interactive"`
				} `json:"messages"`
				Calls    []callWebhook `json:"calls"`
				Statuses []struct {
					ID     string `json:"id"`
					Type   string `json:"type"` // "call" utk status panggilan
					Status string `json:"status"`
					Errors []struct {
						Code  int    `json:"code"`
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

			// Nomor milik tenant: chat & telepon ke sana urusan tenant dengan
			// pelanggannya. Jangan disimpan, dijadikan lead, atau dibalas bot
			// Bookinaja. Satu-satunya yang dicatat: BERHENTI/MULAI.
			if !acc.isPlatform() {
				// Meta bisa menerima pesan lalu menggagalkannya (mis. metode
				// pembayaran tenant belum ada). Catat alasannya, tanpa nomor tujuan.
				for _, st := range v.Statuses {
					if st.Status == "failed" {
						reason := ""
						if len(st.Errors) > 0 {
							reason = fmt.Sprintf("(#%d) %s", st.Errors[0].Code, st.Errors[0].Title)
						}
						log.Printf("[whatsapp] kirim dari nomor tenant gagal account=%s: %s", acc.ID, reason)
						if err := s.repo.SetTenantSendError(ctx, acc.ID, reason); err != nil {
							log.Printf("[whatsapp] simpan error tenant: %v", err)
						}
					}
				}
				for _, m := range v.Messages {
					body := m.Text.Body
					if body == "" && m.Button != nil {
						body = m.Button.Text
					}
					matched, optOut := matchOptKeyword(body)
					if !matched {
						continue
					}
					if err := s.repo.UpsertOptOut(ctx, acc.ID, m.From, nameByPhone[m.From], optOut); err != nil {
						return err
					}
				}
				continue
			}

			for _, m := range v.Messages {
				now := time.Now()
				contact, inserted, err := s.repo.UpsertContactInbound(ctx, acc.ID, m.From, nameByPhone[m.From], &now)
				if err != nil {
					return err
				}
				msg := &Message{
					AccountID:   acc.ID,
					ContactID:   contact.ID,
					Direction:   "in",
					WAMessageID: m.ID,
					MsgType:     orDefault(m.Type, "text"),
					Body:        m.Text.Body,
					Status:      "delivered",
				}
				// Media: simpan id/mime/filename; caption → body.
				if md := firstMedia(m.Image, m.Document, m.Audio, m.Video, m.Sticker); md != nil {
					msg.MediaID = md.ID
					msg.MediaMime = md.MimeType
					msg.MediaFilename = md.Filename
					if md.Caption != "" {
						msg.Body = md.Caption
					}
				}
				// Tombol quick-reply template → isi body dgn teks tombolnya.
				if msg.Body == "" && m.Button != nil {
					msg.Body = m.Button.Text
				}
				if msg.Body == "" && m.Interactive != nil && m.Interactive.ButtonReply != nil {
					msg.Body = m.Interactive.ButtonReply.Title
				}
				// Balasan izin telepon → pesan sistem yg terbaca di inbox.
				if m.Interactive != nil && m.Interactive.CallPermissionReply != nil {
					msg.MsgType = "call_permission_reply"
					if m.Interactive.CallPermissionReply.Response == "accept" {
						msg.Body = "✅ Mengizinkan ditelepon (7 hari)"
						if m.Interactive.CallPermissionReply.IsPermanent {
							msg.Body = "✅ Mengizinkan ditelepon (permanen)"
						}
					} else {
						msg.Body = "❌ Menolak ditelepon"
					}
				}
				fresh, err := s.repo.InsertMessageNew(ctx, msg)
				if err != nil {
					return err
				}
				// Auto opt-out/opt-in marketing dari kata kunci balasan customer.
				if matched, optOut := matchOptKeyword(msg.Body); matched {
					if err := s.repo.SetOptOut(ctx, contact.ID, optOut); err != nil {
						log.Printf("[whatsapp] gagal set opt-out kontak %s: %v", contact.ID, err)
					}
				}
				if inserted {
					if s.onNewCont != nil {
						s.onNewCont(ctx, contact)
					}
				}
				// Sumber chat: diisi sekali (kontak baru, atau chat lama yg datang dari iklan).
				source, detail := detectSource(m.Referral, msg.Body)
				if inserted || source == "ads" || source == "post" {
					if err := s.repo.SetContactSource(ctx, contact.ID, source, detail); err != nil {
						log.Printf("[whatsapp] gagal simpan sumber kontak %s: %v", contact.ID, err)
					} else if contact.Source == "" {
						contact.Source, contact.SourceDetail = source, detail
					}
				}
				// Balasan bot hanya utk pesan yg benar-benar baru (bukan retry Meta).
				if fresh {
					// Async: webhook tetap cepat dibalas 200 (Meta retry bila lambat).
					cCopy, mCopy, isNew := *contact, *msg, inserted
					go func() {
						bctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
						defer cancel()
						s.autoReply(bctx, &cCopy, &mCopy, isNew, source, detail)
					}()
				}
				if s.onInbound != nil {
					s.onInbound(ctx, contact, msg)
				}
			}

			for _, cw := range v.Calls {
				if err := s.handleCallEvent(ctx, acc, cw, nameByPhone); err != nil {
					return err
				}
			}

			for _, st := range v.Statuses {
				if st.Type == "call" {
					logCallErr("status panggilan", s.handleCallStatus(ctx, st.ID, st.Status))
					continue
				}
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

// --- Outbound ---

// SendText mengirim balasan teks (harus dalam 24h window).
func (s *Service) SendText(ctx context.Context, contactID uuid.UUID, body string) (*Message, error) {
	return s.sendTextTagged(ctx, contactID, body, "")
}

// sendTextTagged = SendText dgn penanda auto_reply (” = dikirim manusia).
func (s *Service) sendTextTagged(ctx context.Context, contactID uuid.UUID, body, autoReply string) (*Message, error) {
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
		AutoReply: autoReply,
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
	return s.sendTemplateTagged(ctx, contactID, name, lang, components, category, "", "")
}

// sendTemplateTagged = SendTemplate + teks jadi (untuk ditampilkan di inbox) dan
// penanda auto_reply (kosong = dikirim manusia).
func (s *Service) sendTemplateTagged(ctx context.Context, contactID uuid.UUID, name, lang string, components []TemplateComponent, category, body, autoReply string) (*Message, error) {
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
		Body:         body,
		AutoReply:    autoReply,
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

// Media = isi media yang di-proxy dari Meta.
type Media struct {
	Data     []byte
	MimeType string
	Filename string
}

// GetMedia mengunduh media (image/document/dll) milik sebuah akun dari Meta.
func (s *Service) GetMedia(ctx context.Context, accountID uuid.UUID, mediaID string) (*Media, error) {
	acc, err := s.repo.AccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return nil, errors.New("whatsapp: akun belum punya access token")
	}
	b, err := fetchMedia(ctx, token, mediaID)
	if err != nil {
		return nil, err
	}
	return &Media{Data: b.Data, MimeType: b.MimeType, Filename: b.Filename}, nil
}

// CreateTemplateInput = payload buat template baru.
type CreateTemplateInput struct {
	Name     string
	Language string
	Category string   // MARKETING | UTILITY | AUTHENTICATION
	Body     string   // teks body dengan {{1}}, {{2}}, …
	Examples []string // contoh nilai tiap variabel (wajib bila ada variabel)
}

// CreateTemplate mendaftarkan message template baru ke Meta (status awal PENDING).
func (s *Service) CreateTemplate(ctx context.Context, accountID uuid.UUID, in CreateTemplateInput) (id, status string, err error) {
	acc, err := s.repo.AccountByID(ctx, accountID)
	if err != nil {
		return "", "", err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return "", "", errors.New("whatsapp: akun belum punya access token")
	}
	bodyComp := map[string]any{"type": "BODY", "text": in.Body}
	if len(in.Examples) > 0 {
		bodyComp["example"] = map[string]any{"body_text": [][]string{in.Examples}}
	}
	payload := map[string]any{
		"name":       in.Name,
		"language":   orDefault(in.Language, "id"),
		"category":   in.Category,
		"components": []any{bodyComp},
	}
	return createTemplate(ctx, acc.WABAID, token, payload)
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
