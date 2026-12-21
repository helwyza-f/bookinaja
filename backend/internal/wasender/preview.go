package wasender

// Pratinjau (hanya baca) isi pesan yang dikirim dari nomor tenant, dirender
// dari template & fungsi wamsg yang sama dengan pengirim aslinya.

import (
	"context"

	"github.com/google/uuid"
)

type MessagePreview struct {
	Key    string `json:"key"`
	Name   string `json:"name"`
	When   string `json:"when"`
	Text   string `json:"text"`
	Status string `json:"status"` // "" bila nomor belum tersambung
}

func (s *Service) TemplatePreview(ctx context.Context, tid uuid.UUID) ([]MessagePreview, error) {
	var t struct {
		Name string `db:"name"`
		Slug string `db:"slug"`
	}
	if err := s.db.GetContext(ctx, &t, `SELECT name, slug FROM tenants WHERE id=$1`, tid); err != nil {
		return nil, err
	}
	var st map[string]string
	if x, err := s.Get(ctx, tid); err == nil && x.Status == "connected" {
		st = statuses(x)
	}
	return buildPreview(t.Name, t.Slug, st), nil
}

func buildPreview(tenant, slug string, st map[string]string) []MessagePreview {
	out := make([]MessagePreview, 0, len(templateDefs))
	for _, d := range templateDefs {
		m := MessagePreview{Key: d.name, Name: d.label, When: d.when,
			Text: renderTemplate(d.body, templateParams(tenant, d.sample(tenant, slug)))}
		if st != nil {
			if m.Status = st[d.name]; m.Status == "" {
				m.Status = pending
			}
		}
		out = append(out, m)
	}
	return out
}
