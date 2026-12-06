-- 006_rate_limits.sql: fixed-window request counters shared by every serverless instance
CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (key, window_start)
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);

-- Same as every other table (DEC-018): no access through Supabase's public Data API
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
