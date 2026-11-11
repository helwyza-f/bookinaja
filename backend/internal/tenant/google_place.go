package tenant

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/helwiza/backend/internal/platform/gplaces"
)

// GooglePlaceStatus — status sambungan profil Google Bisnis tenant.
type GooglePlaceStatus struct {
	Enabled bool   `json:"enabled"` // pencarian Google tersedia (key server ada)
	PlaceID string `json:"place_id"`
	Name    string `json:"name"`
	Address string `json:"address"`
}

func (s *Service) GooglePlaceStatus(ctx context.Context, tenantID uuid.UUID) (GooglePlaceStatus, *Tenant, error) {
	t, err := s.repo.GetByID(ctx, tenantID)
	if err != nil {
		return GooglePlaceStatus{}, nil, err
	}
	if t == nil {
		return GooglePlaceStatus{}, nil, errors.New("tenant tidak ditemukan")
	}
	return GooglePlaceStatus{
		Enabled: gplaces.Enabled(),
		PlaceID: t.GooglePlaceID,
		Name:    t.GooglePlaceName,
		Address: t.GooglePlaceAddress,
	}, t, nil
}

func (s *Service) SetGooglePlace(ctx context.Context, actorUserID, tenantID uuid.UUID, placeID, name, address string) error {
	placeID, name, address = strings.TrimSpace(placeID), strings.TrimSpace(name), strings.TrimSpace(address)
	if placeID == "" {
		name, address = "", ""
	}
	if len(placeID) > 300 || len(name) > 300 || len(address) > 500 {
		return errors.New("data tempat tidak valid")
	}
	if err := s.repo.UpdateGooglePlace(ctx, tenantID, placeID, name, address); err != nil {
		return err
	}
	metadata, _ := json.Marshal(map[string]any{"place_id": placeID, "name": name})
	action := "connect_google_place"
	if placeID == "" {
		action = "disconnect_google_place"
	}
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID: uuid.New(), TenantID: tenantID, ActorUserID: &actorUserID,
		Action: action, ResourceType: "tenant", ResourceID: &tenantID,
		Metadata: metadata, CreatedAt: time.Now().UTC(),
	})
	return nil
}

func ctxTenant(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("tenantID")
	if !ok {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(raw.(string))
	return id, err == nil
}

// GetGooglePlace GET /admin/google-place
func (h *Handler) GetGooglePlace(c *gin.Context) {
	tID, ok := ctxTenant(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	st, _, err := h.service.GooglePlaceStatus(c.Request.Context(), tID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, st)
}

// SearchGooglePlace GET /admin/google-place/search?q= — tanpa q: tebak dari
// nama bisnis + titik pin tenant ("Apakah ini bisnis kamu?").
func (h *Handler) SearchGooglePlace(c *gin.Context) {
	tID, ok := ctxTenant(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	_, t, err := h.service.GooglePlaceStatus(c.Request.Context(), tID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	q := strings.TrimSpace(c.Query("q"))
	guess := q == ""
	if guess {
		q = t.Name
	}
	places, err := gplaces.Search(c.Request.Context(), q, t.Latitude, t.Longitude)
	if err != nil {
		status := http.StatusBadGateway
		if errors.Is(err, gplaces.ErrDisabled) {
			status = http.StatusServiceUnavailable
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	// Mode tebak: hanya tampilkan yang dekat pin (≤1 km) bila pin ada.
	if guess && t.Latitude != nil && t.Longitude != nil {
		near := places[:0]
		for _, p := range places {
			if p.DistanceM <= 1000 {
				near = append(near, p)
			}
		}
		places = near
	}
	c.JSON(http.StatusOK, gin.H{"places": places})
}

// ResolveGooglePlaceLink POST /admin/google-place/resolve {url}
func (h *Handler) ResolveGooglePlaceLink(c *gin.Context) {
	if _, ok := ctxTenant(c); !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	var req struct {
		URL string `json:"url"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format data tidak valid"})
		return
	}
	places, err := gplaces.FromLink(c.Request.Context(), req.URL)
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, gplaces.ErrDisabled) {
			status = http.StatusServiceUnavailable
		}
		c.JSON(status, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"places": places})
}

// UpdateGooglePlace PUT /admin/google-place {place_id,name,address}; place_id kosong = putuskan.
func (h *Handler) UpdateGooglePlace(c *gin.Context) {
	tID, ok := ctxTenant(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Sesi tidak valid"})
		return
	}
	actorID, _ := uuid.Parse(c.GetString("userID"))
	var req struct {
		PlaceID string `json:"place_id"`
		Name    string `json:"name"`
		Address string `json:"address"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format data tidak valid"})
		return
	}
	if err := h.service.SetGooglePlace(c.Request.Context(), actorID, tID, req.PlaceID, req.Name, req.Address); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Tersimpan"})
}
