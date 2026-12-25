package reservation

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// Aturan harga & promo BOGO dihentikan 26 Des 2026: tidak pernah dipakai, dan
// harga per jam/hari sudah bisa lewat batas jam & hari di paket. Tabel
// pricing_rules/bogo_promos serta snapshot di transaksi lama dibiarkan.
//
// Rute lamanya tetap dijawab supaya app versi lama tidak error: daftar kosong,
// dan pesan yang jelas saat mencoba menyimpan.

func (h *Handler) RetiredPricingList(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"items": []any{}})
}

func (h *Handler) RetiredPricingWrite(c *gin.Context) {
	c.JSON(http.StatusGone, gin.H{
		"error": "Fitur ini sudah dihentikan. Untuk harga jam atau hari tertentu, buat paket dengan batas jam atau hari.",
	})
}
