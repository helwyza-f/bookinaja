-- Isi ulang balance_after entri Bookinaja Pay (bpay_*): saldo berjalan per tenant
-- (kredit − debit net, hanya entri 'settled'), sama dgn rumus saldo di panel.
-- Sebelumnya terisi saldo gateway lama (tanpa bpay_*) → selalu = net entri itu.
UPDATE tenant_ledger_entries e SET balance_after = r.running
FROM (
    SELECT id, SUM(CASE WHEN status <> 'settled' THEN 0
                        WHEN direction = 'credit' THEN net_amount ELSE -net_amount END)
           OVER (PARTITION BY tenant_id ORDER BY created_at, id) AS running
    FROM tenant_ledger_entries
    WHERE source_type LIKE 'bpay_%'
) r
WHERE e.id = r.id AND e.balance_after IS DISTINCT FROM r.running;
