const path = require("path"), crypto = require("crypto");
const express = require("express"), helmet = require("helmet"), rateLimit = require("express-rate-limit"), bcrypt = require("bcryptjs");
const { pool, init } = require("./db");

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === "production";
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const RESEND_KEY = process.env.RESEND_API_KEY || "";
const MAIL_FROM = process.env.MAIL_FROM || "Wobble <onboarding@resend.dev>";
const BASE_URL = (process.env.BASE_URL || "").replace(/\/$/, "");
// Email verification is on whenever an email provider is configured (or REQUIRE_VERIFY=true).
const REQUIRE_VERIFY = process.env.REQUIRE_VERIFY ? process.env.REQUIRE_VERIFY === "true" : !!RESEND_KEY;
const HIDE_AFTER = parseInt(process.env.HIDE_AFTER_REPORTS) || 3;
const GIPHY_KEY = process.env.GIPHY_API_KEY || "";
// GIFs may only come from these hosts (also enforced by the Content-Security-Policy below)
const GIF_HOSTS = /^((media\d*|i)\.giphy\.com|media\.tenor\.com|c\.tenor\.com|i\.imgur\.com)$/;
function gifOk(u) { try { const x = new URL(u); return u.length <= 500 && x.protocol === "https:" && GIF_HOSTS.test(x.hostname); } catch { return false; } }

const MOODS = ["😄", "🥰", "😭", "😡", "😴", "🤪", "🥳", "🤔"];
const REACTS = ["😂", "❤️", "🥹", "🔥", "👏"];
const COLORS = ["#ff6fb5", "#4cc9f0", "#8b5cf6", "#f97316", "#16a34a"];
const AVS = ["🦊", "🐸", "🐙", "🦄", "🐼", "🐥", "🐳", "🦖", "🐝", "🍄", "🌵", "👾"];
const ADJ = ["Sleepy", "Giggly", "Cosmic", "Wobbly", "Sneaky", "Fluffy", "Zesty", "Dizzy", "Brave", "Cheeky"];
const NOUN = ["Taco", "Cloud", "Noodle", "Panda", "Pickle", "Comet", "Waffle", "Marshmallow", "Pixel", "Muffin"];

const pick = a => a[Math.floor(Math.random() * a.length)];
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const rnd = () => crypto.randomBytes(24).toString("hex");
const q = async (text, params = []) => (await pool.query(text, params)).rows;
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const DUMMY = bcrypt.hashSync("not-a-real-password", 11);
const emailOk = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

async function sendMail(to, subject, text) {
  if (!RESEND_KEY) { console.log(`\n[mail to ${to}] ${subject}\n${text}\n`); return; }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + RESEND_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, text }),
    });
    if (!r.ok) console.error("Mail failed:", r.status, await r.text());
  } catch (e) { console.error("Mail error:", e.message); }
}
const link = (req, qs) => (BASE_URL || `${req.protocol}://${req.get("host")}`) + "/?" + qs;

async function startSession(req, res, userId) {
  const raw = crypto.randomBytes(32).toString("hex");
  await q("INSERT INTO sessions (id,user_id,expires) VALUES ($1,$2,$3)", [sha(raw), userId, Date.now() + 30 * 864e5]);
  res.cookie("sid", raw, { httpOnly: true, sameSite: "lax", secure: PROD, maxAge: 30 * 864e5, path: "/" });
}
async function grantAdminIfOwner(user) {
  if (ADMIN_EMAIL && user.email === ADMIN_EMAIL && user.verified && user.role !== "admin") {
    await q("UPDATE users SET role='admin' WHERE id=$1", [user.id]);
    user.role = "admin";
  }
}
const me = u => u && { id: u.id, email: u.email, alias: u.alias, avatar: u.avatar, role: u.role, status: u.status };

const app = express();
app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", "data:", "https://*.giphy.com", "https://media.tenor.com", "https://c.tenor.com", "https://i.imgur.com"], connectSrc: ["'self'"],
    }
  }
}));
app.use(express.json({ limit: "10kb" }));
app.get("/healthz", h(async (_req, res) => { await q("SELECT 1"); res.send("ok"); }));

