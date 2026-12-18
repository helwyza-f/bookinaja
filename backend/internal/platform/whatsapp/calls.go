package whatsapp

// Telepon WhatsApp (Cloud API Calling) untuk nomor platform. Sinyal lewat
// Graph API + webhook "calls"; media WebRTC langsung antara browser admin dan
// Meta. Backend hanya meneruskan SDP & status:
//   - keluar: admin kirim SDP offer → POST /calls connect → webhook connect
//     membawa SDP answer → diteruskan ke admin (realtime).
//   - masuk : webhook connect membawa SDP offer → admin (realtime) → admin
//     kirim SDP answer lewat pre_accept/accept.
// Menelepon pelanggan wajib izin (call_permission_request) dari pelanggan.

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
)

// ErrNoCallPermission: pelanggan belum mengizinkan ditelepon (error Meta 138006).
var ErrNoCallPermission = errors.New("whatsapp: pelanggan belum memberi izin telepon")

// Call = satu panggilan WhatsApp.
type Call struct {
	ID        uuid.UUID  `db:"id" json:"id"`
	AccountID uuid.UUID  `db:"account_id" json:"account_id"`
	ContactID uuid.UUID  `db:"contact_id" json:"contact_id"`
	WACallID  string     `db:"wa_call_id" json:"wa_call_id"`
	Direction string     `db:"direction" json:"direction"` // in|out
	Status    string     `db:"status" json:"status"`       // ringing|accepted|rejected|completed|failed|missed
	StartedBy string     `db:"started_by" json:"started_by"`
	Duration  int        `db:"duration" json:"duration"`
	Error     string     `db:"error" json:"error"`
	StartedAt *time.Time `db:"started_at" json:"started_at,omitempty"`
	EndedAt   *time.Time `db:"ended_at" json:"ended_at,omitempty"`
	CreatedAt time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt time.Time  `db:"updated_at" json:"updated_at"`
}

// CallEvent = event panggilan untuk diteruskan ke admin (realtime).
//
//	type: wa.call.incoming (SDP offer) | wa.call.answer (SDP answer utk
//	panggilan keluar) | wa.call.status | wa.call.ended
type CallEvent struct {
	Type      string
	CallID    string // wa_call_id
	Contact   *Contact
	Direction string
	Status    string
	SDP       string
	Duration  int
}

// CallHook dipanggil untuk tiap event panggilan (dipasang di main → realtime).
type CallHook func(ctx context.Context, ev CallEvent)

func (s *Service) SetCallHook(h CallHook) { s.onCall = h }

func (s *Service) emitCall(ctx context.Context, ev CallEvent) {
	if s.onCall != nil {
		s.onCall(ctx, ev)
	}
}

// --- webhook payload (field "calls") ---

type callSession struct {
	SDPType string `json:"sdp_type"`
	SDP     string `json:"sdp"`
}

type callWebhook struct {
	ID         string       `json:"id"`
	To         string       `json:"to"`
	From       string       `json:"from"`
	Event      string       `json:"event"` // connect|terminate
	Direction  string       `json:"direction"`
	Status     string       `json:"status"`
	Duration   int          `json:"duration"`
	Session    *callSession `json:"session"`
	Connection *struct {
		WebRTC *struct {
			SDP string `json:"sdp"`
		} `json:"webrtc"`
	} `json:"connection"`
	Errors []struct {
		Message string `json:"message"`
	} `json:"errors"`
}

func (w callWebhook) sdp() string {
	if w.Session != nil && w.Session.SDP != "" {
		return w.Session.SDP
	}
	if w.Connection != nil && w.Connection.WebRTC != nil {
		return w.Connection.WebRTC.SDP
	}
	return ""
}

