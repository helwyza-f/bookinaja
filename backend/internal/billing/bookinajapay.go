package billing

import (
	"context"
	"errors"
	"net/http"

	"github.com/helwiza/backend/internal/platform/bpay"
	"github.com/helwiza/backend/internal/platform/platformmidtrans"
	"github.com/helwiza/backend/internal/platform/qiospay"
	"github.com/jmoiron/sqlx"
)

// "Bookinaja Pay" - pembayaran customer→tenant via QRIS dinamis akun PLATFORM.
// Provider default QiosPay (My PG); Midtrans = jalur lama. Konfigurasi & fee di
// paket platform/bpay; lunas otomatis lewat webhook (ledger bpay_*).

// MethodBookinajaQRIS = kode metode virtual (tak disimpan di tenant_payment_methods).
const MethodBookinajaQRIS = bpay.Method

// LoadBookinajaPay = alias bpay.Load (dipakai billing & sales).
func LoadBookinajaPay(ctx context.Context, db *sqlx.DB) bpay.Config { return bpay.Load(ctx, db) }

// BookinajaQRISMethod = metode virtual yg ditampilkan ke customer.
func BookinajaQRISMethod() PaymentMethodOption {
	return PaymentMethodOption{
		Code:             MethodBookinajaQRIS,
		DisplayName:      bpay.MethodDisplayName,
		Category:         "gateway",
		VerificationType: "auto",
		Channel:          "online",
		Provider:         "bookinaja",
		Instructions:     bpay.MethodInstructions,
		IsActive:         true,
		SortOrder:        -1,
		Metadata:         []byte(`{}`),
	}
}

// QRISCharge = hasil pembuatan QRIS dinamis.
type QRISCharge struct {
	QRString   string
	QRURL      string
	ExpiryTime string
	// QiosPay: nominal yang dibayar pelanggan = tagihan + kode unik verifikasi.
	PayAmount  int64
	UniqueCode int64
}

// CreateBookinajaQRISCharge membuat QRIS dinamis customer→tenant lewat akun
// Midtrans PLATFORM (mode sandbox/production dari admin panel).
func CreateBookinajaQRISCharge(ctx context.Context, db *sqlx.DB, client *http.Client, orderID string, amount int64, itemName string) (QRISCharge, error) {
	if client == nil {
		client = http.DefaultClient
	}
	if bpay.Load(ctx, db).Provider == bpay.ProviderQiosPay {
		inv, err := qiospay.CreateInvoice(ctx, client, qiospay.CreateReq{
			OrderID: orderID, Amount: amount, Description: itemName,
			Metadata: map[string]any{"source": "bookinaja_pay"},
		})
		if err != nil {
			return QRISCharge{}, err
		}
		if inv.QRISContent == "" {
			return QRISCharge{}, errors.New("QRIS belum bisa dibuat, coba metode lain")
		}
		return QRISCharge{QRString: inv.QRISContent, QRURL: inv.QRImageURL, ExpiryTime: inv.ExpiresAt,
			PayAmount: inv.TotalAmount, UniqueCode: inv.UniqueCode}, nil
	}
	c := platformmidtrans.Resolve(ctx, db)
	qr, url, exp, err := createQRISCharge(ctx, client, c.ServerKey, c.Environment, orderID, amount, itemName)
	if err != nil {
		return QRISCharge{}, err
	}
	// Midtrans kirim "YYYY-MM-DD HH:MM:SS" (WIB, tanpa zona) → RFC3339 agar
	// klien di zona lain tak salah hitung mundur.
	return QRISCharge{QRString: qr, QRURL: url, ExpiryTime: normalizeMidtransTime(exp)}, nil
}