// Every /api request: CSRF guard + load logged-in user from the session cookie
app.use("/api", h(async (req, res, next) => {
  if (req.method !== "GET" && req.get("x-requested-with") !== "wobble") return res.status(403).json({ error: "Bad request" });
  req.user = null;
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || "");
  if (m) {
    const r = await q("SELECT u.id,u.email,u.alias,u.avatar,u.role,u.status,u.verified FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires>$2", [sha(m[1]), Date.now()]);
    if (r[0] && r[0].status !== "banned") req.user = r[0];
  }
  next();
}));
const needLogin = (req, res, next) => req.user ? next() : res.status(401).json({ error: "Please log in first 🔑" });
const needActive = (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: "Please log in first 🔑" });
  if (req.user.status !== "active") return res.status(403).json({ error: "Your account is muted 🤐" });
  if (!req.user.verified) return res.status(403).json({ error: "Please verify your email first 📧" });
  next();
};
const needAdmin = (req, res, next) => req.user && req.user.role === "admin" ? next() : res.status(403).json({ error: "Admins only" });

const mk = (limit, msg) => rateLimit({ windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false, message: { error: msg } });
const authLimit = mk(10, "Too many attempts. Try again in a minute 🐢");
const writeLimit = mk(5, "Slow down a little 🐢 (max 5 posts per minute)");
const reactLimit = mk(60, "Too many reactions 🔥");

// ---------- Auth ----------
app.post("/api/auth/register", authLimit, h(async (req, res) => {
  const b = req.body || {};
  const email = clean(b.email, 254).toLowerCase(), password = String(b.password || "");
  if (!emailOk(email)) return res.status(400).json({ error: "Enter a valid email" });
  if (password.length < 8 || password.length > 128) return res.status(400).json({ error: "Password must be 8–128 characters" });
  if (b.age16 !== true) return res.status(400).json({ error: "You must be 16 or older to join" });
  const alias = clean(b.alias, 24) || pick(ADJ) + pick(NOUN) + Math.floor(Math.random() * 90 + 10);
  const avatar = AVS.includes(b.avatar) ? b.avatar : pick(AVS);
  const hash = await bcrypt.hash(password, 11);
  const token = rnd();
  let user;
  try {
    [user] = await q("INSERT INTO users (email,pass_hash,alias,avatar,verified,verify_hash,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,email,alias,avatar,role,status,verified",
      [email, hash, alias, avatar, !REQUIRE_VERIFY, REQUIRE_VERIFY ? sha(token) : null, Date.now()]);
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ error: "Couldn’t sign up with that email" });
    throw e;
  }
  if (REQUIRE_VERIFY) {
    await sendMail(email, "Verify your Wobble account", `Welcome to Wobble!\n\nConfirm your email:\n${link(req, "verify=" + token)}\n`);
    return res.status(201).json({ needsVerify: true });
  }
  await grantAdminIfOwner(user);
  await startSession(req, res, user.id);
  res.status(201).json({ user: me(user) });
}));

app.post("/api/auth/verify", authLimit, h(async (req, res) => {
  const token = clean(req.body && req.body.token, 100);
  const [user] = token ? await q("UPDATE users SET verified=true, verify_hash=NULL WHERE verify_hash=$1 RETURNING id,email,alias,avatar,role,status,verified", [sha(token)]) : [];
  if (!user) return res.status(400).json({ error: "That link is invalid or already used" });
  await grantAdminIfOwner(user);
  await startSession(req, res, user.id);
  res.json({ user: me(user) });
}));

app.post("/api/auth/login", authLimit, h(async (req, res) => {
  const email = clean(req.body && req.body.email, 254).toLowerCase(), password = String((req.body && req.body.password) || "");
  const [user] = await q("SELECT * FROM users WHERE email=$1", [email]);
  const ok = await bcrypt.compare(password, user ? user.pass_hash : DUMMY);
  if (!user || !ok) return res.status(401).json({ error: "Wrong email or password" });
  if (user.status === "banned") return res.status(403).json({ error: "This account has been suspended" });
  if (!user.verified) return res.status(403).json({ error: "Please verify your email first 📧 (check your inbox)" });
  await grantAdminIfOwner(user);
  await startSession(req, res, user.id);
  res.json({ user: me(user) });
}));

