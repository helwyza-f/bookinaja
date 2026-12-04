package inventory

import (
	"time"

	"github.com/google/uuid"
)

// Settings = setelan modul inventory per-tenant (opt-in). Kolom di tabel tenants.
type Settings struct {
	Enabled        bool `db:"inventory_enabled" json:"inventory_enabled"`
	AllowNegative  bool `db:"inventory_allow_negative" json:"inventory_allow_negative"`
	AutoOutOfStock bool `db:"inventory_auto_out_of_stock" json:"inventory_auto_out_of_stock"`
}

// UpdateSettingsReq = payload PUT /inventory/settings.
type UpdateSettingsReq struct {
	Enabled        *bool `json:"inventory_enabled"`
	AllowNegative  *bool `json:"inventory_allow_negative"`
	AutoOutOfStock *bool `json:"inventory_auto_out_of_stock"`
}

// Item = baris katalog dengan info stok untuk layar Inventory (subset fnb_items).
type Item struct {
	ID                uuid.UUID `db:"id" json:"id"`
	Name              string    `db:"name" json:"name"`
	Category          string    `db:"category" json:"category"`
	Kind              string    `db:"kind" json:"kind"`
	SKU               *string   `db:"sku" json:"sku,omitempty"`
	Unit              string    `db:"unit" json:"unit"`
	TrackStock        bool      `db:"track_stock" json:"track_stock"`
	StockQty          float64   `db:"stock_qty" json:"stock_qty"`
	LowStockThreshold *float64  `db:"low_stock_threshold" json:"low_stock_threshold,omitempty"`
	CostPrice         float64   `db:"cost_price" json:"cost_price"`
	// Harga jual & dijual-tidaknya (hanya diisi ListItems) — utk untung per menu.
	Price      float64 `db:"price" json:"price"`
	IsSellable bool    `db:"is_sellable" json:"is_sellable"`
	// Satuan beli yg diingat (mis. "kg" ×1000). Kosong = belum pernah dipilih.
	PurchaseUnit   string  `db:"purchase_unit" json:"purchase_unit"`
	PurchaseFactor float64 `db:"purchase_factor" json:"purchase_factor"`
	IsAvailable    bool    `db:"is_available" json:"is_available"`
	// Pernah ada mutasi stok (restock/jual/opname). false = baru dilacak, belum diisi.
	HasMovements bool `db:"has_movements" json:"has_movements"`
	// Status turunan: 'ok' | 'low' | 'out' (dihitung di query).
	Status string `db:"status" json:"status"`
}

// Movement = satu baris ledger mutasi stok.
type Movement struct {
	ID       uuid.UUID  `db:"id" json:"id"`
	TenantID uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	ItemID   uuid.UUID  `db:"item_id" json:"item_id"`
	Delta    float64    `db:"delta" json:"delta"`
	Reason   string     `db:"reason" json:"reason"`
	RefType  *string    `db:"ref_type" json:"ref_type,omitempty"`
	RefID    *uuid.UUID `db:"ref_id" json:"ref_id,omitempty"`
	UnitCost *float64   `db:"unit_cost" json:"unit_cost,omitempty"`
	Note     string     `db:"note" json:"note"`
	// ActorUserID hanya untuk INSERT (nama di-resolve dari tabel users).
	ActorUserID *uuid.UUID `db:"-" json:"-"`
	ActorName   string     `db:"actor_name" json:"actor_name"`
	CreatedAt   time.Time  `db:"created_at" json:"created_at"`
	// BalanceAfter = stok sesudah mutasi ini (dihitung server dari stok kini −
	// mutasi yg lebih baru) — benar walau dipaginasi/difilter. Hanya diisi
	// oleh ItemMovements.
	BalanceAfter float64 `db:"balance_after" json:"balance_after"`
}

// SetActor menandai pelaku mutasi (nil aman untuk aksi sistem).
func (m *Movement) SetActor(id *uuid.UUID) { m.ActorUserID = id }

// Reason mutasi stok yang valid.
const (
	ReasonRestock      = "restock"
	ReasonSale         = "sale"
	ReasonVoidReturn   = "void_return"
	ReasonOpnameAdjust = "opname_adjust"
	ReasonWaste        = "waste"
	ReasonManual       = "manual"
)

