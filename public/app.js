const $=id=>document.getElementById(id);
let cfg={moods:[],reacts:[],avatars:[],colors:[]},user=null,mood,bg,filter=null,posts=[],hasMore=false,mode="login",resetToken=null;

function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
function ago(t){const m=Math.round((Date.now()-t)/6e4);if(m<1)return"just now";if(m<60)return m+"m ago";const h=Math.round(m/60);return h<24?h+"h ago":Math.round(h/24)+"d ago"}
async function api(url,opts={}){
  const r=await fetch(url,{method:opts.method||"GET",headers:{"Content-Type":"application/json","X-Requested-With":"wobble"},body:opts.body?JSON.stringify(opts.body):undefined});
  const j=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(j.error||"Something went wrong 😿");e.status=r.status;throw e}
  return j;
}

/* ---------- auth dialog ---------- */
const TITLES={login:"Welcome back 👋",signup:"Join Wobble ✨",forgot:"Reset password 🔑",reset:"Choose a new password 🔒"};
function setMode(m){
  mode=m;$("dtitle").textContent=TITLES[m];$("dmsg").textContent="";
  $("fEmail").hidden=m==="reset";$("fPass").hidden=m==="forgot";
  $("signupOnly").hidden=m!=="signup";
  $("fPass").autocomplete=m==="login"?"current-password":"new-password";
  $("dgo").textContent={login:"Log in",signup:"Create account",forgot:"Send reset link",reset:"Save password"}[m];
  $("swLogin").hidden=m==="login"||m==="reset";$("swSignup").hidden=m==="signup"||m==="reset";$("swForgot").hidden=m!=="login";
}
function openDlg(m){setMode(m);if(!$("dlg").open)$("dlg").showModal()}
$("swLogin").onclick=()=>setMode("login");$("swSignup").onclick=()=>setMode("signup");$("swForgot").onclick=()=>setMode("forgot");
$("dclose").onclick=()=>$("dlg").close();$("openSignup").onclick=()=>openDlg("signup");
$("dgo").onclick=async()=>{
  const msg=$("dmsg"),email=$("fEmail").value.trim(),password=$("fPass").value;msg.textContent="";$("dgo").disabled=true;
  try{
    if(mode==="login"){const d=await api("/api/auth/login",{method:"POST",body:{email,password}});user=d.user;$("dlg").close();await refresh()}
    else if(mode==="signup"){
      const d=await api("/api/auth/register",{method:"POST",body:{email,password,alias:$("fAlias").value.trim(),age16:$("fAge").checked}});
      if(d.needsVerify){msg.textContent="Check your inbox 📧 and tap the link to finish."}else{user=d.user;$("dlg").close();await refresh()}
    }
    else if(mode==="forgot"){await api("/api/auth/forgot",{method:"POST",body:{email}});msg.textContent="If that email exists, a reset link is on its way 📧"}
    else if(mode==="reset"){await api("/api/auth/reset",{method:"POST",body:{token:resetToken,password}});msg.textContent="Password changed! You can log in now 🎉";resetToken=null;setTimeout(()=>setMode("login"),1200)}
  }catch(e){msg.textContent=e.message}
  $("dgo").disabled=false;
};
async function logout(){await api("/api/auth/logout",{method:"POST"});user=null;await refresh()}

/* ---------- page chrome ---------- */
function chrome(){
  const t=$("top");t.replaceChildren();
  if(user){
    t.append(el("span","",user.avatar+" "+user.alias));
    if(user.role==="admin"){const a=el("a","chip","🛠 Admin");a.href="/admin.html";t.append(a)}
    const b=el("button","chip","Log out");b.type="button";b.onclick=logout;t.append(b);
  }else{
    const l=el("button","chip","Log in");l.type="button";l.onclick=()=>openDlg("login");
    const s=el("button","chip on","Sign up");s.type="button";s.onclick=()=>openDlg("signup");t.append(l,s);
  }
  $("composer").hidden=!user;$("loginprompt").hidden=!!user;
  if(user){$("av").textContent=user.avatar;$("nick").textContent=user.alias}
}
async function refresh(){
  const d=await api("/api/me");user=d.user;cfg=d;
  $("banner").hidden=!d.announcement;$("banner").textContent=d.announcement?"📣 "+d.announcement:"";
  if(!mood){mood=cfg.moods[0];bg=cfg.colors[0];buildComposer()}
  chrome();await load();renderTags();
}
function buildComposer(){
  cfg.moods.forEach(m=>{const b=el("button","mood"+(m===mood?" on":""),m);b.type="button";
    b.onclick=()=>{mood=m;[...$("moods").children].forEach(x=>x.classList.toggle("on",x===b))};$("moods").append(b)});
  cfg.colors.forEach(c=>{const b=el("button","bg"+(c===bg?" on":""));b.type="button";b.style.background=c;b.setAttribute("aria-label","meme color");
    b.onclick=()=>{bg=c;[...$("bgs").children].forEach(x=>x.classList.toggle("on",x===b))};$("bgs").append(b)});
}
async function renderTags(){
  try{
    const {tags}=await api("/api/tags");const f=$("filters");f.replaceChildren();
    if(!tags.length)return;
    const a=el("button","chip"+(filter?"":" on"),"✨ all");a.type="button";a.onclick=()=>{filter=null;load();renderTags()};f.append(a);
    tags.forEach(t=>{const b=el("button","chip"+(filter===t.tag?" on":""),"#"+t.tag);b.type="button";b.onclick=()=>{filter=t.tag;load();renderTags()};f.append(b)});
  }catch(e){}
}