// handleCallEvent memproses satu event webhook "calls".
func (s *Service) handleCallEvent(ctx context.Context, acc *Account, w callWebhook, names map[string]string) error {
	userInit := strings.EqualFold(w.Direction, "USER_INITIATED")
	userPhone := w.To
	if userInit {
		userPhone = w.From
	}
	switch w.Event {
	case "connect":
		if userInit {
			// Panggilan masuk: catat & teruskan SDP offer ke admin. Tidak
			// mengubah last_inbound_at (telepon tidak membuka window chat).
			contact, _, err := s.repo.UpsertContactCall(ctx, acc.ID, userPhone, names[userPhone])
			if err != nil {
				return err
			}
			if err := s.repo.InsertCall(ctx, acc.ID, contact.ID, w.ID, "in", ""); err != nil {
				return err
			}
			s.emitCall(ctx, CallEvent{Type: "wa.call.incoming", CallID: w.ID, Contact: contact, Direction: "in", Status: "ringing", SDP: w.sdp()})
			return nil
		}
		// Panggilan keluar tersambung: SDP answer dari pelanggan.
		call, contact := s.callWithContact(ctx, w.ID)
		s.emitCall(ctx, CallEvent{Type: "wa.call.answer", CallID: w.ID, Contact: contact, Direction: dir(call), Status: "connecting", SDP: w.sdp()})
	case "terminate":
		status := "completed"
		if strings.EqualFold(w.Status, "FAILED") {
			status = "failed"
		} else if w.Duration == 0 {
			status = "missed"
		}
		errMsg := ""
		if len(w.Errors) > 0 {
			errMsg = w.Errors[0].Message
		}
		if err := s.repo.EndCall(ctx, w.ID, status, w.Duration, errMsg); err != nil {
			return err
		}
		call, contact := s.callWithContact(ctx, w.ID)
		s.emitCall(ctx, CallEvent{Type: "wa.call.ended", CallID: w.ID, Contact: contact, Direction: dir(call), Status: status, Duration: w.Duration})
		// Telepon masuk tak terangkat → balasan otomatis (bukan bila ditolak admin).
		if userInit && status == "missed" && contact != nil && (call == nil || call.Status != "rejected") {
			go s.missedCallReply(context.WithoutCancel(ctx), contact)
		}
	}
	return nil
}

// handleCallStatus: status RINGING/ACCEPTED/REJECTED utk panggilan keluar.
func (s *Service) handleCallStatus(ctx context.Context, waCallID, status string) error {
	st := strings.ToLower(status)
	if err := s.repo.SetCallStatus(ctx, waCallID, st); err != nil {
		return err
	}
	call, contact := s.callWithContact(ctx, waCallID)
	s.emitCall(ctx, CallEvent{Type: "wa.call.status", CallID: waCallID, Contact: contact, Direction: dir(call), Status: st})
	return nil
}

func dir(c *Call) string {
	if c == nil {
		return ""
	}
	return c.Direction
}

func (s *Service) callWithContact(ctx context.Context, waCallID string) (*Call, *Contact) {
	call, err := s.repo.CallByWAID(ctx, waCallID)
	if err != nil || call == nil {
		return nil, nil
	}
	contact, _ := s.repo.ContactByID(ctx, call.ContactID)
	return call, contact
}

// --- aksi dari admin ---

func (s *Service) accountForContact(ctx context.Context, contactID uuid.UUID) (*Contact, *Account, string, error) {
	contact, err := s.repo.ContactByID(ctx, contactID)
	if err != nil {
		return nil, nil, "", err
	}
	acc, err := s.repo.AccountByID(ctx, contact.AccountID)
	if err != nil {
		return nil, nil, "", err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return nil, nil, "", errors.New("whatsapp: akun belum punya access token")
	}
	return contact, acc, token, nil
}

// CallPermission = status izin telepon dari Meta.
type CallPermission struct {
	Status         string `json:"status"` // no_permission|temporary|permanent
	ExpiresAt      int64  `json:"expires_at,omitempty"`
	CanCall        bool   `json:"can_call"`
	CanRequest     bool   `json:"can_request"`
	WindowOpen     bool   `json:"window_open"`
	RequestBlocked string `json:"request_blocked,omitempty"`
}

