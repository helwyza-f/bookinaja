-- Fungsi reset tenant demo (/demos). Dipanggil job harian backend
-- (internal/demoreset) lewat SELECT demo_reset_all(). Aman dijalankan ulang.
--
-- Tiap tenant is_demo:
--   1. Hapus transaksi pengunjung (booking, order, stok, loyalti).
--   2. Pastikan tetap tayang, tak masuk Jelajah, langganan aktif.
--   3. Isi ulang booking contoh 7 hari ke belakang (selesai/lunas) dan
--      7 hari ke depan (terkonfirmasi, DP), relatif ke hari ini.
-- Pelanggan contoh (nomor 62899…) dibuat sekali dan dipakai ulang.

CREATE OR REPLACE FUNCTION demo_reset_tenant(p_tenant uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  tz text;
  names text[] := ARRAY['Rafi Pratama','Maya Lestari','Dimas Saputra','Nadia Putri',
    'Andi Wijaya','Sinta Maharani','Bayu Nugroho','Citra Ayu','Fajar Ramadhan','Laras Wulandari'];
  cust uuid[] := '{}';
  cid uuid;
  i int;
  r record;
  ridx int := 0;
  d int;
  h int;
  hours int[];
  dur_min int;
  st timestamptz;
  total bigint;
  bid uuid;
  t_idx int;
BEGIN
  SELECT COALESCE(NULLIF(timezone,''),'Asia/Jakarta') INTO tz FROM tenants WHERE id = p_tenant;
  t_idx := abs(hashtext(p_tenant::text)) % 9000;

  -- 1. bersihkan transaksi
  DELETE FROM loyalty_ledger WHERE tenant_id = p_tenant;
  DELETE FROM loyalty_cards WHERE tenant_id = p_tenant;
  DELETE FROM stock_movements WHERE tenant_id = p_tenant;
  DELETE FROM fnb_orders WHERE tenant_id = p_tenant;
  DELETE FROM sales_orders WHERE tenant_id = p_tenant;
  DELETE FROM bookings WHERE tenant_id = p_tenant;

  -- 2. status tenant demo
  UPDATE tenants SET is_published = true, discover_listed = false,
    plan = 'pro', subscription_status = 'active', subscription_current_period_end = NULL
  WHERE id = p_tenant;

  -- pelanggan contoh
  FOR i IN 1..array_length(names,1) LOOP
    INSERT INTO customers (tenant_id, name, phone, account_status, registration_source)
    VALUES (p_tenant, names[i], '62899' || lpad(t_idx::text,4,'0') || lpad(i::text,3,'0'), 'verified', 'demo')
    ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO cid;
    cust := cust || cid;
  END LOOP;

  -- 3. booking contoh
  FOR r IN
    SELECT res.id AS resource_id, ri.id AS item_id, ri.price, ri.price_unit,
           COALESCE(NULLIF(ri.unit_duration,0),60) AS unit_duration
    FROM resources res
    JOIN LATERAL (
      SELECT * FROM resource_items x
      WHERE x.resource_id = res.id AND x.item_type IN ('main','main_option')
      ORDER BY x.is_default DESC, x.sort_order, x.price LIMIT 1
    ) ri ON true
    WHERE res.tenant_id = p_tenant
    ORDER BY res.name
  LOOP
    ridx := ridx + 1;
    -- Paket default per hari/minggu/bulan/tahun (sewa apartemen/kos): jangan
    -- isi booking jam-an, supaya kalender kosong untuk demo sewa panjang.
    CONTINUE WHEN r.price_unit IN ('day','week','month','year');
    dur_min := CASE WHEN r.price_unit = 'hour' THEN 120 ELSE r.unit_duration END;
    FOR d IN -6..6 LOOP
      hours := CASE (ridx + d + 20) % 3
        WHEN 0 THEN ARRAY[10,14,19]
        WHEN 1 THEN ARRAY[13,18]
        ELSE ARRAY[11,16,20] END;
      FOREACH h IN ARRAY hours LOOP
        -- sisakan slot kosong supaya jadwal terlihat realistis
        CONTINUE WHEN (ridx * 7 + d * 3 + h) % 4 = 0;
        st := ((date_trunc('day', now() AT TIME ZONE tz) + make_interval(days => d, hours => h)) AT TIME ZONE tz);
        total := CASE WHEN r.price_unit = 'hour' THEN r.price * (dur_min / 60) ELSE r.price END;
        bid := NULL;
        cid := cust[1 + ((ridx * 3 + d * 5 + h) % array_length(cust,1) + array_length(cust,1)) % array_length(cust,1)];
        INSERT INTO bookings (tenant_id, customer_id, resource_id, start_time, end_time, status,
          grand_total, base_subtotal, deposit_amount, paid_amount, balance_due, payment_status,
          payment_method, payment_mode, created_at, completed_at, settled_at, last_status_changed_at)
        VALUES (p_tenant, cid, r.resource_id, st, st + make_interval(mins => dur_min),
          CASE WHEN st + make_interval(mins => dur_min) < now() THEN 'completed' ELSE 'confirmed' END,
          total, total, total / 2,
          CASE WHEN st + make_interval(mins => dur_min) < now() THEN total ELSE total / 2 END,
          CASE WHEN st + make_interval(mins => dur_min) < now() THEN 0 ELSE total - total / 2 END,
          CASE WHEN st + make_interval(mins => dur_min) < now() THEN 'settled' ELSE 'partial_paid' END,
          CASE (h % 3) WHEN 0 THEN 'qris' WHEN 1 THEN 'cash' ELSE 'transfer' END,
          'partial', st - interval '2 days',
          CASE WHEN st + make_interval(mins => dur_min) < now() THEN st + make_interval(mins => dur_min) END,
          CASE WHEN st + make_interval(mins => dur_min) < now() THEN st + make_interval(mins => dur_min) END,
          st - interval '2 days')
        ON CONFLICT DO NOTHING
        RETURNING id INTO bid;
        -- slot bentrok (mis. item tarif harian) → lewati
        CONTINUE WHEN bid IS NULL;
        INSERT INTO booking_options (booking_id, resource_item_id, quantity, base_quantity, price_at_booking)
        VALUES (bid, r.item_id,
          CASE WHEN r.price_unit = 'hour' THEN dur_min / 60 ELSE 1 END,
          CASE WHEN r.price_unit = 'hour' THEN dur_min / 60 ELSE 1 END,
          r.price);
      END LOOP;
    END LOOP;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION demo_reset_all() RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
  t uuid;
  n int := 0;
BEGIN
  FOR t IN SELECT id FROM tenants WHERE is_demo LOOP
    PERFORM demo_reset_tenant(t);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
