// Package paymethods = SATU sumber metode pembayaran default tenant baru.
// Dipakai tenant, billing, & reservation (dulu disalin di 3 tempat).
//
// Default sengaja minimal: Tunai aktif + Transfer Bank nonaktif (siap diisi).
// QRIS otomatis (Bookinaja Pay) tidak disimpan di tabel ini — disisipkan saat
// runtime bila tenant aktif. Gateway BYO lama & QRIS statis tak lagi di-seed;
// QRIS statis tetap bisa ditambah tenant lewat "Tambah metode".
package paymethods

// Default = baris tenant_payment_methods awal.
type Default struct {
	Code, DisplayName, Category, VerificationType, Channel, Provider, Instructions string
	IsActive                                                                       bool
	SortOrder                                                                      int
}

// Defaults mengembalikan salinan baru (aman dimodifikasi pemanggil).
func Defaults() []Default {
	return []Default{
		{
			Code: "cash", DisplayName: "Cash / Bayar di Tempat", Category: "manual", VerificationType: "manual",
			Channel: "offline", Provider: "cash",
			Instructions: "Pembayaran diterima langsung oleh admin atau kasir tenant.",
			IsActive:     true, SortOrder: 10,
		},
		{
			Code: "bank_transfer", DisplayName: "Transfer Bank", Category: "manual", VerificationType: "manual",
			Channel: "online", Provider: "bank_transfer",
			Instructions: "Transfer ke rekening tenant lalu kirim bukti bayar untuk diverifikasi admin.",
			IsActive:     false, SortOrder: 20,
		},
	}
}
