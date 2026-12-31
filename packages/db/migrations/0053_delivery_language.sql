-- Workers cannot see a browser. Keep only the resolved supported language, never
-- the raw browser header. An explicit profile preference always takes precedence.
ALTER TABLE users ADD COLUMN browser_language text
    CHECK (browser_language IN ('en', 'ru', 'zh-CN'));

-- Existing jobs and artifacts predate localization. Their headers were Russian.
ALTER TABLE export_runs ADD COLUMN language text NOT NULL DEFAULT 'ru'
    CHECK (language IN ('en', 'ru', 'zh-CN'));