app.post("/api/auth/logout", h(async (req, res) => {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || "");
  if (m) await q("DELETE FROM sessions WHERE id=$1", [sha(m[1])]);
  res.clearCookie("sid", { path: "/" });
  res.json({ ok: true });
}));

app.post("/api/auth/forgot", authLimit, h(async (req, res) => {
  const email = clean(req.body && req.body.email, 254).toLowerCase();
  const [user] = await q("SELECT id FROM users WHERE email=$1", [email]);
  if (user) {
    const token = rnd();
    await q("UPDATE users SET reset_hash=$1, reset_expires=$2 WHERE id=$3", [sha(token), Date.now() + 36e5, user.id]);
    await sendMail(email, "Reset your Wobble password", `Reset your password (valid for 1 hour):\n${link(req, "reset=" + token)}\n\nIf this wasn’t you, ignore this email.`);
  }
  res.json({ ok: true }); // same answer whether or not the email exists
}));

app.post("/api/auth/reset", authLimit, h(async (req, res) => {
  const token = clean(req.body && req.body.token, 100), password = String((req.body && req.body.password) || "");
  if (password.length < 8 || password.length > 128) return res.status(400).json({ error: "Password must be 8–128 characters" });
  const hash = await bcrypt.hash(password, 11);
  const [u] = token ? await q("UPDATE users SET pass_hash=$1, reset_hash=NULL, reset_expires=NULL WHERE reset_hash=$2 AND reset_expires>$3 RETURNING id", [hash, sha(token), Date.now()]) : [];
  if (!u) return res.status(400).json({ error: "That reset link is invalid or expired" });
  await q("DELETE FROM sessions WHERE user_id=$1", [u.id]);
  res.json({ ok: true });
}));

app.get("/api/me", h(async (req, res) => {
  const [a] = await q("SELECT value FROM settings WHERE key='announcement'");
  res.json({ user: me(req.user), gifSearch: !!GIPHY_KEY, announcement: a ? a.value : "", moods: MOODS, reacts: REACTS, avatars: AVS, colors: COLORS });
}));

// ---------- Posts ----------
async function hydrate(rows, user) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const tags = await q("SELECT post_id, tag FROM tags WHERE post_id = ANY($1)", [ids]);
  const counts = await q("SELECT post_id, emoji, COUNT(*)::int AS n FROM reactions WHERE post_id = ANY($1) GROUP BY post_id, emoji", [ids]);
  const mine = user ? await q("SELECT post_id, emoji FROM reactions WHERE post_id = ANY($1) AND user_id=$2", [ids, user.id]) : [];
  return rows.map(r => ({
    id: r.id, alias: r.alias, avatar: r.avatar, mood: r.mood, body: r.body, memeColor: r.meme_color, gifUrl: r.gif_url,
    createdAt: Number(r.created_at), hidden: r.hidden, own: !!user && user.id === r.user_id,
    tags: tags.filter(t => t.post_id === r.id).map(t => t.tag),
    reactions: Object.fromEntries(counts.filter(c => c.post_id === r.id).map(c => [c.emoji, c.n])),
    mine: mine.filter(m => m.post_id === r.id).map(m => m.emoji),
  }));
}

app.get("/api/posts", h(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 20, 50);
  const before = parseInt(req.query.before) || 2147483647;
  const tag = clean(req.query.tag, 30).toLowerCase();
  const rows = tag
    ? await q("SELECT * FROM posts p WHERE p.hidden=false AND p.id<$1 AND EXISTS (SELECT 1 FROM tags t WHERE t.post_id=p.id AND t.tag=$2) ORDER BY p.id DESC LIMIT $3", [before, tag, limit])
    : await q("SELECT * FROM posts WHERE hidden=false AND id<$1 ORDER BY id DESC LIMIT $2", [before, limit]);
  res.json({ posts: await hydrate(rows, req.user), hasMore: rows.length === limit });
}));

