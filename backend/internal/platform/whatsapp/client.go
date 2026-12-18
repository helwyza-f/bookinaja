package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// graphVersion = versi Meta Graph API. Naikkan bila Meta men-deprecate.
const graphVersion = "v27.0"

var httpClient = &http.Client{Timeout: 15 * time.Second}

// sendResult = ringkasan hasil kirim (id pesan dari Meta).
type sendResult struct {
	WAMessageID string
}

// graphError memetakan error body Meta.
type graphError struct {
	Error struct {
		Message string `json:"message"`
		Code    int    `json:"code"`
	} `json:"error"`
}

func graphURL(phoneNumberID string) string {
	return fmt.Sprintf("https://graph.facebook.com/%s/%s/messages", graphVersion, phoneNumberID)
}

// Template = ringkasan template dari Meta (untuk dipilih di UI admin).
type Template struct {
	Name         string   `json:"name"`
	Language     string   `json:"language"`
	Status       string   `json:"status"`   // APPROVED/PENDING/REJECTED
	Category     string   `json:"category"` // UTILITY/MARKETING/AUTHENTICATION
	BodyText     string   `json:"body_text"`
	ParamCount   int      `json:"param_count"`   // jumlah {{n}} di body
	ParamSamples []string `json:"param_samples"` // contoh dari Meta bila ada
}