// GetCallPermission membaca izin telepon pelanggan dari Meta.
func (s *Service) GetCallPermission(ctx context.Context, contactID uuid.UUID) (*CallPermission, error) {
	contact, acc, token, err := s.accountForContact(ctx, contactID)
	if err != nil {
		return nil, err
	}
	out, err := graphDo(ctx, http.MethodGet, fmt.Sprintf("%s/call_permissions?user_wa_id=%s", acc.PhoneNumberID, contact.WAPhone), token, nil)
	if err != nil {
		return nil, err
	}
	p := &CallPermission{WindowOpen: contact.WindowOpen(time.Now())}
	if perm, ok := out["permission"].(map[string]any); ok {
		p.Status, _ = perm["status"].(string)
		for _, k := range []string{"expiration_time", "expiration"} {
			if v, ok := perm[k].(float64); ok {
				p.ExpiresAt = int64(v)
			}
		}
	}
	if acts, ok := out["actions"].([]any); ok {
		for _, a := range acts {
			m, _ := a.(map[string]any)
			can, _ := m["can_perform_action"].(bool)
			switch m["action_name"] {
			case "start_call":
				p.CanCall = can
			case "send_call_permission_request":
				p.CanRequest = can
			}
		}
	}
	if p.Status == "temporary" || p.Status == "permanent" {
		// Bila Meta tak menyertakan actions, anggap boleh menelepon.
		if _, ok := out["actions"]; !ok {
			p.CanCall = true
		}
	}
	if !p.WindowOpen {
		p.RequestBlocked = "window_closed"
	} else if !p.CanRequest {
		p.RequestBlocked = "limit"
	}
	return p, nil
}

// DefaultCallPermissionText = teks bawaan pesan minta izin telepon. Dikirim
// manual kapan saja, jadi kalimatnya tak boleh mengandaikan isi chat sebelumnya.
const DefaultCallPermissionText = "Halo kak, boleh tim Bookinaja menelepon lewat WhatsApp? Kalau berkenan, pilih izinkan di bawah ya 🙏"

// SendCallPermissionRequest mengirim pesan interaktif minta izin telepon
// (hanya dalam 24 jam window; Meta membatasi 1/24 jam & 2/7 hari).
func (s *Service) SendCallPermissionRequest(ctx context.Context, contactID uuid.UUID, text, autoReply string) (*Message, error) {
	contact, acc, token, err := s.accountForContact(ctx, contactID)
	if err != nil {
		return nil, err
	}
	if !contact.WindowOpen(time.Now()) {
		return nil, ErrWindowClosed
	}
	text = strings.TrimSpace(text)
	if text == "" {
		text = DefaultCallPermissionText
	}
	res, sendErr := postMessages(ctx, acc.PhoneNumberID, token, map[string]any{
		"messaging_product": "whatsapp",
		"recipient_type":    "individual",
		"to":                contact.WAPhone,
		"type":              "interactive",
		"interactive": map[string]any{
			"type":   "call_permission_request",
			"action": map[string]any{"name": "call_permission_request"},
			"body":   map[string]any{"text": text},
		},
	})
	msg := &Message{
		AccountID: acc.ID, ContactID: contact.ID, Direction: "out",
		MsgType: "call_permission", Body: text, Category: "service", Status: "sent", AutoReply: autoReply,
	}
	if sendErr != nil {
		msg.Status, msg.Error = "failed", sendErr.Error()
	} else if res != nil {
		msg.WAMessageID = res.WAMessageID
	}
	if err := s.repo.InsertMessage(ctx, msg); err != nil {
		return nil, err
	}
	return msg, sendErr
}

// StartCall memulai panggilan keluar dgn SDP offer dari browser admin.
func (s *Service) StartCall(ctx context.Context, contactID uuid.UUID, sdpOffer, startedBy string) (*Call, error) {
	contact, acc, token, err := s.accountForContact(ctx, contactID)
	if err != nil {
		return nil, err
	}
	out, err := graphDo(ctx, http.MethodPost, acc.PhoneNumberID+"/calls", token, map[string]any{
		"messaging_product": "whatsapp",
		"to":                contact.WAPhone,
		"action":            "connect",
		"session":           map[string]any{"sdp_type": "offer", "sdp": sdpOffer},
	})
	if err != nil {
		if strings.Contains(err.Error(), "138006") {
			return nil, ErrNoCallPermission
		}
		return nil, err
	}
	var waCallID string
	if calls, ok := out["calls"].([]any); ok && len(calls) > 0 {
		if m, ok := calls[0].(map[string]any); ok {
			waCallID, _ = m["id"].(string)
		}
	}
	if waCallID == "" {
		return nil, errors.New("whatsapp: Meta tidak mengembalikan id panggilan")
	}
	if err := s.repo.InsertCall(ctx, acc.ID, contact.ID, waCallID, "out", startedBy); err != nil {
		return nil, err
	}
	return s.repo.CallByWAID(ctx, waCallID)
}