app.get("/api/tags", h(async (_req, res) => {
  res.json({ tags: await q("SELECT t.tag, COUNT(*)::int AS c FROM tags t JOIN posts p ON p.id=t.post_id WHERE p.hidden=false GROUP BY t.tag ORDER BY c DESC, t.tag LIMIT 30") });
}));

app.post("/api/posts", writeLimit, needActive, h(async (req, res) => {
  const b = req.body || {};
  const body = clean(b.body, 600);
  const gif = b.gifUrl ? (gifOk(String(b.gifUrl)) ? String(b.gifUrl) : null) : null;
  if (b.gifUrl && !gif) return res.status(400).json({ error: "That GIF link isn’t supported. Use a direct link from Giphy, Tenor or Imgur" });
  if (!body && !gif) return res.status(400).json({ error: "Write something or add a GIF first 😉" });
  const tags = [...new Set((Array.isArray(b.tags) ? b.tags : []).map(t => clean(t, 24).toLowerCase().replace(/[^\p{L}\p{N}_-]/gu, "")).filter(Boolean))].slice(0, 5);
  const mood = MOODS.includes(b.mood) ? b.mood : MOODS[0];
  const meme = COLORS.includes(b.memeColor) && !gif ? b.memeColor : null;
  const [p] = await q("INSERT INTO posts (user_id,alias,avatar,mood,body,meme_color,gif_url,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
    [req.user.id, req.user.alias, req.user.avatar, mood, body, meme, gif, Date.now()]);
  for (const t of tags) await q("INSERT INTO tags (post_id,tag) VALUES ($1,$2) ON CONFLICT DO NOTHING", [p.id, t]);
  res.status(201).json({ id: p.id });
}));

