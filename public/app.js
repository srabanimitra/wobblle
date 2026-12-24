const $ = id => document.getElementById(id);
let cfg = { moods: [], reacts: [], avatars: [], colors: [] }, user = null, mood, bg, filter = null, posts = [], hasMore = false, mode = "login", resetToken = null, gif = null, gifLoaded = false;
let chats = [], openChat = null, lastMsg = 0, threadTimer = null;
let tab = "home", pendingPlay = null, curGame = null, gameTimer = null, lobbyTimer = null, wyrI = null, wyrTotal = 1, tapT = null;
const GID = (() => { try { let g = localStorage.getItem("wobble-gid"); if (!g) { g = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join(""); localStorage.setItem("wobble-gid", g) } return g } catch (e) { return "" } })();

function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e }
function ago(t) { const m = Math.round((Date.now() - t) / 6e4); if (m < 1) return "just now"; if (m < 60) return m + "m ago"; const h = Math.round(m / 60); return h < 24 ? h + "h ago" : Math.round(h / 24) + "d ago" }
async function api(url, opts = {}) {
  const r = await fetch(url, { method: opts.method || "GET", headers: { "Content-Type": "application/json", "X-Requested-With": "wobble", "X-Guest": GID }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || "Something went wrong 😿"); e.status = r.status; throw e }
  return j;
}

/* ---------- auth dialog ---------- */
const TITLES = { login: "Welcome back 👋", signup: "Join Wobble ✨", forgot: "Reset password 🔑", reset: "Choose a new password 🔒" };
function setMode(m) {
  mode = m; $("dtitle").textContent = TITLES[m]; $("dmsg").textContent = "";
  $("fEmail").hidden = m === "reset"; $("fPass").hidden = m === "forgot";
  $("signupOnly").hidden = m !== "signup";
  $("fPass").autocomplete = m === "login" ? "current-password" : "new-password";
  $("dgo").textContent = { login: "Log in", signup: "Create account", forgot: "Send reset link", reset: "Save password" }[m];
  $("swLogin").hidden = m === "login" || m === "reset"; $("swSignup").hidden = m === "signup" || m === "reset"; $("swForgot").hidden = m !== "login";
}
function openDlg(m) { setMode(m); if (!$("dlg").open) $("dlg").showModal() }
$("swLogin").onclick = () => setMode("login"); $("swSignup").onclick = () => setMode("signup"); $("swForgot").onclick = () => setMode("forgot");
$("dclose").onclick = () => $("dlg").close(); $("openSignup").onclick = () => openDlg("signup");
$("dgo").onclick = async () => {
  const msg = $("dmsg"), email = $("fEmail").value.trim(), password = $("fPass").value; msg.textContent = ""; $("dgo").disabled = true;
  try {
    if (mode === "login") { const d = await api("/api/auth/login", { method: "POST", body: { email, password } }); user = d.user; $("dlg").close(); await refresh() }
    else if (mode === "signup") {
      const d = await api("/api/auth/register", { method: "POST", body: { email, password, alias: $("fAlias").value.trim(), age16: $("fAge").checked } });
      if (d.needsVerify) { msg.textContent = "Check your inbox 📧 and tap the link to finish." } else { user = d.user; $("dlg").close(); await refresh() }
    }
    else if (mode === "forgot") { await api("/api/auth/forgot", { method: "POST", body: { email } }); msg.textContent = "If that email exists, a reset link is on its way 📧" }
    else if (mode === "reset") { await api("/api/auth/reset", { method: "POST", body: { token: resetToken, password } }); msg.textContent = "Password changed! You can log in now 🎉"; resetToken = null; setTimeout(() => setMode("login"), 1200) }
  } catch (e) { msg.textContent = e.message }
  $("dgo").disabled = false;
};
async function logout() { await api("/api/auth/logout", { method: "POST" }); user = null; chats = []; if ($("gameDlg").open) $("gameDlg").close(); await refresh() }