/* ---------- feed ---------- */
function postEl(p){
  const c=el("div","post"),h=el("div","head"),w=el("div");
  w.append(el("div","who",p.alias),el("div","when",ago(p.createdAt)));
  h.append(el("div","av",p.avatar),w,el("div","mood-big",p.mood));c.append(h);
  if(p.memeColor){const m=el("div","meme",p.body);m.style.background=p.memeColor;c.append(m)}else c.append(el("div","txt",p.body));
  if(p.tags.length){const t=el("div","tags");p.tags.forEach(x=>t.append(el("span","chip","#"+x)));c.append(t)}
  const r=el("div","reacts");
  cfg.reacts.forEach(e=>{
    const b=el("button","react"+(p.mine.includes(e)?" mine":""));b.type="button";
    const paint=()=>{b.textContent=e+((p.reactions[e]||0)?" "+p.reactions[e]:"");b.classList.toggle("mine",p.mine.includes(e))};paint();
    b.onclick=async()=>{
      if(!user)return openDlg("signup");
      try{const d=await api("/api/posts/"+p.id+"/react",{method:"POST",body:{emoji:e}});
        p.reactions[e]=(p.reactions[e]||0)+(d.on?1:-1);p.mine=d.on?[...p.mine,e]:p.mine.filter(x=>x!==e);paint()}
      catch(x){$("msg").textContent=x.message;alert(x.message)}
    };
    r.append(b)});
  const acts=el("div","acts");
  if(user&&!p.own){const f=el("button","small","🚩");f.type="button";f.title="Report";
    f.onclick=async()=>{const why=prompt("Why are you reporting this? (spam / hate / unsafe / other)");if(why===null)return;
      try{await api("/api/posts/"+p.id+"/report",{method:"POST",body:{reason:why}});f.textContent="✅"}catch(x){alert(x.message)}};acts.append(f)}
  if(user&&(p.own||user.role==="admin")){const d=el("button","small","🗑");d.type="button";d.title="Delete";
    d.onclick=async()=>{if(!confirm("Delete this post?"))return;try{await api("/api/posts/"+p.id,{method:"DELETE"});load();renderTags()}catch(x){alert(x.message)}};acts.append(d)}
  r.append(acts);c.append(r);return c;
}
function render(){
  const feed=$("feed");feed.replaceChildren();
  if(!posts.length)feed.append(el("div","empty","Nothing here yet… be the first! 🌱"));
  posts.forEach(p=>feed.append(postEl(p)));
  $("more").hidden=!hasMore;
}
async function load(more){
  const qs=new URLSearchParams();
  if(filter)qs.set("tag",filter);
  if(more&&posts.length)qs.set("before",posts[posts.length-1].id);
  try{const d=await api("/api/posts?"+qs);posts=more?posts.concat(d.posts):d.posts;hasMore=d.hasMore;render()}
  catch(e){$("feed").replaceChildren(el("div","empty","Couldn’t load posts 😿"))}
}
$("more").onclick=()=>load(true);
$("post").onclick=async()=>{
  const body=$("text").value.trim(),btn=$("post");
  if(!body){$("msg").textContent="Write something first 😉";return}
  const tags=$("tagsIn").value.split(/[\s,]+/).map(s=>s.replace(/^#+/,"")).filter(Boolean);
  btn.disabled=true;
  try{
    await api("/api/posts",{method:"POST",body:{body,tags,mood,memeColor:$("asMeme").checked?bg:null}});
    $("text").value="";$("tagsIn").value="";$("msg").textContent="Posted! 🎉";filter=null;await load();renderTags();
  }catch(e){$("msg").textContent=e.message}
  btn.disabled=false;
};

/* ---------- start ---------- */
(async()=>{
  const p=new URLSearchParams(location.search);
  await refresh();
  if(p.get("verify")){
    history.replaceState(null,"","/");
    try{const d=await api("/api/auth/verify",{method:"POST",body:{token:p.get("verify")}});user=d.user;await refresh();alert("Email verified! Welcome 🎉")}
    catch(e){alert(e.message)}
  }else if(p.get("reset")){resetToken=p.get("reset");history.replaceState(null,"","/");openDlg("reset")}
})();
