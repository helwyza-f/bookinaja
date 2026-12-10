-- Satu format nomor customer: digit saja, awalan lokal "0" (62xxx/+62xxx/8xxx → 0xxx).
-- Sebelumnya tersimpan campur (08… dari login, 628… dari input admin) sehingga
-- satu orang bisa punya 2 akun dan riwayat booking dari admin tak muncul saat
-- ia login. Harus sama dengan Go internal/platform/phonenum.Canonical.

CREATE OR REPLACE FUNCTION canonical_customer_phone(p text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p IS NULL OR btrim(p) = '' OR p ~ '[A-Za-z]' THEN p
    ELSE (
      SELECT CASE
        WHEN d LIKE '62%' AND length(d) > 9 THEN '0' || substr(d, 3)
        WHEN d LIKE '8%' THEN '0' || d
        ELSE d
      END
      FROM (SELECT regexp_replace(p, '[^0-9]', '', 'g') AS d) s
    )
  END
$$;

-- 1) Gabungkan akun dobel (nomor sama setelah dinormalkan). Pemenang: yang
--    pernah login, lalu yang sudah berformat kanonik, lalu yang tertua.
DO $$
DECLARE
  grp record;
  loser uuid;
  keeper uuid;
  tbl text;
  tables text[] := ARRAY[
    'booking_events','booking_payment_attempts','bookings','customer_favorites',
    'customer_tenant_names','fnb_orders','legacy_customer_point_ledger',
    'legacy_customer_tier_points','loyalty_cards','loyalty_ledger',
    'sales_order_payment_attempts','sales_orders','tenant_customer_memberships',
    'tenant_members','tenant_membership_ledger','tenant_membership_wallets',
    'tenant_promo_redemptions','tenant_reviews'];
BEGIN
  FOR grp IN
    SELECT canonical_customer_phone(phone) AS cp,
           array_agg(id ORDER BY (last_login_at IS NOT NULL) DESC,
                                 (phone = canonical_customer_phone(phone)) DESC,
                                 created_at ASC) AS ids
    FROM customers
    WHERE phone IS NOT NULL AND phone !~ '[A-Za-z]'
    GROUP BY 1
    HAVING count(*) > 1
  LOOP
    keeper := grp.ids[1];
    FOREACH loser IN ARRAY grp.ids[2:array_length(grp.ids, 1)] LOOP
      FOREACH tbl IN ARRAY tables LOOP
        IF to_regclass('public.' || tbl) IS NULL THEN CONTINUE; END IF;
        BEGIN
          EXECUTE format('UPDATE %I SET customer_id = $1 WHERE customer_id = $2', tbl) USING keeper, loser;
        EXCEPTION WHEN unique_violation THEN
          -- Baris yang sama sudah dimiliki pemenang (mis. keanggotaan/favorit): buang duplikatnya.
          EXECUTE format('DELETE FROM %I WHERE customer_id = $1', tbl) USING loser;
        END;
      END LOOP;
      UPDATE customers k SET
        total_visits = COALESCE(k.total_visits, 0) + COALESCE(l.total_visits, 0),
        total_spent  = COALESCE(k.total_spent, 0) + COALESCE(l.total_spent, 0),
        updated_at = NOW()
      FROM customers l WHERE k.id = keeper AND l.id = loser;
      DELETE FROM customers WHERE id = loser;
    END LOOP;
  END LOOP;
END $$;

-- 2) Seragamkan format yang tersisa.
UPDATE customers SET phone = canonical_customer_phone(phone), updated_at = NOW()
WHERE phone IS DISTINCT FROM canonical_customer_phone(phone);

-- 3) Jaga ke depan: semua jalur tulis (booking admin, login, self-order, impor).
CREATE OR REPLACE FUNCTION customers_canonical_phone_trg() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.phone := canonical_customer_phone(NEW.phone);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_customers_canonical_phone ON customers;
CREATE TRIGGER trg_customers_canonical_phone
  BEFORE INSERT OR UPDATE OF phone ON customers
  FOR EACH ROW EXECUTE FUNCTION customers_canonical_phone_trg();