// AdjustReq = payload POST /inventory/movements (restock/waste/manual).
type AdjustReq struct {
	ItemID   string  `json:"item_id" binding:"required"`
	Delta    float64 `json:"delta"`                     // + masuk / - keluar; wajib != 0
	Reason   string  `json:"reason" binding:"required"` // restock|waste|manual
	UnitCost float64 `json:"unit_cost"`                 // untuk restock (opsional)
	Note     string  `json:"note"`
	// Opsional: ingat satuan beli yg dipakai (restock berikutnya default ke sini).
	PurchaseUnit   string  `json:"purchase_unit"`
	PurchaseFactor float64 `json:"purchase_factor"`
	// Opsional (restock): catat juga sebagai pembelian di Pengeluaran
	// (kategori "Pembelian stok", tak mengurangi laba — sudah via HPP).
	Purchase *PurchaseReq `json:"purchase"`
}

// PurchaseReq = detail pembelian yg menyertai restock.
type PurchaseReq struct {
	Record        bool   `json:"record"`
	Amount        int64  `json:"amount"` // total dibayar; 0 = delta × unit_cost
	Vendor        string `json:"vendor"`
	PaymentMethod string `json:"payment_method"` // Cash|Transfer|QRIS|Belum dibayar
	ReceiptURL    string `json:"receipt_url"`
}

// OpnameSession = satu sesi stock opname.
type OpnameSession struct {
	ID            uuid.UUID  `db:"id" json:"id"`
	TenantID      uuid.UUID  `db:"tenant_id" json:"tenant_id"`
	Status        string     `db:"status" json:"status"`
	StartedBy     *uuid.UUID `db:"started_by" json:"started_by,omitempty"`
	StartedByName string     `db:"started_by_name" json:"started_by_name"`
	StartedAt     time.Time  `db:"started_at" json:"started_at"`
	ClosedBy      *uuid.UUID `db:"closed_by" json:"closed_by,omitempty"`
	ClosedByName  string     `db:"closed_by_name" json:"closed_by_name"`
	ClosedAt      *time.Time `db:"closed_at" json:"closed_at,omitempty"`
	Note          string     `db:"note" json:"note"`
}

// OpnameLine = baris hitungan fisik satu item dalam sesi opname.
type OpnameLine struct {
	ID        uuid.UUID `db:"id" json:"id"`
	SessionID uuid.UUID `db:"session_id" json:"session_id"`
	ItemID    uuid.UUID `db:"item_id" json:"item_id"`
	ItemName  string    `db:"item_name" json:"item_name"`
	Unit      string    `db:"unit" json:"unit"`
	// Satuan beli yg diingat item ini (utk input hitungan, mis. "kg" ×1000).
	PurchaseUnit   string   `db:"purchase_unit" json:"purchase_unit"`
	PurchaseFactor float64  `db:"purchase_factor" json:"purchase_factor"`
	SystemQty      float64  `db:"system_qty" json:"system_qty"`
	CountedQty     *float64 `db:"counted_qty" json:"counted_qty,omitempty"`
	Variance       *float64 `db:"variance" json:"variance,omitempty"`
	Note           string   `db:"note" json:"note"`
}

// OpnameView = sesi + baris untuk GET /inventory/opname/current.
type OpnameView struct {
	Session OpnameSession `json:"session"`
	Lines   []OpnameLine  `json:"lines"`
}

// SetTrackingReq = nyalakan/matikan pelacakan stok + konfigurasi ringkas item,
// dari layar Inventory (tanpa buka editor Menu).
type SetTrackingReq struct {
	TrackStock        bool     `json:"track_stock"`
	Unit              string   `json:"unit"`
	LowStockThreshold *float64 `json:"low_stock_threshold"`
	// CostPrice opsional: koreksi harga beli (HPP) per satuan. nil = tak diubah.
	// HPP penjualan lampau aman — ledger menyimpan unit_cost per mutasi.
	CostPrice *float64 `json:"cost_price"`
}

// OpnameLineReq = upsert satu baris hitungan fisik.
type OpnameLineReq struct {
	ItemID     string   `json:"item_id" binding:"required"`
	CountedQty *float64 `json:"counted_qty" binding:"required"`
	Note       string   `json:"note"`
	// Opsional: ingat satuan beli yg dipakai saat menghitung.
	PurchaseUnit   string  `json:"purchase_unit"`
	PurchaseFactor float64 `json:"purchase_factor"`
}

// ---------- Fase 2: Resep / Bahan Baku (BOM) ----------

const KindIngredient = "ingredient"