/* ---------- page chrome ---------- */
function chrome() {
  const t = $("top"); t.replaceChildren();
  if (user) {
    t.append(el("span", "", user.avatar + " " + user.alias));
    const c = el("button", "chip", "💬 Chats"); c.type = "button"; c.id = "chatBtn"; c.onclick = openChatList; t.append(c);
    if (user.role === "admin") { const a = el("a", "chip", "🛠 Admin"); a.href = "/admin.html"; t.append(a) }
    const b = el("button", "chip", "Log out"); b.type = "button"; b.onclick = logout; t.append(b);
    paintBadge();
  } else {
    const l = el("button", "chip", "Log in"); l.type = "button"; l.onclick = () => openDlg("login");
    const s = el("button", "chip on", "Sign up"); s.type = "button"; s.onclick = () => openDlg("signup"); t.append(l, s);
  }
  $("composer").hidden = !user; $("loginprompt").hidden = !!user;
  if (user) { $("av").textContent = user.avatar; $("nick").textContent = user.alias }
}
async function refresh() {
  const d = await api("/api/me"); user = d.user; cfg = d;
  $("banner").hidden = !d.announcement; $("banner").textContent = d.announcement ? "📣 " + d.announcement : "";
  if (!mood) { mood = cfg.moods[0]; bg = cfg.colors[0]; buildComposer() }
  $("gifSearchRow").hidden = !cfg.gifSearch;
  chrome(); await load(); renderTags(); if (user) loadChats();
  $("heroJoin").hidden = !!user;
  if (tab === "home") loadHome(); if (tab === "games") loadGames();
  if (user && pendingPlay) { const c = pendingPlay; pendingPlay = null; openGame(c) }
}
function buildComposer() {
  cfg.moods.forEach(m => {
    const b = el("button", "mood" + (m === mood ? " on" : ""), m); b.type = "button";
    b.onclick = () => { mood = m;[...$("moods").children].forEach(x => x.classList.toggle("on", x === b)) }; $("moods").append(b)
  });
  cfg.colors.forEach(c => {
    const b = el("button", "bg" + (c === bg ? " on" : "")); b.type = "button"; b.style.background = c; b.setAttribute("aria-label", "meme color");
    b.onclick = () => { bg = c;[...$("bgs").children].forEach(x => x.classList.toggle("on", x === b)) }; $("bgs").append(b)
  });
}
async function renderTags() {
  try {
    const { tags } = await api("/api/tags"); const f = $("filters"); f.replaceChildren();
    if (!tags.length) return;
    const a = el("button", "chip" + (filter ? "" : " on"), "✨ all"); a.type = "button"; a.onclick = () => { filter = null; load(); renderTags() }; f.append(a);
    tags.forEach(t => { const b = el("button", "chip" + (filter === t.tag ? " on" : ""), "#" + t.tag); b.type = "button"; b.onclick = () => { filter = t.tag; load(); renderTags() }; f.append(b) });
  } catch (e) { }
}

/* ---------- GIFs ---------- */
function setGif(url) {
  gif = url; $("gifPreview").hidden = !url; if (url) $("gifImg").src = url; $("gifPanel").hidden = true;
}
$("gifBtn").onclick = () => {
  const p = $("gifPanel"); p.hidden = !p.hidden;
  if (!p.hidden && cfg.gifSearch && !gifLoaded) { gifLoaded = true; searchGifs() }
};
async function searchGifs() {
  const g = $("gifGrid"); g.replaceChildren(el("div", "note", "Loading…"));
  try {
    const d = await api("/api/gifs?q=" + encodeURIComponent($("gifQ").value.trim()));
    g.replaceChildren();
    if (!d.gifs.length) g.append(el("div", "note", "No GIFs found 🤷"));
    d.gifs.forEach(x => { const b = el("button"); b.type = "button"; const i = el("img"); i.src = x.thumb; i.alt = "GIF option"; i.loading = "lazy"; b.append(i); b.onclick = () => setGif(x.url); g.append(b) });
  } catch (e) { g.replaceChildren(el("div", "note", e.message)) }
}
$("gifGo").onclick = searchGifs;
$("gifUse").onclick = () => { const u = $("gifUrl").value.trim(); if (u) { setGif(u); $("gifUrl").value = "" } };
$("gifX").onclick = () => setGif(null);

