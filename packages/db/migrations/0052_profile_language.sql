-- Leave existing and newly provisioned accounts on browser detection.
ALTER TABLE users ADD COLUMN interface_language text NOT NULL DEFAULT 'auto'
    CHECK (interface_language IN ('auto', 'ru', 'en', 'zh-CN'));
