CREATE TABLE subscriptions (
  endpoint     TEXT PRIMARY KEY,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  time         TEXT NOT NULL,     -- local wall time, "HH:MM"
  days         TEXT NOT NULL,     -- JSON array of weekdays, 0 = Sunday
  tz           TEXT NOT NULL,     -- IANA time zone, e.g. "America/Toronto"
  lang         TEXT NOT NULL,
  next_send_at INTEGER NOT NULL,  -- UTC epoch ms of the next reminder
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE INDEX idx_subscriptions_next_send_at ON subscriptions (next_send_at);
