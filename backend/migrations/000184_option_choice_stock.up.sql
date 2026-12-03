-- Efek stok per pilihan opsi (varian hibrida Fase 2): mis. Cup → potong 1 pcs
-- "cup 14oz". Dipotong bersama resep menu saat order selesai (ApplySaleTx).
CREATE TABLE IF NOT EXISTS option_choice_stock (
    choice_id     uuid NOT NULL REFERENCES option_choices(id) ON DELETE CASCADE,
    ingredient_id uuid NOT NULL REFERENCES fnb_items(id) ON DELETE CASCADE,
    qty           numeric(14,3) NOT NULL CHECK (qty > 0),
    unit          varchar(16) NOT NULL,
    PRIMARY KEY (choice_id, ingredient_id)
);
CREATE INDEX IF NOT EXISTS idx_option_choice_stock_ingredient ON option_choice_stock (ingredient_id);