// Recipe = resep satu item jual (memotong bahan baku saat terjual).
type Recipe struct {
	ID       uuid.UUID    `db:"id" json:"id"`
	ItemID   uuid.UUID    `db:"item_id" json:"item_id"`
	IsActive bool         `db:"is_active" json:"is_active"`
	YieldQty float64      `db:"yield_qty" json:"yield_qty"`
	Note     string       `db:"note" json:"note"`
	Lines    []RecipeLine `json:"lines"`
	// Portions = stok efektif = "cukup untuk N porsi" (min bahan). -1 = tak terbatas.
	Portions float64 `db:"-" json:"portions"`
	// HPPPerPortion = Σ qty_base × cost bahan (per porsi).
	HPPPerPortion float64 `db:"-" json:"hpp_per_portion"`
	// ItemPrice = harga jual menu (untuk estimasi margin di editor).
	ItemPrice int `db:"-" json:"item_price"`
	// BottleneckName = bahan yang membatasi jumlah porsi (paling cepat habis).
	BottleneckName string `db:"-" json:"bottleneck_name"`
}

// RecipeLine = satu bahan dalam resep + info bahan untuk tampilan.
type RecipeLine struct {
	ID             uuid.UUID `db:"id" json:"id"`
	RecipeID       uuid.UUID `db:"recipe_id" json:"recipe_id"`
	IngredientID   uuid.UUID `db:"ingredient_id" json:"ingredient_id"`
	Qty            float64   `db:"qty" json:"qty"`
	Unit           string    `db:"unit" json:"unit"`
	Note           string    `db:"note" json:"note"`
	IngredientName string    `db:"ingredient_name" json:"ingredient_name"`
	IngredientUnit string    `db:"ingredient_unit" json:"ingredient_unit"`
	StockQty       float64   `db:"stock_qty" json:"stock_qty"`
	CostPrice      float64   `db:"cost_price" json:"cost_price"`
}

// UpsertRecipeReq = payload PUT /admin/inventory/items/:id/recipe.
type UpsertRecipeReq struct {
	IsActive *bool           `json:"is_active"`
	YieldQty *float64        `json:"yield_qty"`
	Note     string          `json:"note"`
	Lines    []RecipeLineReq `json:"lines"`
}

// RecipeLineReq = satu baris bahan pada payload upsert.
type RecipeLineReq struct {
	IngredientID string  `json:"ingredient_id" binding:"required"`
	Qty          float64 `json:"qty" binding:"required"`
	Unit         string  `json:"unit"`
	Note         string  `json:"note"`
}

// RecipeMenu = ringkasan menu ber-resep untuk layar Stok (nama + porsi + HPP).
type RecipeMenu struct {
	ItemID         uuid.UUID `json:"item_id"`
	Name           string    `json:"name"`
	Category       string    `json:"category"`
	Portions       float64   `json:"portions"`
	HPPPerPortion  float64   `json:"hpp_per_portion"`
	LineCount      int       `json:"line_count"`
	BottleneckName string    `json:"bottleneck_name"`
	ItemPrice      int       `json:"item_price"` // harga jual (untuk margin)
	// Bahan yang dipakai resep ini — utk "Dipakai di menu …" di detail bahan.
	IngredientIDs []uuid.UUID `json:"ingredient_ids"`
}

// CreateIngredientReq = buat bahan baku baru (fnb_item is_sellable=false).
type CreateIngredientReq struct {
	Name              string   `json:"name" binding:"required"`
	Unit              string   `json:"unit"`
	InitialQty        float64  `json:"initial_qty"`
	CostPrice         float64  `json:"cost_price"`
	LowStockThreshold *float64 `json:"low_stock_threshold"`
	PurchaseUnit      string   `json:"purchase_unit"`
	PurchaseFactor    float64  `json:"purchase_factor"`
}

// UpdateIngredientReq = ubah konfigurasi bahan baku yang sudah ada.
// Semua field opsional (partial update): hanya yang non-nil yang diterapkan.
// Ganti satuan LINTAS-keluarga (mis. pcs → g) ditolak bila bahan sudah punya
// mutasi stok atau sudah dipakai di resep aktif — sebab stok tersimpan dalam
// satuan dasar keluarga lama, menafsir ulang jadi keluarga baru itu keliru.
type UpdateIngredientReq struct {
	Name              *string  `json:"name"`
	Unit              *string  `json:"unit"`
	CostPrice         *float64 `json:"cost_price"`
	LowStockThreshold *float64 `json:"low_stock_threshold"`
	// ClearThreshold=true → set ambang ke NULL (hapus pengingat stok menipis).
	ClearThreshold bool     `json:"clear_threshold"`
	PurchaseUnit   *string  `json:"purchase_unit"`
	PurchaseFactor *float64 `json:"purchase_factor"`
}
