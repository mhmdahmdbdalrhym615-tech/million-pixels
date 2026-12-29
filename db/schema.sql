CREATE TABLE IF NOT EXISTS advertiser_requests (
  id BIGSERIAL PRIMARY KEY,
  business_name VARCHAR(120) NOT NULL,
  contact_name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL,
  website_url VARCHAR(500) NOT NULL,
  message VARCHAR(1500) NOT NULL DEFAULT '',
  x INTEGER NOT NULL CHECK (x >= 0 AND x < 1000),
  y INTEGER NOT NULL CHECK (y >= 0 AND y < 1000),
  width INTEGER NOT NULL CHECK (width > 0 AND width <= 1000),
  height INTEGER NOT NULL CHECK (height > 0 AND height <= 1000),
  status VARCHAR(24) NOT NULL DEFAULT 'pending_review',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (x + width <= 1000),
  CHECK (y + height <= 1000)
);
CREATE INDEX IF NOT EXISTS advertiser_requests_status_idx ON advertiser_requests(status);