// CallAction menjalankan pre_accept|accept|reject|terminate pada panggilan.
func (s *Service) CallAction(ctx context.Context, waCallID, action, sdpAnswer, by string) error {
	call, err := s.repo.CallByWAID(ctx, waCallID)
	if err != nil {
		return err
	}
	if call == nil {
		return ErrNotFound
	}
	acc, err := s.repo.AccountByID(ctx, call.AccountID)
	if err != nil {
		return err
	}
	token, err := decrypt(acc.AccessTokenEnc)
	if err != nil || token == "" {
		return errors.New("whatsapp: akun belum punya access token")
	}
	body := map[string]any{"messaging_product": "whatsapp", "call_id": waCallID, "action": action}
	if action == "pre_accept" || action == "accept" {
		if strings.TrimSpace(sdpAnswer) == "" {
			return errors.New("sdp answer wajib")
		}
		body["session"] = map[string]any{"sdp_type": "answer", "sdp": sdpAnswer}
	}
	if _, err := graphDo(ctx, http.MethodPost, acc.PhoneNumberID+"/calls", token, body); err != nil {
		// Pelanggan sudah menutup duluan → anggap selesai.
		if action == "terminate" && strings.Contains(strings.ToLower(err.Error()), "already") {
			return nil
		}
		return err
	}
	switch action {
	case "accept":
		_ = s.repo.AcceptCall(ctx, waCallID, by)
	case "reject":
		_ = s.repo.EndCall(ctx, waCallID, "rejected", 0, "")
	}
	// Beri tahu admin lain (mis. hentikan dering di tab mereka).
	if action == "accept" || action == "reject" {
		_, contact := s.callWithContact(ctx, waCallID)
		st := map[string]string{"accept": "accepted", "reject": "rejected"}[action]
		s.emitCall(ctx, CallEvent{Type: "wa.call.status", CallID: waCallID, Contact: contact, Direction: call.Direction, Status: st})
	}
	return nil
}

// --- repository ---

// UpsertContactCall menyimpan kontak dari panggilan masuk tanpa membuka window.
func (r *Repository) UpsertContactCall(ctx context.Context, accountID uuid.UUID, phone, name string) (*Contact, bool, error) {
	var id uuid.UUID
	var inserted bool
	err := r.db.QueryRowxContext(ctx, `
		INSERT INTO whatsapp_contacts (account_id, wa_phone, profile_name, unread_in, status, updated_at, source)
		VALUES ($1,$2,$3,0,'open',now(),'call')
		ON CONFLICT (account_id, wa_phone) DO UPDATE SET
			profile_name = CASE WHEN EXCLUDED.profile_name <> '' THEN EXCLUDED.profile_name ELSE whatsapp_contacts.profile_name END,
			status = CASE WHEN whatsapp_contacts.status = 'resolved' THEN 'open' ELSE whatsapp_contacts.status END,
			updated_at = now()
		RETURNING id, (xmax = 0)`, accountID, phone, name).Scan(&id, &inserted)
	if err != nil {
		return nil, false, err
	}
	c, err := r.ContactByID(ctx, id)
	return c, inserted, err
}

