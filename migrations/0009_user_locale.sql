ALTER TABLE user_settings
ADD COLUMN locale TEXT NOT NULL DEFAULT 'fa' CHECK(locale IN ('fa','en'));
