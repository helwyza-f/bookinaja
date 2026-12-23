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
  mode text;
  open_h int;
  oid uuid;
  ototal bigint;
  nitems int;
  j int;
  q int;
  it record;
BEGIN
  SELECT COALESCE(NULLIF(timezone,''),'Asia/Jakarta'),
         COALESCE(NULLIF(booking_form_config->>'app_mode',''),'booking_pos'),
         COALESCE(NULLIF(split_part(open_time, ':', 1), '')::int, 9)
    INTO tz, mode, open_h FROM tenants WHERE id = p_tenant;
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
    INSERT INTO customers (tenant_id, name, phone, account_status, account_stage, registration_source)
    VALUES (p_tenant, names[i], '62899' || lpad(t_idx::text,4,'0') || lpad(i::text,3,'0'), 'verified', 'provisioned', 'demo')
    ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name,
      account_stage = COALESCE(customers.account_stage, EXCLUDED.account_stage)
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
    -- Paket default per minggu/bulan/tahun (sewa apartemen/kos): kosongkan,
    -- supaya sewa panjang bisa langsung dicoba tanpa bentrok.
    CONTINUE WHEN r.price_unit IN ('week','month','year');
    dur_min := CASE WHEN r.price_unit = 'hour' THEN 120
                    WHEN r.price_unit = 'day' THEN 1440 ELSE r.unit_duration END;
    FOR d IN -6..6 LOOP
      -- Paket harian: satu sewa sehari penuh mulai jam buka, hari berselang.
      IF r.price_unit = 'day' THEN
        CONTINUE WHEN (ridx + d + 20) % 2 = 0;
        hours := ARRAY[open_h];
      ELSE
      hours := CASE (ridx + d + 20) % 3
        WHEN 0 THEN ARRAY[10,14,19]
        WHEN 1 THEN ARRAY[13,18]
        ELSE ARRAY[11,16,20] END;
      END IF;
      FOREACH h IN ARRAY hours LOOP
        -- sisakan slot kosong supaya jadwal terlihat realistis
        CONTINUE WHEN r.price_unit <> 'day' AND (ridx * 7 + d * 3 + h) % 4 = 0;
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

  -- 4. penjualan kasir contoh (mode kasir saja): 7 hari ke belakang s/d
  --    jam sekarang, lunas. Stok menu dipulihkan supaya kasir siap dipakai.
  IF mode = 'pos_only' AND EXISTS (SELECT 1 FROM fnb_items WHERE tenant_id = p_tenant AND is_sellable AND kind <> 'ingredient') THEN
    UPDATE fnb_items SET stock_qty = GREATEST(stock_qty, 30)
    WHERE tenant_id = p_tenant AND track_stock AND kind <> 'ingredient';
    FOR d IN -6..0 LOOP
      FOR h IN 7..21 LOOP
        FOR q IN 1..(1 + (abs(hashtext(p_tenant::text || d || h)) % 2)) LOOP
          st := ((date_trunc('day', now() AT TIME ZONE tz) + make_interval(days => d, hours => h, mins => (q * 23 + h * 7) % 60)) AT TIME ZONE tz);
          CONTINUE WHEN st > now();
          CONTINUE WHEN (h * 5 + d * 3 + q) % 4 = 0;
          cid := cust[1 + (abs(h * 7 + d * 3 + q) % array_length(cust,1))];
          INSERT INTO sales_orders (tenant_id, customer_id, order_number, status, subtotal, base_subtotal,
            grand_total, paid_amount, balance_due, payment_status, payment_method, channel, order_kind,
            fulfillment_status, completed_at, created_at, updated_at)
          VALUES (p_tenant, CASE WHEN q = 1 THEN cid END,
            'SO-' || to_char(st AT TIME ZONE tz, 'YYYYMMDD') || '-' || upper(substr(md5(random()::text), 1, 6)),
            'completed', 0, 0, 0, 0, 0, 'settled',
            CASE ((h + q) % 3) WHEN 0 THEN 'qris' WHEN 1 THEN 'cash' ELSE 'transfer' END,
            'kasir', 'menu', 'placed', st + interval '5 minutes', st, st + interval '5 minutes')
          RETURNING id INTO oid;
          ototal := 0;
          nitems := 1 + (abs(hashtext(oid::text)) % 3);
          j := 0;
          FOR it IN
            SELECT id, name, price FROM fnb_items
            WHERE tenant_id = p_tenant AND is_sellable AND kind <> 'ingredient'
            ORDER BY md5(id::text || oid::text) LIMIT nitems
          LOOP
            j := j + 1;
            INSERT INTO sales_order_items (sales_order_id, item_name, item_type, quantity, unit_price, subtotal, fnb_item_id, created_at, updated_at)
            VALUES (oid, it.name, 'fnb', 1 + (j % 2), it.price, it.price * (1 + (j % 2)), it.id, st, st);
            ototal := ototal + it.price * (1 + (j % 2));
          END LOOP;
          UPDATE sales_orders SET subtotal = ototal, base_subtotal = ototal, grand_total = ototal, paid_amount = ototal
          WHERE id = oid;
        END LOOP;
      END LOOP;
    END LOOP;
  END IF;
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
