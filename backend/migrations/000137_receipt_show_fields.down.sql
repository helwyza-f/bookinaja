ALTER TABLE tenants
    DROP COLUMN IF EXISTS receipt_show_title,
    DROP COLUMN IF EXISTS receipt_show_subtitle,
    DROP COLUMN IF EXISTS receipt_show_address,
    DROP COLUMN IF EXISTS receipt_show_footer;
