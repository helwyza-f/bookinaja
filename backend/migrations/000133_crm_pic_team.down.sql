DROP TABLE IF EXISTS crm_lead_activities;
ALTER TABLE leads DROP COLUMN IF EXISTS first_contacted_at;
ALTER TABLE leads DROP COLUMN IF EXISTS owner_pic_id;
DROP TABLE IF EXISTS crm_pic_settings;
DROP TABLE IF EXISTS crm_pic_members;
