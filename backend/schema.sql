-- Schema SQL pronto para PostgreSQL em produção (Render, Railway, Neon, Supabase)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(120),
  password_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS player_saves (
  username VARCHAR(32) PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE,
  saint_id VARCHAR(24) NOT NULL DEFAULT 'pegasus',
  level INTEGER NOT NULL DEFAULT 1,
  stars INTEGER NOT NULL DEFAULT 1,
  skill_cosmo INTEGER NOT NULL DEFAULT 1,
  skill_attack_speed INTEGER NOT NULL DEFAULT 1,
  skill_melee INTEGER NOT NULL DEFAULT 1,
  skill_shielding INTEGER NOT NULL DEFAULT 1,
  skill_dodge INTEGER NOT NULL DEFAULT 1,
  gold BIGINT NOT NULL DEFAULT 0,
  save_json JSONB NOT NULL,
  server_time BIGINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rank_level ON player_saves (level DESC, stars DESC);
CREATE INDEX IF NOT EXISTS idx_rank_cosmo ON player_saves (skill_cosmo DESC, level DESC);
CREATE INDEX IF NOT EXISTS idx_rank_atk_spd ON player_saves (skill_attack_speed DESC, level DESC);
CREATE INDEX IF NOT EXISTS idx_rank_melee ON player_saves (skill_melee DESC, level DESC);
CREATE INDEX IF NOT EXISTS idx_rank_shield ON player_saves (skill_shielding DESC, level DESC);
CREATE INDEX IF NOT EXISTS idx_rank_dodge ON player_saves (skill_dodge DESC, level DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  name VARCHAR(24) NOT NULL,
  text VARCHAR(140) NOT NULL,
  channel VARCHAR(16) NOT NULL DEFAULT 'general',
  ts BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_channel_ts ON chat_messages (channel, ts DESC);
