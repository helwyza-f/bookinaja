package env

import (
	"os"
	"strings"
)

// BookinajaQRISImageURL mengembalikan URL gambar QRIS statis milik platform
// Bookinaja yang dipakai lintas tenant. QR ini platform-managed; tenant tidak
// mengunggahnya. Kosong bila belum dikonfigurasi (customer akan melihat status
// "QRIS belum tersedia" secara anggun).
func BookinajaQRISImageURL() string {
	return strings.TrimSpace(os.Getenv("BOOKINAJA_QRIS_IMAGE_URL"))
}

// BookinajaQRISMerchantName mengembalikan nama merchant QRIS Bookinaja yang
// tampil ke customer (opsional).
func BookinajaQRISMerchantName() string {
	if v := strings.TrimSpace(os.Getenv("BOOKINAJA_QRIS_MERCHANT_NAME")); v != "" {
		return v
	}
	return "Bookinaja"
}
