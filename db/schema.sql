CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS advertiser_requests (
 id BIGSERIAL PRIMARY KEY,
 idempotency_key UUID UNIQUE,
 request_hash CHAR(64),
 business_name VARCHAR(120) NOT NULL,
 contact_name VARCHAR(120) NOT NULL,
 email VARCHAR(254) NOT NULL,
 website_url VARCHAR(500) NOT NULL,
 message VARCHAR(1500) NOT NULL DEFAULT '',
 x INTEGER NOT NULL CHECK(x>=0 AND x<1000),
 y INTEGER NOT NULL CHECK(y>=0 AND y<1000),
 width INTEGER NOT NULL CHECK(width>0 AND width<=1000),
 height INTEGER NOT NULL CHECK(height>0 AND height<=1000),
 status VARCHAR(24) NOT NULL DEFAULT 'pending_review',
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(x+width<=1000),
 CHECK(y+height<=1000)
);

-- Safe additive migration for databases created by earlier app versions.
ALTER TABLE advertiser_requests ADD COLUMN IF NOT EXISTS idempotency_key UUID;
ALTER TABLE advertiser_requests ADD COLUMN IF NOT EXISTS request_hash CHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS advertiser_requests_idempotency_key_uidx
 ON advertiser_requests(idempotency_key);
CREATE INDEX IF NOT EXISTS advertiser_requests_status_idx
 ON advertiser_requests(status);

CREATE TABLE IF NOT EXISTS published_ads (
 id BIGSERIAL PRIMARY KEY,
 request_id BIGINT NOT NULL UNIQUE REFERENCES advertiser_requests(id) ON DELETE CASCADE,
 business_name VARCHAR(120) NOT NULL,
 image_url VARCHAR(800) NOT NULL,
 target_url VARCHAR(500) NOT NULL,
 alt_text VARCHAR(180) NOT NULL,
 x INTEGER NOT NULL CHECK(x>=0 AND x<1000),
 y INTEGER NOT NULL CHECK(y>=0 AND y<1000),
 width INTEGER NOT NULL CHECK(width>0 AND width<=1000),
 height INTEGER NOT NULL CHECK(height>0 AND height<=1000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(x+width<=1000),
 CHECK(y+height<=1000),
 CONSTRAINT published_ads_no_overlap EXCLUDE USING gist (
   int4range(x,x+width,'[)') WITH &&,
   int4range(y,y+height,'[)') WITH &&
 )
);
