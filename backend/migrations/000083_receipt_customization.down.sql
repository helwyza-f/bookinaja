ALTER TABLE tenants
    DROP COLUMN IF EXISTS receipt_logo_url,
    DROP COLUMN IF EXISTS receipt_address,
    DROP COLUMN IF EXISTS receipt_paper_size,
    DROP COLUMN IF EXISTS receipt_header_align,
    DROP COLUMN IF EXISTS receipt_footer_align;