func (r *Repository) InsertCall(ctx context.Context, accountID, contactID uuid.UUID, waCallID, direction, startedBy string) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO whatsapp_calls (account_id, contact_id, wa_call_id, direction, started_by)
		VALUES ($1,$2,$3,$4,$5) ON CONFLICT (wa_call_id) DO NOTHING`,
		accountID, contactID, waCallID, direction, truncateStr(startedBy, 128))
	return err
}

func (r *Repository) CallByWAID(ctx context.Context, waCallID string) (*Call, error) {
	var c Call
	err := r.db.GetContext(ctx, &c, `SELECT * FROM whatsapp_calls WHERE wa_call_id=$1`, waCallID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (r *Repository) SetCallStatus(ctx context.Context, waCallID, status string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_calls SET status=$2,
			started_at = CASE WHEN $2='accepted' THEN COALESCE(started_at, now()) ELSE started_at END,
			updated_at=now()
		WHERE wa_call_id=$1 AND status NOT IN ('completed','failed','missed','rejected')`, waCallID, status)
	return err
}

func (r *Repository) AcceptCall(ctx context.Context, waCallID, by string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_calls SET status='accepted', started_at=COALESCE(started_at, now()),
			started_by=CASE WHEN started_by='' THEN $2 ELSE started_by END, updated_at=now()
		WHERE wa_call_id=$1`, waCallID, truncateStr(by, 128))
	return err
}

func (r *Repository) EndCall(ctx context.Context, waCallID, status string, duration int, errMsg string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE whatsapp_calls SET
			status = CASE WHEN status='rejected' THEN status ELSE $2 END,
			duration=GREATEST(duration,$3), error=$4, ended_at=COALESCE(ended_at, now()), updated_at=now()
		WHERE wa_call_id=$1`, waCallID, status, duration, errMsg)
	return err
}

// CallsByContact = riwayat panggilan satu kontak (terbaru dulu).
func (r *Repository) CallsByContact(ctx context.Context, contactID uuid.UUID, limit int) ([]Call, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	out := []Call{}
	err := r.db.SelectContext(ctx, &out, `SELECT * FROM whatsapp_calls WHERE contact_id=$1 ORDER BY created_at DESC LIMIT $2`, contactID, limit)
	return out, err
}

func logCallErr(what string, err error) {
	if err != nil {
		log.Printf("[whatsapp] %s: %v", what, err)
	}
}

// DefaultCallButtonText = kalimat bawaan pesan tombol "Telepon Bookinaja".
const DefaultCallButtonText = "Terima kasih infonya kak 🙏 Biar lebih jelas, kakak bisa langsung ngobrol dengan tim kami lewat telepon WhatsApp. Tekan tombol di bawah ya 👇"

// SendCallButton mengirim pesan dgn tombol "📞 Telepon Bookinaja": lead
// menelepon kita (tanpa izin), dan setelah itu kita otomatis boleh menelepon
// balik 7 hari (callback_permission_status ENABLED).
func (s *Service) SendCallButton(ctx context.Context, contactID uuid.UUID, text, autoReply string) (*Message, error) {
	contact, acc, token, err := s.accountForContact(ctx, contactID)
	if err != nil {
		return nil, err
	}
	if !contact.WindowOpen(time.Now()) {
		return nil, ErrWindowClosed
	}
	text = strings.TrimSpace(text)
	if text == "" {
		text = DefaultCallButtonText
	}
	res, sendErr := postMessages(ctx, acc.PhoneNumberID, token, map[string]any{
		"messaging_product": "whatsapp",
		"recipient_type":    "individual",
		"to":                contact.WAPhone,
		"type":              "interactive",
		"interactive": map[string]any{
			"type": "voice_call",
			"body": map[string]any{"text": text},
			"action": map[string]any{
				"name":       "voice_call",
				"parameters": map[string]any{"display_text": "📞 Telepon Bookinaja", "ttl_minutes": 10080},
			},
		},
	})
	msg := &Message{
		AccountID: acc.ID, ContactID: contact.ID, Direction: "out",
		MsgType: "call_button", Body: text, Category: "service", Status: "sent", AutoReply: autoReply,
	}
	if sendErr != nil {
		msg.Status, msg.Error = "failed", sendErr.Error()
	} else if res != nil {
		msg.WAMessageID = res.WAMessageID
	}
	if err := s.repo.InsertMessage(ctx, msg); err != nil {
		return nil, err
	}
	return msg, sendErr
}
