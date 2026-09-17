ALTER TABLE resources
    DROP CONSTRAINT IF EXISTS resources_operating_mode_check;

ALTER TABLE resources
    ADD CONSTRAINT resources_operating_mode_check
    CHECK (operating_mode IN ('timed', 'direct_sale', 'hybrid'));
