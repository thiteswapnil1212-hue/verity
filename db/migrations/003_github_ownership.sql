ALTER TABLE users ADD COLUMN IF NOT EXISTS github_verification_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_verified_username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_verified_at TIMESTAMPTZ;