/* ---------- feed ---------- */
function postEl(p) {
  const c = el("div", "post"), h = el("div", "head"), w = el("div");
  w.append(el("div", "who", p.alias), el("div", "when", ago(p.createdAt)));
  h.append(el("div", "av", p.avatar), w, el("div", "mood-big", p.mood)); c.append(h);
  if (p.memeColor) { const m = el("div", "meme", p.body); m.style.background = p.memeColor; c.append(m) }
  else if (p.body) c.append(el("div", "txt", p.body));
  if (p.gifUrl) { const i = el("img", "gif"); i.src = p.gifUrl; i.alt = "GIF"; i.loading = "lazy"; i.referrerPolicy = "no-referrer"; c.append(i) }
  if (p.tags.length) { const t = el("div", "tags"); p.tags.forEach(x => t.append(el("span", "chip", "#" + x))); c.append(t) }
  const r = el("div", "reacts");
  cfg.reacts.forEach(e => {
    const b = el("button", "react"); b.type = "button";
    const paint = () => { b.textContent = e + ((p.reactions[e] || 0) ? " " + p.reactions[e] : ""); b.classList.toggle("mine", p.mine.includes(e)) }; paint();
    b.onclick = async () => {
      if (!user) return openDlg("signup");
      try {
        const d = await api("/api/posts/" + p.id + "/react", { method: "POST", body: { emoji: e } });
        p.reactions[e] = (p.reactions[e] || 0) + (d.on ? 1 : -1); p.mine = d.on ? [...p.mine, e] : p.mine.filter(x => x !== e); paint()
      }
      catch (x) { alert(x.message) }
    };
    r.append(b)
  });
  const acts = el("div", "acts");
  if (!p.own) {
    const m = el("button", "small", "💬"); m.type = "button"; m.title = "Ask to chat privately";
    m.onclick = async () => {
      if (!user) return openDlg("signup");
      const hi = prompt("Send a private chat request to this person?\nThey only see your alias, and chat starts only if they accept.\n\nAdd a short hello (optional):");
      if (hi === null) return;
      try {
        const d = await api("/api/chats", { method: "POST", body: { postId: p.id, message: hi } });
        alert(d.existing ? "You already have a chat request with this person." : "Request sent! ✨ It will appear under 💬 Chats once they accept."); loadChats()
      }
      catch (x) { alert(x.message) }
    }; acts.append(m);
  }
  if (user && !p.own) {
    const f = el("button", "small", "🚩"); f.type = "button"; f.title = "Report";
    f.onclick = async () => {
      const why = prompt("Why are you reporting this? (spam / hate / unsafe / other)"); if (why === null) return;
      try { await api("/api/posts/" + p.id + "/report", { method: "POST", body: { reason: why } }); f.textContent = "✅" } catch (x) { alert(x.message) }
    }; acts.append(f)
  }
  if (user && (p.own || user.role === "admin")) {
    const d = el("button", "small", "🗑"); d.type = "button"; d.title = "Delete";
    d.onclick = async () => { if (!confirm("Delete this post?")) return; try { await api("/api/posts/" + p.id, { method: "DELETE" }); load(); renderTags() } catch (x) { alert(x.message) } }; acts.append(d)
  }
  r.append(acts); c.append(r); return c;
}
function render() {
  const feed = $("feed"); feed.replaceChildren();
  if (!posts.length) feed.append(el("div", "empty", "Nothing here yet… be the first! 🌱"));
  posts.forEach(p => feed.append(postEl(p)));
  $("more").hidden = !hasMore;
}
async function load(more) {
  const qs = new URLSearchParams();
  if (filter) qs.set("tag", filter);
  if (more && posts.length) qs.set("before", posts[posts.length - 1].id);
  try { const d = await api("/api/posts?" + qs); posts = more ? posts.concat(d.posts) : d.posts; hasMore = d.hasMore; render() }
  catch (e) { $("feed").replaceChildren(el("div", "empty", "Couldn’t load posts 😿")) }
}
$("more").onclick = () => load(true);
$("post").onclick = async () => {
  const body = $("text").value.trim(), btn = $("post");
  if (!body && !gif) { $("msg").textContent = "Write something or add a GIF 😉"; return }
  const tags = $("tagsIn").value.split(/[\s,]+/).map(s => s.replace(/^#+/, "")).filter(Boolean);
  btn.disabled = true;
  try {
    await api("/api/posts", { method: "POST", body: { body, tags, mood, gifUrl: gif, memeColor: $("asMeme").checked ? bg : null } });
    $("text").value = ""; $("tagsIn").value = ""; setGif(null); $("msg").textContent = "Posted! 🎉"; filter = null; await load(); renderTags();
  } catch (e) { $("msg").textContent = e.message }
  btn.disabled = false;
};

/* ---------- chats ---------- */
function needsAttention(c) { return c.unread > 0 || (c.incoming && c.status === "pending") }
function paintBadge() {
  const b = $("chatBtn"); if (!b) return; const n = chats.filter(needsAttention).length;
  b.textContent = "💬 Chats" + (n ? " (" + n + ")" : ""); b.classList.toggle("on", n > 0);
}
async function loadChats() {
  if (!user) return;
  try { chats = (await api("/api/chats")).chats; paintBadge(); if ($("chatDlg").open && !openChat) renderChatList() } catch (e) { }
}
setInterval(() => { if (user && document.visibilityState === "visible") loadChats() }, 12000);

function statusText(c) {
  if (c.status === "pending") return c.incoming ? "wants to chat with you" : "waiting for them ⏳";
  if (c.status === "declined") return "didn’t accept this time";
  return c.last || "say hi 👋";
}
function renderChatList() {
  const l = $("chList"); l.replaceChildren();
  if (!chats.length) l.append(el("div", "empty", "No chats yet. Tap 💬 on a post to ask someone to chat ✨"));
  chats.forEach(c => {
    const b = el("button", "chatrow"); b.type = "button";
    const m = el("div", "meta"); m.append(el("div", "who", c.other.avatar + " " + c.other.alias), el("div", "prev", statusText(c)));
    b.append(m); if (needsAttention(c)) b.append(el("span", "dot", c.incoming && c.status === "pending" ? "new" : String(c.unread)));
    b.onclick = () => openThread(c); l.append(b);
  });
}
function openChatList() {
  closeThread(); $("chList").hidden = false; $("chTitle").textContent = "💬 Chats";
  if (!$("chatDlg").open) $("chatDlg").showModal(); renderChatList(); loadChats();
}
function closeThread() { openChat = null; clearInterval(threadTimer); $("chThread").hidden = true; $("chList").hidden = false; $("chTitle").textContent = "💬 Chats" }
$("chClose").onclick = () => $("chatDlg").close();
$("chatDlg").addEventListener("close", () => { closeThread(); loadChats() });
$("chBack").onclick = () => { closeThread(); renderChatList(); loadChats() };

async function openThread(c) {
  openChat = { id: c.id, status: c.status, incoming: c.incoming }; lastMsg = 0;
  $("chMsgs").replaceChildren(); $("chList").hidden = true; $("chThread").hidden = false; $("chTitle").textContent = "💬 Chat";
  $("chWho").textContent = c.other.avatar + " " + c.other.alias; $("chNote").textContent = "";
  await pull(); clearInterval(threadTimer); threadTimer = setInterval(() => { if (document.visibilityState === "visible") pull() }, 4000);
}
async function pull() {
  if (!openChat) return; const id = openChat.id;
  try {
    const d = await api("/api/chats/" + id + "?after=" + lastMsg);
    if (!openChat || openChat.id !== id) return;
    openChat = d.chat; const box = $("chMsgs");
    d.messages.forEach(m => { lastMsg = Math.max(lastMsg, m.id); box.append(bubble(m)) });
    if (d.messages.length) box.scrollTop = box.scrollHeight;
    paintThread();
  } catch (e) { $("chNote").textContent = e.message; clearInterval(threadTimer) }
}
function bubble(m) {
  const b = el("div", "bubble " + (m.mine ? "me" : "them"));
  m.body.split(/(\S+\/\?play=[A-Z0-9]{6})/).forEach(part => {
    const mt = /\/\?play=([A-Z0-9]{6})$/.exec(part);
    if (mt && part.startsWith(location.origin + "/?play=")) {
      const a = el("a", "", "▶ Join the game"); a.href = part; a.onclick = e => { e.preventDefault(); $("chatDlg").close(); openGame(mt[1]) }; b.append(a);
    } else if (part) b.append(document.createTextNode(part));
  });
  return b;
}
async function inviteInChat(type) {
  if (!openChat) return;
  try {
    const g = await api("/api/games", { method: "POST", body: { type, listed: false } });
    const name = type === "ttt" ? "Tic-Tac-Toe" : "Rock-Paper-Scissors";
    await api("/api/chats/" + openChat.id + "/messages", { method: "POST", body: { body: "🎮 Let’s play " + name + "! " + location.origin + "/?play=" + g.code } });
    await pull(); $("chatDlg").close(); openGame(g.code);
  } catch (e) { $("chNote").textContent = e.message }
}
$("chTtt").onclick = () => inviteInChat("ttt"); $("chRps").onclick = () => inviteInChat("rps");
function paintThread() {
  const c = openChat, note = $("chNote");
  $("chAnswer").hidden = !(c.status === "pending" && c.incoming);
  $("chSend").hidden = c.status !== "accepted";
  note.textContent = c.status === "pending" ? (c.incoming ? "They’d like to chat. Only their alias is shown. Accept to start talking." : "Waiting for them to accept ⏳") :
    c.status === "declined" ? "This person didn’t accept this time." : "";
}
async function respond(action) { try { await api("/api/chats/" + openChat.id + "/respond", { method: "POST", body: { action } }); await pull(); loadChats() } catch (e) { $("chNote").textContent = e.message } }
$("chAccept").onclick = () => respond("accept");
$("chDecline").onclick = async () => { await respond("decline"); closeThread(); loadChats().then(renderChatList) };
async function send() {
  const i = $("chInput"), body = i.value.trim(); if (!body || !openChat) return; i.value = "";
  try { await api("/api/chats/" + openChat.id + "/messages", { method: "POST", body: { body } }); await pull() } catch (e) { $("chNote").textContent = e.message }
}
$("chGo").onclick = send; $("chInput").onkeydown = e => { if (e.key === "Enter") send() };
$("chBlock").onclick = async () => {
  if (!openChat || !confirm("Block this person? The chat closes and they can’t contact you again.")) return;
  try { await api("/api/chats/" + openChat.id + "/block", { method: "POST" }); closeThread(); await loadChats(); renderChatList() } catch (e) { alert(e.message) }
};
$("chReport").onclick = async () => {
  if (!openChat) return;
  const why = prompt("Report this chat. Our admins will be able to read it.\nWhat’s wrong? (harassment / spam / unsafe / other)");
  if (why === null) return;
  try { await api("/api/chats/" + openChat.id + "/report", { method: "POST", body: { reason: why } }); alert("Thanks, we’ll take a look. You can also block this person with ⛔.") } catch (e) { alert(e.message) }
};

/* ---------- tabs ---------- */
const TABS = ["home", "feed", "games"];
function showTab(t) {
  if (!TABS.includes(t)) t = "home"; tab = t;
  TABS.forEach(x => { $("tab-" + x).hidden = x !== t; $("nav-" + x).classList.toggle("on", x === t) });
  clearInterval(lobbyTimer);
  if (t === "home") loadHome();
  if (t === "games") { loadGames(); lobbyTimer = setInterval(() => { if (document.visibilityState === "visible") loadGames() }, 8000) }
}
TABS.forEach(x => $("nav-" + x).onclick = () => { if (location.hash === "#" + x) showTab(x); else location.hash = x; window.scrollTo(0, 0) });
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
$("heroPlay").onclick = () => { location.hash = "games" };
$("heroFeed").onclick = () => { location.hash = "feed" };
$("heroJoin").onclick = () => openDlg("signup");
$("homeMore").onclick = () => { location.hash = "feed" };

/* ---------- home: would-you-rather, posts, tap rush ---------- */
async function loadHome() {
  loadWyr(wyrI);
  try {
    const d = await api("/api/posts?limit=3"), box = $("homePosts"); box.replaceChildren();
    if (!d.posts.length) box.append(el("div", "empty", "Nothing here yet… be the first! 🌱"));
    d.posts.forEach(p => box.append(postEl(p)));
  } catch (e) { }
}
async function loadWyr(i) {
  try {
    const d = await api("/api/wyr" + (i != null ? "?i=" + i : "")); wyrI = d.i; wyrTotal = d.total;
    const box = $("wyrBody"); box.replaceChildren();
    [d.a, d.b].forEach((txt, k) => {
      const b = el("button", "wyr" + (d.mine === k ? " picked" : "")); b.type = "button"; b.append(el("span", "", txt));
      if (d.votes) {
        const tot = (d.votes[0] + d.votes[1]) || 1, pct = Math.round(d.votes[k] / tot * 100);
        const bar = el("span", "bar"); bar.style.width = pct + "%"; b.append(bar, el("b", "", pct + "%"))
      }
      b.onclick = async () => { if (d.mine !== null) return; try { await api("/api/wyr", { method: "POST", body: { i: d.i, choice: k } }); loadWyr(d.i) } catch (e) { alert(e.message) } };
      box.append(b)
    });
    $("wyrNote").textContent = d.votes ? d.votes[0] + d.votes[1] + " votes so far. Try the next one!" : "Pick one to see what everyone else chose.";
  } catch (e) { }
}
$("wyrNext").onclick = () => loadWyr(((wyrI || 0) + 1) % wyrTotal);

$("tapStart").onclick = () => {
  if (tapT) return; $("tapBox").hidden = false;
  let score = 0, left = 10; const t = $("tapTarget"), info = $("tapInfo");
  const move = () => { t.style.left = Math.random() * 85 + "%"; t.style.top = Math.random() * 70 + "%" };
  t.hidden = false; move(); info.textContent = "Go! Score 0 · 10s";
  t.onclick = () => { score++; move(); info.textContent = "Score " + score + " · " + left + "s" };
  tapT = setInterval(() => {
    left--; info.textContent = "Score " + score + " · " + left + "s";
    if (left <= 0) {
      clearInterval(tapT); tapT = null; t.hidden = true; let best = score;
      try { best = Math.max(+localStorage.getItem("wobble-tap") || 0, score); localStorage.setItem("wobble-tap", best) } catch (e) { }
      info.textContent = "Time! You tapped " + score + " 🌈 (your best: " + best + "). Press “Play instantly” to beat it!"
    }
  }, 1000);
};

/* ---------- games ---------- */
const GNAME = { ttt: "Tic-Tac-Toe", rps: "Rock-Paper-Scissors" }, GICON = { ttt: "❌⭕", rps: "✊✋✌️" };
const inviteLink = code => location.origin + "/?play=" + code;
document.querySelectorAll("[data-new]").forEach(b => b.onclick = () => newGame(b.dataset.new, b.dataset.list ? $("gListed").checked : true));
async function newGame(type, listed) {
  if (!user) { openDlg("signup"); $("dmsg").textContent = "Join with just an email to play 🎮"; return }
  try { const g = await api("/api/games", { method: "POST", body: { type, listed } }); openGame(g.code) } catch (e) { alert(e.message) }
}
async function loadGames() {
  try {
    const d = await api("/api/games"), my = $("myGames"), lb = $("lobby"); my.replaceChildren(); lb.replaceChildren();
    if (!user) my.append(el("div", "empty", "Log in to see your games."));
    else if (!d.mine.length) my.append(el("div", "empty", "No active games. Start one above ☝️"));
    d.mine.forEach(g => {
      const b = el("button", "chatrow"); b.type = "button"; const m = el("div", "meta");
      m.append(el("div", "who", GICON[g.type] + " " + GNAME[g.type]), el("div", "prev", g.status === "waiting" ? "Waiting for a player…" : "Playing with " + (g.other ? g.other.avatar + " " + g.other.alias : "someone")));
      b.append(m, el("span", "dot", g.status === "waiting" ? "invite" : "your game")); b.onclick = () => openGame(g.code); my.append(b)
    });
    if (!d.lobby.length) lb.append(el("div", "empty", "Nobody is waiting right now. Start a game and invite a friend! 💌"));
    d.lobby.forEach(g => {
      const b = el("button", "chatrow"); b.type = "button"; const m = el("div", "meta");
      m.append(el("div", "who", GICON[g.type] + " " + GNAME[g.type]), el("div", "prev", g.avatar + " " + g.alias + " · " + ago(g.createdAt)));
      b.append(m, el("span", "dot", "Join")); b.onclick = () => openGame(g.code); lb.append(b)
    });
  } catch (e) { }
}
async function openGame(code) {
  code = String(code).toUpperCase();
  if (!user) { pendingPlay = code; openDlg("signup"); $("dmsg").textContent = "Join with just an email to play 🎮"; return }
  try {
    let g = await api("/api/games/" + code);
    if (g.seat < 0 && g.status === "waiting") g = await api("/api/games/" + code + "/join", { method: "POST" });
    curGame = g; if (!$("gameDlg").open) $("gameDlg").showModal();
    paintGame(); clearInterval(gameTimer); gameTimer = setInterval(pollGame, 2000);
  } catch (e) { alert(e.message) }
}
async function pollGame() {
  if (!curGame) return;
  try { curGame = await api("/api/games/" + curGame.code); paintGame() }
  catch (e) { clearInterval(gameTimer); $("gameDlg").close(); alert(e.message) }
}
$("gClose").onclick = () => $("gameDlg").close();
$("gameDlg").addEventListener("close", () => { clearInterval(gameTimer); curGame = null; if (tab === "games") loadGames() });
$("gCopy").onclick = async () => { const l = $("gLink"); l.select(); try { await navigator.clipboard.writeText(l.value); $("gCopy").textContent = "✅ Copied!" } catch (e) { document.execCommand("copy") } };
if (navigator.share) $("gShare").hidden = false;
$("gShare").onclick = () => navigator.share({ title: "Play with me on Wobble!", text: "Join my game on Wobble 🎮", url: $("gLink").value }).catch(() => { });
$("gCancel").onclick = async () => { try { await api("/api/games/" + curGame.code, { method: "DELETE" }) } catch (e) { } $("gameDlg").close() };
$("gRematch").onclick = async () => { try { curGame = await api("/api/games/" + curGame.code + "/rematch", { method: "POST" }); paintGame() } catch (e) { alert(e.message) } };
async function gameMove(body) {
  try { curGame = await api("/api/games/" + curGame.code + "/move", { method: "POST", body }); paintGame() } catch (e) { alert(e.message) }
}
function playerEl(p, label, me) { const d = el("div", "pl" + (me ? " me" : "")); d.append(el("div", "av", p ? p.avatar : "⏳"), el("div", "", p ? p.alias + (me ? " (you)" : "") : "waiting…"), el("div", "note", label)); return d }
function paintGame() {
  const g = curGame, st = g.state, seat = g.seat, playing = g.status === "playing";
  $("gTitle").textContent = GICON[g.type] + " " + GNAME[g.type];
  const pl = $("gPlayers"); pl.replaceChildren();
  pl.append(playerEl(g.host, g.type === "ttt" ? "❌" : "host", seat === 0), el("b", "", "VS"), playerEl(g.guest, g.type === "ttt" ? "⭕" : "guest", seat === 1));
  const board = $("gBoard"); board.replaceChildren(); let status = "";
  if (g.type === "ttt") {
    const mark = seat === 0 ? "X" : "O", myTurn = playing && seat >= 0 && st.turn === mark;
    const grid = el("div", "ttt");
    st.board.forEach((v, i) => {
      const c = el("button", "cell " + (v === "X" ? "x" : "o"), v === "X" ? "❌" : v === "O" ? "⭕" : ""); c.type = "button";
      c.disabled = !myTurn || !!v; c.onclick = () => gameMove({ cell: i }); grid.append(c)
    });
    board.append(grid);
    if (g.status === "waiting") status = "Waiting for a second player…";
    else if (g.status === "done") status = st.winner === "draw" ? "It’s a draw 🤝" : seat < 0 ? (st.winner === "X" ? "❌" : "⭕") + " won!" : st.winner === mark ? "You won! 🎉" : "They won 😅 Rematch?";
    else status = seat < 0 ? "Watching…" : myTurn ? "Your turn!" : "Their turn…";
  } else {
    board.append(el("div", "score", g.host ? g.host.alias : "?"));
    board.lastChild.textContent = (g.host ? g.host.avatar : "") + " " + st.score[0] + "  –  " + st.score[1] + " " + (g.guest ? g.guest.avatar : "⏳") + "  ·  first to 3 wins";
    const row = el("div", "rps");
    [["rock", "✊"], ["paper", "✋"], ["scissors", "✌️"]].forEach(([k, ic]) => {
      const b = el("button", "rpsbtn" + (st.mine === k ? " sel" : ""), ic); b.type = "button"; b.setAttribute("aria-label", k);
      b.disabled = !playing || seat < 0 || st.mine !== null; b.onclick = () => gameMove({ pick: k }); row.append(b)
    });
    board.append(row);
    if (st.last) {
      const [a, b] = st.last.picks, ic = { rock: "✊", paper: "✋", scissors: "✌️" };
      const w = st.last.winner, txt = w === null ? "Tie! 🤝" : seat < 0 ? "Round won" : (w === seat ? "You won the round! 🎉" : "They won the round 😅");
      board.append(el("div", "note", "Last round: " + ic[a] + " vs " + ic[b] + " → " + txt))
    }
    if (g.status === "waiting") status = "Waiting for a second player…";
    else if (g.status === "done") status = seat < 0 ? "Game over" : st.winner === seat ? "You won the match! 🏆" : "They won the match 😅 Rematch?";
    else status = seat < 0 ? "Watching…" : st.mine ? "Waiting for their pick… 🤫" : "Pick one! They can’t see it.";
  }
  $("gStatus").textContent = status;
  const inv = g.status === "waiting" && seat === 0; $("gInvite").hidden = !inv;
  if (inv) { $("gLink").value = inviteLink(g.code); $("gCopy").textContent = "📋 Copy invite link" }
  $("gRematch").hidden = !(g.status === "done" && seat >= 0);
}

/* ---------- start ---------- */
(async () => {
  const p = new URLSearchParams(location.search);
  showTab(location.hash.slice(1));
  if (p.get("play")) pendingPlay = p.get("play").toUpperCase().slice(0, 6);
  await refresh();
  if (p.get("play")) history.replaceState(null, "", "/" + location.hash);
  if (pendingPlay && !user) { openDlg("signup"); $("dmsg").textContent = "Join with just an email to play your friend’s game 🎮" }
  if (p.get("verify")) {
    history.replaceState(null, "", "/");
    try { const d = await api("/api/auth/verify", { method: "POST", body: { token: p.get("verify") } }); user = d.user; await refresh(); alert("Email verified! Welcome 🎉") }
    catch (e) { alert(e.message) }
  } else if (p.get("reset")) { resetToken = p.get("reset"); history.replaceState(null, "", "/"); openDlg("reset") }
})();