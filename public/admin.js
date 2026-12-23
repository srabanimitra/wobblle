const $ = id => document.getElementById(id);
function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e }
async function api(url, opts = {}) {
  const r = await fetch(url, { method: opts.method || "GET", headers: { "Content-Type": "application/json", "X-Requested-With": "wobble" }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Error"); return j;
}
function btn(label, fn, cls) { const b = el("button", "mini " + (cls || ""), label); b.type = "button"; b.onclick = async () => { try { await fn() } catch (e) { alert(e.message) } }; return b }
async function stats() { const s = await api("/api/admin/stats"); $("stUsers").textContent = "👥 " + s.users + " users"; $("stPosts").textContent = "📝 " + s.posts + " posts"; $("stReports").textContent = "🚩 " + s.reports + " open reports" }
async function reports() {
  const { reports } = await api("/api/admin/reports"), box = $("reports"); box.replaceChildren();
  if (!reports.length) box.append(el("div", "empty", "No open reports 🎉"));
  reports.forEach(r => {
    const c = el("div", "post");
    c.append(el("div", "who", r.alias + " · user #" + r.user_id + (r.hidden ? " · 🙈 hidden" : "")));
    c.append(el("div", "txt", r.body), el("div", "note", "Reports: " + r.n + " — " + r.reasons));
    const row = el("div", "row");
    row.append(
      btn("✅ Keep (dismiss)", async () => { await api("/api/admin/posts/" + r.id + "/resolve", { method: "POST", body: { restore: true } }); reports_(); }),
      btn("🗑 Delete post", async () => { if (confirm("Delete this post?")) { await api("/api/posts/" + r.id, { method: "DELETE" }); reports_() } }, "bad"),
      btn("🤐 Mute author", async () => { await api("/api/admin/users/" + r.user_id + "/status", { method: "POST", body: { status: "muted" } }); alert("Muted") }),
      btn("🚫 Ban author", async () => { if (confirm("Ban this user?")) { await api("/api/admin/users/" + r.user_id + "/status", { method: "POST", body: { status: "banned" } }); alert("Banned") } }, "bad"));
    c.append(row); box.append(c);
  });
}
async function chatReports() {
  const { reports } = await api("/api/admin/chat-reports"), box = $("chatReports"); box.replaceChildren();
  if (!reports.length) box.append(el("div", "empty", "No reported chats 🎉"));
  reports.forEach(r => {
    const c = el("div", "post");
    c.append(el("div", "who", "Chat #" + r.chat_id + ": " + r.requester_alias + " (user #" + r.requester_id + ") ↔ " + r.owner_alias + " (user #" + r.owner_id + ")"), el("div", "note", "Reason: " + r.reason));
    const log = el("div", "msgs");
    r.messages.forEach(m => log.append(el("div", "bubble " + (m.sender_id === r.requester_id ? "me" : "them"), (m.sender_id === r.requester_id ? r.requester_alias : r.owner_alias) + ": " + m.body)));
    c.append(log);
    const row = el("div", "row"), act = (uid, s) => async () => { if (confirm(s + " user #" + uid + "?")) { await api("/api/admin/users/" + uid + "/status", { method: "POST", body: { status: s } }); alert("Done") } };
    row.append(btn("✅ Dismiss", async () => { await api("/api/admin/chat-reports/" + r.id + "/resolve", { method: "POST" }); chatReports() }),
      btn("🤐 Mute #" + r.requester_id, act(r.requester_id, "muted")), btn("🚫 Ban #" + r.requester_id, act(r.requester_id, "banned"), "bad"),
      btn("🤐 Mute #" + r.owner_id, act(r.owner_id, "muted")), btn("🚫 Ban #" + r.owner_id, act(r.owner_id, "banned"), "bad"));
    c.append(row); box.append(c);
  });
}
const reports_ = () => Promise.all([reports(), stats()]);
async function users() {
  const { users } = await api("/api/admin/users?q=" + encodeURIComponent($("uq").value)), box = $("users"); box.replaceChildren();
  users.forEach(u => {
    const c = el("div", "post"), row = el("div", "row");
    c.append(el("div", "who", u.alias + (u.role === "admin" ? " 👑" : "") + " · " + u.email),
      el("div", "note", `#${u.id} · ${u.posts} posts · ${u.status}${u.verified ? "" : " · unverified"}`));
    if (u.role !== "admin") ["active", "muted", "banned"].filter(s => s !== u.status).forEach(s =>
      row.append(btn(s === "active" ? "✅ Restore" : s === "muted" ? "🤐 Mute" : "🚫 Ban", async () => { await api("/api/admin/users/" + u.id + "/status", { method: "POST", body: { status: s } }); users_() }, s === "banned" ? "bad" : "")));
    c.append(row); box.append(c);
  });
}
const users_ = () => users();
$("annSave").onclick = async () => { try { await api("/api/admin/announcement", { method: "POST", body: { text: $("ann").value } }); $("annMsg").textContent = "Saved ✅" } catch (e) { $("annMsg").textContent = e.message } };
let t; $("uq").oninput = () => { clearTimeout(t); t = setTimeout(users, 300) };
(async () => {
  const d = await api("/api/me");
  if (!d.user || d.user.role !== "admin") { $("gate").textContent = "Admins only. Log in with the admin account on the main site first."; return }
  $("ann").value = d.announcement || ""; $("gate").hidden = true; $("panel").hidden = false;
  await Promise.all([stats(), reports(), chatReports(), users()]);
})();