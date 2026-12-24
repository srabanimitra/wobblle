const { Pool } = require("pg");
const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is not set"); process.exit(1); }
const ssl = /sslmode=require/.test(url) || process.env.PGSSL === "true" ? { rejectUnauthorized: false } : false;
const pool = new Pool({ connectionString: url, ssl, max: 10 });

async function init() {
  await pool.query(`
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    pass_hash TEXT NOT NULL,
    alias TEXT NOT NULL,
    avatar TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'active',
    verified BOOLEAN NOT NULL DEFAULT false,
    verify_hash TEXT,
    reset_hash TEXT,
    reset_expires BIGINT,
    created_at BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS posts (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    avatar TEXT NOT NULL,
    mood TEXT NOT NULL,
    body TEXT NOT NULL,
    meme_color TEXT,
    hidden BOOLEAN NOT NULL DEFAULT false,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id);
  CREATE TABLE IF NOT EXISTS tags (
    post_id INT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    PRIMARY KEY (post_id, tag)
  );
  CREATE INDEX IF NOT EXISTS idx_tags_tag ON tags(tag);
  CREATE TABLE IF NOT EXISTS reactions (
    post_id INT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    PRIMARY KEY (post_id, user_id, emoji)
  );
  CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY,
    post_id INT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    reporter_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    resolved BOOLEAN NOT NULL DEFAULT false,
    created_at BIGINT NOT NULL,
    UNIQUE (post_id, reporter_id)
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS gif_url TEXT;
  CREATE TABLE IF NOT EXISTS chats (
    id SERIAL PRIMARY KEY,
    post_id INT REFERENCES posts(id) ON DELETE SET NULL,
    requester_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    requester_read INT NOT NULL DEFAULT 0,
    owner_read INT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    last_at BIGINT NOT NULL,
    UNIQUE (requester_id, owner_id)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id SERIAL PRIMARY KEY,
    chat_id INT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    sender_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_msg_chat ON messages(chat_id, id);
  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (blocker_id, blocked_id)
  );
  CREATE TABLE IF NOT EXISTS games (
    id SERIAL PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    type TEXT NOT NULL,
    host_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    guest_id INT REFERENCES users(id) ON DELETE SET NULL,
    listed BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'waiting',
    state TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS wyr_votes (
    question INT NOT NULL,
    voter TEXT NOT NULL,
    choice SMALLINT NOT NULL,
    PRIMARY KEY (question, voter)
  );
  CREATE TABLE IF NOT EXISTS chat_reports (
    id SERIAL PRIMARY KEY,
    chat_id INT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    reporter_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    resolved BOOLEAN NOT NULL DEFAULT false,
    created_at BIGINT NOT NULL,
    UNIQUE (chat_id, reporter_id)
  );
  `);
}
module.exports = { pool, init };