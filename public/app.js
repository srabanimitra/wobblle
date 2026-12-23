const $ = id => document.getElementById(id);
let cfg = { moods: [], reacts: [], avatars: [], colors: [] }, user = null, mood, bg, filter = null, posts = [], hasMore = false, mode = "login", resetToken = null, gif = null, gifLoaded = false;
let chats = [], openChat = null, lastMsg = 0, threadTimer = null;

function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e }
function ago(t) { const m = Math.round((Date.now() - t) / 6e4); if (m < 1) return "just now"; if (m < 60) return m + "m ago"; const h = Math.round(m / 60); return h < 24 ? h + "h ago" : Math.round(h / 24) + "d ago" }
async function api(url, opts = {}) {
  const r = await fetch(url, { method: opts.method || "GET", headers: { "Content-Type": "application/json", "X-Requested-With": "wobble" }, body: opts.body ? JSON.stringify(opts.body) : undefined });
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
async function logout() { await api("/api/auth/logout", { method: "POST" }); user = null; chats = []; await refresh() }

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
    d.messages.forEach(m => { lastMsg = Math.max(lastMsg, m.id); box.append(el("div", "bubble " + (m.mine ? "me" : "them"), m.body)) });
    if (d.messages.length) box.scrollTop = box.scrollHeight;
    paintThread();
  } catch (e) { $("chNote").textContent = e.message; clearInterval(threadTimer) }
}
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

/* ---------- start ---------- */
(async () => {
  const p = new URLSearchParams(location.search);
  await refresh();
  if (p.get("verify")) {
    history.replaceState(null, "", "/");
    try { const d = await api("/api/auth/verify", { method: "POST", body: { token: p.get("verify") } }); user = d.user; await refresh(); alert("Email verified! Welcome 🎉") }
    catch (e) { alert(e.message) }
  } else if (p.get("reset")) { resetToken = p.get("reset"); history.replaceState(null, "", "/"); openDlg("reset") }
})();