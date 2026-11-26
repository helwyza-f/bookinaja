package inventory

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	service *Service
}

func NewHandler(s *Service) *Handler {
	return &Handler{service: s}
}

func tenantIDFromContext(c *gin.Context) (uuid.UUID, bool) {
	raw, ok := c.Get("tenantID")
	if !ok {
		return uuid.Nil, false
	}
	str, ok := raw.(string)
	if !ok || strings.TrimSpace(str) == "" {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(str)
	if err != nil {
		return uuid.Nil, false
	}
	return id, true
}

func actorID(c *gin.Context) *uuid.UUID {
	raw := strings.TrimSpace(c.GetString("userID"))
	if raw == "" {
		return nil
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return nil
	}
	return &id
}

// fail memetakan error domain ke status HTTP yang tepat.
func fail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrModuleDisabled):
		c.JSON(http.StatusConflict, gin.H{"error": err.Error()})
	case errors.Is(err, ErrInsufficientStock), errors.Is(err, ErrItemNotTracked):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
	}
}

// GET /admin/inventory/settings
func (h *Handler) GetSettings(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	s, err := h.service.GetSettings(c.Request.Context(), tenantID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, s)
}

// PUT /admin/inventory/settings
func (h *Handler) UpdateSettings(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req UpdateSettingsReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	s, err := h.service.UpdateSettings(c.Request.Context(), tenantID, req)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, s)
}

// GET /admin/inventory/items?tracked=1&search=
func (h *Handler) ListItems(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	onlyTracked := c.Query("tracked") == "1" || strings.EqualFold(c.Query("tracked"), "true")
	items, err := h.service.ListItems(c.Request.Context(), tenantID, onlyTracked, c.Query("search"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// POST /admin/inventory/movements
func (h *Handler) Adjust(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req AdjustReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	item, err := h.service.Adjust(c.Request.Context(), tenantID, actorID(c), req)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, item)
}

// GET /admin/inventory/items/:id/movements
func (h *Handler) ItemMovements(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	itemID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "item id invalid"})
		return
	}
	limit, offset := 0, 0
	if v := c.Query("limit"); v != "" {
		limit, _ = strconv.Atoi(v)
	}
	if v := c.Query("offset"); v != "" {
		offset, _ = strconv.Atoi(v)
	}
	// dir: in (masuk) | out (keluar) | kosong = semua.
	dir := strings.ToLower(strings.TrimSpace(c.Query("dir")))
	rows, total, err := h.service.ItemMovements(c.Request.Context(), tenantID, itemID, limit, offset, dir)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"movements": rows, "total": total})
}

// PUT /admin/inventory/items/:id/track
func (h *Handler) SetTracking(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	itemID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "item id invalid"})
		return
	}
	var req SetTrackingReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.CostPrice != nil && *req.CostPrice < 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "harga beli tidak boleh negatif"})
		return
	}
	item, err := h.service.SetTracking(c.Request.Context(), tenantID, itemID, req)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, item)
}

// GET /admin/inventory/recipe-menus
func (h *Handler) ListRecipeMenus(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	menus, err := h.service.ListRecipeMenus(c.Request.Context(), tenantID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"menus": menus})
}

// GET /admin/inventory/opname/history
func (h *Handler) OpnameHistory(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	limit := 0
	if v := c.Query("limit"); v != "" {
		limit, _ = strconv.Atoi(v)
	}
	sessions, err := h.service.OpnameHistory(c.Request.Context(), tenantID, limit)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"sessions": sessions})
}

// GET /admin/inventory/opname/current
func (h *Handler) CurrentOpname(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	view, err := h.service.CurrentOpname(c.Request.Context(), tenantID)
	if err != nil {
		fail(c, err)
		return
	}
	if view == nil {
		c.JSON(http.StatusOK, gin.H{"session": nil})
		return
	}
	c.JSON(http.StatusOK, view)
}

// POST /admin/inventory/opname/open
func (h *Handler) OpenOpname(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var body struct {
		Note string `json:"note"`
	}
	_ = c.ShouldBindJSON(&body)
	view, err := h.service.OpenOpname(c.Request.Context(), tenantID, actorID(c), body.Note)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, view)
}

// PUT /admin/inventory/opname/line
func (h *Handler) UpsertOpnameLine(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req OpnameLineReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	line, err := h.service.UpsertLine(c.Request.Context(), tenantID, req)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, line)
}

// POST /admin/inventory/opname/close
func (h *Handler) CloseOpname(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	view, err := h.service.CloseOpname(c.Request.Context(), tenantID, actorID(c))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, view)
}

// GET /admin/inventory/items/:id/recipe
func (h *Handler) GetRecipe(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	itemID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "item id invalid"})
		return
	}
	rec, err := h.service.GetRecipe(c.Request.Context(), tenantID, itemID)
	if err != nil {
		fail(c, err)
		return
	}
	if rec == nil {
		c.JSON(http.StatusOK, gin.H{"recipe": nil})
		return
	}
	c.JSON(http.StatusOK, rec)
}

// PUT /admin/inventory/items/:id/recipe
func (h *Handler) UpsertRecipe(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	itemID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "item id invalid"})
		return
	}
	var req UpsertRecipeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	rec, err := h.service.UpsertRecipe(c.Request.Context(), tenantID, itemID, req)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, rec)
}

// DELETE /admin/inventory/items/:id/recipe
func (h *Handler) DeleteRecipe(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	itemID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "item id invalid"})
		return
	}
	if err := h.service.DeleteRecipe(c.Request.Context(), tenantID, itemID); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// GET /admin/inventory/ingredients?search=
func (h *Handler) ListIngredients(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	includeSellable := c.Query("include_sellable") == "1" || strings.EqualFold(c.Query("include_sellable"), "true")
	items, err := h.service.ListIngredients(c.Request.Context(), tenantID, c.Query("search"), includeSellable)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// POST /admin/inventory/ingredients
func (h *Handler) CreateIngredient(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	var req CreateIngredientReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	item, err := h.service.CreateIngredient(c.Request.Context(), tenantID, actorID(c), req)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, item)
}

// PUT /admin/inventory/ingredients/:id
func (h *Handler) UpdateIngredient(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	itemID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "item id invalid"})
		return
	}
	var req UpdateIngredientReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	item, err := h.service.UpdateIngredient(c.Request.Context(), tenantID, itemID, req)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, item)
}

// POST /admin/inventory/opname/cancel
func (h *Handler) CancelOpname(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	if err := h.service.CancelOpname(c.Request.Context(), tenantID, actorID(c)); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// DELETE /admin/inventory/ingredients/:id → {deleted|archived}; 409 bila
// masih dipakai resep (+ daftar menu).
func (h *Handler) DeleteIngredient(c *gin.Context) {
	tenantID, ok := tenantIDFromContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tenantID invalid"})
		return
	}
	itemID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id invalid"})
		return
	}
	archived, menus, err := h.service.DeleteIngredient(c.Request.Context(), tenantID, itemID)
	if errors.Is(err, ErrIngredientInUse) {
		c.JSON(http.StatusConflict, gin.H{
			"error": "Bahan masih dipakai di resep: " + strings.Join(menus, ", ") + ". Hapus dari resep dulu.",
			"code":  "INGREDIENT_IN_USE",
			"menus": menus,
		})
		return
	}
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "archived": archived})
}