// listTemplates mengambil message_templates milik WABA dari Graph API.
func listTemplates(ctx context.Context, wabaID, token string) ([]Template, error) {
	if strings.TrimSpace(wabaID) == "" {
		return nil, fmt.Errorf("WABA ID belum diset (env WHATSAPP_WABA_ID atau via UI)")
	}
	u := fmt.Sprintf(
		"https://graph.facebook.com/%s/%s/message_templates?fields=name,status,category,language,components&limit=200",
		graphVersion, wabaID,
	)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)

	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var ge graphError
		_ = json.Unmarshal(raw, &ge)
		msg := ge.Error.Message
		if msg == "" {
			msg = strings.TrimSpace(string(raw))
		}
		return nil, fmt.Errorf("meta graph %d: %s", resp.StatusCode, msg)
	}

	var parsed struct {
		Data []struct {
			Name       string `json:"name"`
			Status     string `json:"status"`
			Category   string `json:"category"`
			Language   string `json:"language"`
			Components []struct {
				Type    string `json:"type"`
				Text    string `json:"text"`
				Example struct {
					BodyText [][]string `json:"body_text"`
				} `json:"example"`
			} `json:"components"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, err
	}

	out := make([]Template, 0, len(parsed.Data))
	for _, t := range parsed.Data {
		tpl := Template{Name: t.Name, Status: t.Status, Category: t.Category, Language: t.Language}
		for _, comp := range t.Components {
			if strings.EqualFold(comp.Type, "BODY") {
				tpl.BodyText = comp.Text
				tpl.ParamCount = strings.Count(comp.Text, "{{")
				if len(comp.Example.BodyText) > 0 {
					tpl.ParamSamples = comp.Example.BodyText[0]
				}
			}
		}
		out = append(out, tpl)
	}
	return out, nil
}

// mediaBlob = isi media yang diunduh dari Meta (untuk di-proxy ke admin).
type mediaBlob struct {
	Data     []byte
	MimeType string
	Filename string
}

// fetchMedia mengambil media dari Meta 2 langkah: GET /{media-id} → dapat URL
// sementara, lalu GET URL itu (butuh Authorization) → bytes.
func fetchMedia(ctx context.Context, token, mediaID string) (*mediaBlob, error) {
	metaURL := fmt.Sprintf("https://graph.facebook.com/%s/%s", graphVersion, mediaID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, metaURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var ge graphError
		_ = json.Unmarshal(raw, &ge)
		msg := ge.Error.Message
		if msg == "" {
			msg = strings.TrimSpace(string(raw))
		}
		return nil, fmt.Errorf("meta media meta %d: %s", resp.StatusCode, msg)
	}
	var meta struct {
		URL      string `json:"url"`
		MimeType string `json:"mime_type"`
		FileName string `json:"file_name"`
	}
	if err := json.Unmarshal(raw, &meta); err != nil {
		return nil, err
	}
	if meta.URL == "" {
		return nil, fmt.Errorf("media %s tak punya url", mediaID)
	}

	// Langkah 2: unduh bytes (maks 25MB, batas WhatsApp).
	dreq, err := http.NewRequestWithContext(ctx, http.MethodGet, meta.URL, nil)
	if err != nil {
		return nil, err
	}
	dreq.Header.Set("Authorization", "Bearer "+token)
	dresp, err := httpClient.Do(dreq)
	if err != nil {
		return nil, err
	}
	defer dresp.Body.Close()
	if dresp.StatusCode < 200 || dresp.StatusCode >= 300 {
		return nil, fmt.Errorf("meta media download %d", dresp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(dresp.Body, 25<<20))
	if err != nil {
		return nil, err
	}
	mime := meta.MimeType
	if mime == "" {
		mime = dresp.Header.Get("Content-Type")
	}
	return &mediaBlob{Data: data, MimeType: mime, Filename: meta.FileName}, nil
}

// createTemplate membuat message template baru di WABA (butuh izin
// whatsapp_business_management). Mengembalikan id & status (biasanya PENDING).
func createTemplate(ctx context.Context, wabaID, token string, payload any) (string, string, error) {
	if strings.TrimSpace(wabaID) == "" {
		return "", "", fmt.Errorf("WABA ID belum diset")
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", "", err
	}
	u := fmt.Sprintf("https://graph.facebook.com/%s/%s/message_templates", graphVersion, wabaID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, bytes.NewReader(body))
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	resp, err := httpClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var ge graphError
		_ = json.Unmarshal(raw, &ge)
		msg := ge.Error.Message
		if msg == "" {
			msg = strings.TrimSpace(string(raw))
		}
		return "", "", fmt.Errorf("meta graph %d: %s", resp.StatusCode, msg)
	}
	var out struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	}
	_ = json.Unmarshal(raw, &out)
	return out.ID, out.Status, nil
}

// postMessages mengirim payload ke endpoint /messages & mem-parse message id.
func postMessages(ctx context.Context, phoneNumberID, token string, payload any) (*sendResult, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, graphURL(phoneNumberID), bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var ge graphError
		_ = json.Unmarshal(raw, &ge)
		msg := ge.Error.Message
		if msg == "" {
			msg = strings.TrimSpace(string(raw))
		}
		return nil, fmt.Errorf("meta graph %d: %s", resp.StatusCode, msg)
	}

	var out struct {
		Messages []struct {
			ID string `json:"id"`
		} `json:"messages"`
	}
	_ = json.Unmarshal(raw, &out)
	res := &sendResult{}
	if len(out.Messages) > 0 {
		res.WAMessageID = out.Messages[0].ID
	}
	return res, nil
}

// sendText mengirim pesan teks bebas (hanya valid dalam 24h window).
func sendText(ctx context.Context, phoneNumberID, token, toPhone, body string) (*sendResult, error) {
	payload := map[string]any{
		"messaging_product": "whatsapp",
		"recipient_type":    "individual",
		"to":                toPhone,
		"type":              "text",
		"text":              map[string]any{"preview_url": false, "body": body},
	}
	return postMessages(ctx, phoneNumberID, token, payload)
}

// TemplateComponent = komponen template (mis. body params). Dibiarkan generik.
type TemplateComponent map[string]any

// sendTemplate mengirim pesan template approved (valid di luar 24h window).
func sendTemplate(ctx context.Context, phoneNumberID, token, toPhone, name, lang string, components []TemplateComponent) (*sendResult, error) {
	if lang == "" {
		lang = "id"
	}
	tmpl := map[string]any{
		"name":     name,
		"language": map[string]any{"code": lang},
	}
	if len(components) > 0 {
		tmpl["components"] = components
	}
	payload := map[string]any{
		"messaging_product": "whatsapp",
		"recipient_type":    "individual",
		"to":                toPhone,
		"type":              "template",
		"template":          tmpl,
	}
	return postMessages(ctx, phoneNumberID, token, payload)
}
