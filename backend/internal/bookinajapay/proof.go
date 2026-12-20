package bookinajapay

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/platform/storage"
)

// Bukti transfer pencairan berisi nama & nomor rekening tenant → disimpan di
// bucket R2 privat. Kolom proof_url menyimpan object key (prefix proofPrefix);
// saat dibaca diganti link sementara. URL lama (http...) dikembalikan apa adanya.
const proofPrefix = "bpay-proofs/"

const proofLinkTTL = 30 * time.Minute

func proofLink(ctx context.Context, v string) string {
	if !strings.HasPrefix(v, proofPrefix) {
		return v
	}
	s3, err := storage.NewS3Client()
	if err != nil {
		return ""
	}
	u, err := s3.PresignGet(ctx, v, proofLinkTTL)
	if err != nil {
		return ""
	}
	return u
}

// cleanProof hanya menerima object key bukti privat (atau kosong): link
// sementara yang dikirim balik dari layar admin tidak ikut tersimpan.
func cleanProof(v string) string {
	v = strings.TrimSpace(v)
	if strings.HasPrefix(v, proofPrefix) {
		return v
	}
	return ""
}

// AdminUploadProof POST /platform/bookinaja-pay/proof (multipart "image")
// → {"proof_key": "...", "url": "<link sementara>"}.
func (h *Handler) AdminUploadProof(c *gin.Context) {
	file, err := c.FormFile("image")
	if err != nil {
		if file, err = c.FormFile("file"); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "File tidak ditemukan"})
			return
		}
	}
	ct := strings.ToLower(file.Header.Get("Content-Type"))
	if !strings.HasPrefix(ct, "image/") && ct != "application/pdf" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Bukti harus gambar atau PDF"})
		return
	}
	if file.Size > 10<<20 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Ukuran maksimal 10MB"})
		return
	}
	s3, err := storage.NewS3Client()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal inisialisasi storage"})
		return
	}
	key, err := s3.UploadPrivate(c.Request.Context(), file, strings.TrimSuffix(proofPrefix, "/")+"/"+time.Now().Format("2006-01"))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal upload bukti"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"proof_key": key, "url": proofLink(c.Request.Context(), key)})
}