app.post("/api/posts/:id/react", reactLimit, needActive, h(async (req, res) => {
  const id = parseInt(req.params.id), emoji = req.body && req.body.emoji;
  if (!REACTS.includes(emoji)) return res.status(400).json({ error: "Unknown reaction" });
  const [p] = await q("SELECT id FROM posts WHERE id=$1 AND hidden=false", [id]);
  if (!p) return res.status(404).json({ error: "Post not found" });
  const del = await q("DELETE FROM reactions WHERE post_id=$1 AND user_id=$2 AND emoji=$3 RETURNING 1", [id, req.user.id, emoji]);
  if (!del.length) await q("INSERT INTO reactions (post_id,user_id,emoji) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [id, req.user.id, emoji]);
  res.json({ on: !del.length });
}));

app.post("/api/posts/:id/report", mk(10, "Too many reports"), needActive, h(async (req, res) => {
  const id = parseInt(req.params.id), reason = clean(req.body && req.body.reason, 200) || "unspecified";
  const [p] = await q("SELECT id, user_id FROM posts WHERE id=$1", [id]);
  if (!p) return res.status(404).json({ error: "Post not found" });
  if (p.user_id === req.user.id) return res.status(400).json({ error: "You can’t report your own post" });
  await q("INSERT INTO reports (post_id,reporter_id,reason,created_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [id, req.user.id, reason, Date.now()]);
  const [c] = await q("SELECT COUNT(*)::int AS n FROM reports WHERE post_id=$1 AND resolved=false", [id]);
  if (c.n >= HIDE_AFTER) await q("UPDATE posts SET hidden=true WHERE id=$1", [id]);
  res.json({ ok: true });
}));

app.delete("/api/posts/:id", needLogin, h(async (req, res) => {
  const id = parseInt(req.params.id);
  const [p] = await q("SELECT user_id FROM posts WHERE id=$1", [id]);
  if (!p) return res.status(404).json({ error: "Post not found" });
  if (p.user_id !== req.user.id && req.user.role !== "admin") return res.status(403).json({ error: "Not allowed" });
  await q("DELETE FROM posts WHERE id=$1", [id]);
  res.json({ ok: true });
}));

// ---------- GIF search (optional: needs GIPHY_API_KEY) ----------
app.get("/api/gifs", mk(30, "Too many searches 🐢"), needActive, h(async (req, res) => {
  if (!GIPHY_KEY) return res.status(404).json({ error: "GIF search is not set up" });
  const term = clean(req.query.q, 50);
  const url = `https://api.giphy.com/v1/gifs/${term ? "search" : "trending"}?api_key=${encodeURIComponent(GIPHY_KEY)}&limit=18&rating=pg-13${term ? "&q=" + encodeURIComponent(term) : ""}`;
  const r = await fetch(url);
  if (!r.ok) return res.status(502).json({ error: "The GIF service is busy, try again" });
  const j = await r.json();
  const gifs = (j.data || []).map(g => ({
    url: g.images.fixed_height.url,
    thumb: (g.images.fixed_height_small || g.images.fixed_height).url,
  })).filter(g => gifOk(g.url) && gifOk(g.thumb));
  res.json({ gifs });
}));

// ---------- Chats (request -> owner accepts -> private 1:1 chat) ----------
const chatLimit = mk(40, "Slow down 🐢");
async function myChat(req, res) {
  const id = parseInt(req.params.id);
  const [c] = await q("SELECT * FROM chats WHERE id=$1 AND (requester_id=$2 OR owner_id=$2)", [id, req.user.id]);
  if (!c || c.status === "closed") { res.status(404).json({ error: "This chat isn’t available" }); return null; }
  return c;
}

app.post("/api/chats", chatLimit, needActive, h(async (req, res) => {
  const postId = parseInt(req.body && req.body.postId), first = clean(req.body && req.body.message, 300);
  const [post] = await q("SELECT id, user_id FROM posts WHERE id=$1 AND hidden=false", [postId]);
  if (!post) return res.status(404).json({ error: "Post not found" });
  if (post.user_id === req.user.id) return res.status(400).json({ error: "That’s your own post 😄" });
  const [owner] = await q("SELECT status FROM users WHERE id=$1", [post.user_id]);
  const [bl] = await q("SELECT 1 FROM blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)", [req.user.id, post.user_id]);
  if (bl || !owner || owner.status === "banned") return res.status(403).json({ error: "You can’t message this person" });
  const [old] = await q("SELECT id, status FROM chats WHERE requester_id=$1 AND owner_id=$2", [req.user.id, post.user_id]);
  if (old) return res.json({ id: old.id, existing: true, status: old.status === "declined" ? "pending" : old.status });
  const [{ n }] = await q("SELECT COUNT(*)::int AS n FROM chats WHERE requester_id=$1 AND created_at>$2", [req.user.id, Date.now() - 864e5]);
  if (n >= 10) return res.status(429).json({ error: "You’ve sent plenty of chat requests today. Try again tomorrow 🌙" });
  const now = Date.now();
  const [c] = await q("INSERT INTO chats (post_id,requester_id,owner_id,created_at,last_at) VALUES ($1,$2,$3,$4,$4) RETURNING id", [post.id, req.user.id, post.user_id, now]);
  if (first) await q("INSERT INTO messages (chat_id,sender_id,body,created_at) VALUES ($1,$2,$3,$4)", [c.id, req.user.id, first, now]);
  res.status(201).json({ id: c.id, status: "pending" });
}));

app.get("/api/chats", needLogin, h(async (req, res) => {
  const uid = req.user.id;
  const rows = await q(`SELECT c.*, ru.alias AS r_alias, ru.avatar AS r_av, ou.alias AS o_alias, ou.avatar AS o_av,
      (SELECT body FROM messages m WHERE m.chat_id=c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
      (SELECT COUNT(*) FROM messages m WHERE m.chat_id=c.id AND m.sender_id<>$1 AND m.id > CASE WHEN c.requester_id=$1 THEN c.requester_read ELSE c.owner_read END)::int AS unread
    FROM chats c JOIN users ru ON ru.id=c.requester_id JOIN users ou ON ou.id=c.owner_id
    WHERE (c.requester_id=$1 OR c.owner_id=$1) AND c.status<>'closed' AND NOT (c.status='declined' AND c.owner_id=$1)
    ORDER BY c.last_at DESC LIMIT 50`, [uid]);
  res.json({
    chats: rows.map(c => {
      const incoming = c.owner_id === uid;
      return {
        id: c.id, status: c.status, incoming, unread: c.unread, last: (c.last_body || "").slice(0, 60), lastAt: Number(c.last_at),
        other: incoming ? { alias: c.r_alias, avatar: c.r_av } : { alias: c.o_alias, avatar: c.o_av }
      };
    })
  });
}));

app.get("/api/chats/:id", needLogin, h(async (req, res) => {
  const c = await myChat(req, res); if (!c) return;
  const uid = req.user.id, after = parseInt(req.query.after) || 0, incoming = c.owner_id === uid;
  const msgs = await q("SELECT id, sender_id, body, created_at FROM messages WHERE chat_id=$1 AND id>$2 ORDER BY id LIMIT 200", [c.id, after]);
  const [mx] = await q("SELECT COALESCE(MAX(id),0) AS m FROM messages WHERE chat_id=$1", [c.id]);
  const col = incoming ? "owner_read" : "requester_read";
  await q(`UPDATE chats SET ${col}=GREATEST(${col},$1) WHERE id=$2`, [mx.m, c.id]);
  const [o] = await q("SELECT alias, avatar FROM users WHERE id=$1", [incoming ? c.requester_id : c.owner_id]);
  res.json({
    chat: { id: c.id, status: c.status, incoming, other: o },
    messages: msgs.map(m => ({ id: m.id, mine: m.sender_id === uid, body: m.body, createdAt: Number(m.created_at) }))
  });
}));

app.post("/api/chats/:id/messages", chatLimit, needActive, h(async (req, res) => {
  const c = await myChat(req, res); if (!c) return;
  if (c.status !== "accepted") return res.status(403).json({ error: "This chat isn’t open yet" });
  const body = clean(req.body && req.body.body, 500);
  if (!body) return res.status(400).json({ error: "Type a message first" });
  const now = Date.now();
  await q("INSERT INTO messages (chat_id,sender_id,body,created_at) VALUES ($1,$2,$3,$4)", [c.id, req.user.id, body, now]);
  await q("UPDATE chats SET last_at=$1 WHERE id=$2", [now, c.id]);
  res.status(201).json({ ok: true });
}));

app.post("/api/chats/:id/respond", chatLimit, needActive, h(async (req, res) => {
  const c = await myChat(req, res); if (!c) return;
  const action = req.body && req.body.action;
  if (c.owner_id !== req.user.id || c.status !== "pending") return res.status(400).json({ error: "Nothing to answer here" });
  if (action === "accept") await q("UPDATE chats SET status='accepted', last_at=$1 WHERE id=$2", [Date.now(), c.id]);
  else if (action === "decline") await q("UPDATE chats SET status='declined' WHERE id=$1", [c.id]);
  else if (action === "block") {
    await q("UPDATE chats SET status='closed' WHERE id=$1", [c.id]);
    await q("INSERT INTO blocks (blocker_id,blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [req.user.id, c.requester_id]);
  } else return res.status(400).json({ error: "Bad action" });
  res.json({ ok: true });
}));

app.post("/api/chats/:id/block", chatLimit, needLogin, h(async (req, res) => {
  const c = await myChat(req, res); if (!c) return;
  const other = c.requester_id === req.user.id ? c.owner_id : c.requester_id;
  await q("UPDATE chats SET status='closed' WHERE id=$1", [c.id]);
  await q("INSERT INTO blocks (blocker_id,blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [req.user.id, other]);
  res.json({ ok: true });
}));

app.post("/api/chats/:id/report", chatLimit, needLogin, h(async (req, res) => {
  const c = await myChat(req, res); if (!c) return;
  await q("INSERT INTO chat_reports (chat_id,reporter_id,reason,created_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [c.id, req.user.id, clean(req.body && req.body.reason, 200) || "unspecified", Date.now()]);
  res.json({ ok: true });
}));

// ---------- Admin ----------
const admin = express.Router();
admin.use(needAdmin);
admin.get("/stats", h(async (_req, res) => {
  const [s] = await q("SELECT (SELECT COUNT(*) FROM users)::int users, (SELECT COUNT(*) FROM posts)::int posts, (SELECT COUNT(DISTINCT post_id) FROM reports WHERE resolved=false)::int reports");
  res.json(s);
}));
admin.get("/reports", h(async (_req, res) => {
  const rows = await q(`SELECT p.id, p.body, p.alias, p.user_id, p.hidden, p.created_at, COUNT(r.id)::int AS n, string_agg(r.reason, ' | ') AS reasons
    FROM reports r JOIN posts p ON p.id=r.post_id WHERE r.resolved=false GROUP BY p.id ORDER BY n DESC, p.id DESC LIMIT 100`);
  res.json({ reports: rows.map(r => ({ ...r, created_at: Number(r.created_at) })) });
}));
admin.post("/posts/:id/resolve", h(async (req, res) => {
  const id = parseInt(req.params.id);
  await q("UPDATE reports SET resolved=true WHERE post_id=$1", [id]);
  if (req.body && req.body.restore) await q("UPDATE posts SET hidden=false WHERE id=$1", [id]);
  res.json({ ok: true });
}));
admin.get("/users", h(async (req, res) => {
  const term = "%" + clean(req.query.q, 60).toLowerCase() + "%";
  const rows = await q(`SELECT u.id,u.email,u.alias,u.role,u.status,u.verified,u.created_at,(SELECT COUNT(*) FROM posts WHERE user_id=u.id)::int AS posts
    FROM users u WHERE lower(u.email) LIKE $1 OR lower(u.alias) LIKE $1 ORDER BY u.id DESC LIMIT 50`, [term]);
  res.json({ users: rows.map(u => ({ ...u, created_at: Number(u.created_at) })) });
}));
admin.post("/users/:id/status", h(async (req, res) => {
  const id = parseInt(req.params.id), status = req.body && req.body.status;
  if (!["active", "muted", "banned"].includes(status)) return res.status(400).json({ error: "Bad status" });
  const [u] = await q("SELECT id, role FROM users WHERE id=$1", [id]);
  if (!u) return res.status(404).json({ error: "User not found" });
  if (u.role === "admin" || u.id === req.user.id) return res.status(400).json({ error: "You can’t change an admin" });
  await q("UPDATE users SET status=$1 WHERE id=$2", [status, id]);
  if (status === "banned") await q("DELETE FROM sessions WHERE user_id=$1", [id]);
  res.json({ ok: true });
}));
admin.post("/announcement", h(async (req, res) => {
  const text = clean(req.body && req.body.text, 200);
  await q("INSERT INTO settings (key,value) VALUES ('announcement',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [text]);
  res.json({ ok: true });
}));
admin.get("/chat-reports", h(async (_req, res) => {
  const rs = await q(`SELECT cr.id, cr.chat_id, cr.reason, cr.created_at, c.requester_id, c.owner_id, ru.alias AS requester_alias, ou.alias AS owner_alias
    FROM chat_reports cr JOIN chats c ON c.id=cr.chat_id JOIN users ru ON ru.id=c.requester_id JOIN users ou ON ou.id=c.owner_id
    WHERE cr.resolved=false ORDER BY cr.id DESC LIMIT 30`);
  for (const r of rs) {
    r.created_at = Number(r.created_at);
    r.messages = (await q("SELECT sender_id, body, created_at FROM messages WHERE chat_id=$1 ORDER BY id DESC LIMIT 30", [r.chat_id])).reverse()
      .map(m => ({ sender_id: m.sender_id, body: m.body, created_at: Number(m.created_at) }));
  }
  res.json({ reports: rs });
}));
admin.post("/chat-reports/:id/resolve", h(async (req, res) => {
  await q("UPDATE chat_reports SET resolved=true WHERE id=$1", [parseInt(req.params.id)]);
  res.json({ ok: true });
}));
app.use("/api/admin", admin);

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: "Server error 😿" }); });
app.use(express.static(path.join(__dirname, "public")));

init().then(async () => {
  if (ADMIN_EMAIL) await q("UPDATE users SET role='admin' WHERE email=$1 AND verified=true", [ADMIN_EMAIL]);
  app.listen(PORT, () => console.log(`Wobble running on http://localhost:${PORT} (email verification ${REQUIRE_VERIFY ? "ON" : "OFF"})`));
}).catch(e => { console.error("Startup failed:", e); process.exit(1); });