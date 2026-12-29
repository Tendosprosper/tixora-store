// Tixora Hub: people, posts, likes, follows, messages, verified tick.
// hub.js calls initSocial() once and then uses the views returned here.
import { $, h, initials, toast, money, waDigits, renderTicket, db, collection, doc, onSnapshot, query, where, setDoc, getDoc, getDocs, deleteDoc, updateDoc, serverTimestamp, writeBatch, orderBy, limit } from "./common.js";

let X = null; // shared context from hub.js: S, uid, signIn, needSignIn, avatar, empty, share, hubLink, myName, follow, changed, auth, signOut, sheet, HUB, KIND_NAME, ms, when
export const U = new Map(); // uid -> public profile {name, photo, username, verified, bio}
const NAME_OK = /^[a-z0-9_.]{3,20}$/;

export function initSocial(ctx) { X = ctx; }

/* ---------- ticket updates the buyer has not seen yet ---------- */
const SEEN_KEY = "hubSeenOrders";
const readSeen = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") || {}; } catch (e) { return {}; } };
export const orderUnseen = (orders) => { const seen = readSeen(); return (orders || []).some((o) => o.status !== "new" && seen[o.id] !== o.status); };
export function markSeen(orders) { const seen = readSeen(); (orders || []).forEach((o) => { if (o.status !== "new") seen[o.id] = o.status; }); try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) {} }

/* ---------- small pieces ---------- */
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#1D9BF0" d="M12 1.6l2.5 1.8 3.1-.1 1 2.9 2.5 1.9-1 3 1 3-2.5 1.9-1 2.9-3.1-.1L12 22.4l-2.5-1.8-3.1.1-1-2.9-2.5-1.9 1-3-1-3 2.5-1.9 1-2.9 3.1.1z"/><path d="M7.9 12.2l2.8 2.8 5.4-5.6" stroke="#fff" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const tick = () => { const s = h("span", { class: "tick", role: "img", "aria-label": "Verified" }); s.innerHTML = TICK; return s; };
const nameLine = (p, fallback) => h("span", { class: "nm" }, h("span", { class: "t", text: (p && p.name) || fallback || "Person" }), p && p.verified ? tick() : null);
const handle = (p) => (p && p.username ? "@" + p.username : "");
const HEART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 5.6a5.4 5.4 0 0 0-7.6 0L12 6.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 22l8.8-8.8a5.4 5.4 0 0 0 0-7.6z"/></svg>';
const CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>';
const svg = (html) => { const s = h("span", { style: "display:inline-flex" }); s.innerHTML = html; return s; };
const uid = () => X.uid();
const needName = () => !(X.S.profile && X.S.profile.username);

export async function loadUsers(ids) {
  const need = [...new Set(ids)].filter((i) => i && !U.has(i));
  await Promise.all(need.map((i) => getDoc(doc(db, "users", i)).then((s) => { U.set(i, s.exists() ? s.data() : { name: "Person" }); }).catch(() => {})));
}
export function cacheMe(p) { if (p && X.S.user) U.set(uid(), p); }

/* ---------- pictures: shrink on the phone so no paid storage is needed ---------- */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("bad")); i.src = url; });
    let max = 960, q = 0.78, out = "";
    for (let n = 0; n < 6; n++) {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); out = c.toDataURL("image/jpeg", q);
      if (out.length < 330000) return out; q = Math.max(0.5, q - 0.1); max = Math.round(max * 0.85);
    }
    return out.length < 390000 ? out : "";
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- username ---------- */
export function usernameSheet(after) {
  const inp = h("input", { id: "unIn", type: "text", maxlength: "20", autocomplete: "off", autocapitalize: "none", spellcheck: "false", placeholder: "for example tendo.tjp", value: (X.S.profile && X.S.profile.username) || "" }), err = h("div", { class: "err", role: "alert" });
  const go = h("button", { class: "gold", type: "button", text: "Save username" });
  const close = X.sheet(h("h2", { text: "Choose your username" }), h("p", { class: "muted", style: "margin:0", text: "This is how other people find you. Use 3 to 20 letters, numbers, dots or underscores." }),
    h("div", { class: "field" }, h("label", { for: "unIn", text: "Username" }), inp), err, go, h("button", { class: "pillbtn", type: "button", text: "Not now", onclick: () => close() }));
  go.addEventListener("click", async () => {
    const n = inp.value.trim().toLowerCase().replace(/^@/, ""); err.textContent = "";
    if (!NAME_OK.test(n)) { err.textContent = "Use 3 to 20 letters, numbers, dots or underscores."; return; }
    if (X.S.profile && X.S.profile.username === n) { close(); return; }
    go.disabled = true; go.textContent = "Checking...";
    try {
      const taken = await getDoc(doc(db, "usernames", n)); if (taken.exists() && taken.data().uid !== uid()) { err.textContent = "That username is taken. Try another."; go.disabled = false; go.textContent = "Save username"; return; }
      const b = writeBatch(db), old = X.S.profile && X.S.profile.username;
      b.set(doc(db, "usernames", n), { uid: uid() }); b.update(doc(db, "users", uid()), { username: n, updatedAt: serverTimestamp() });
      if (old && old !== n) b.delete(doc(db, "usernames", old));
      await b.commit(); toast("Username saved: @" + n); close(); if (after) after();
    } catch (e) { err.textContent = "Could not save. That name may be taken, or the connection dropped."; go.disabled = false; go.textContent = "Save username"; }
  });
}
function requireName(then) { if (needName()) { usernameSheet(then); return false; } return true; }

/* ---------- follow people (public list, so followers can be counted) ---------- */
const fid = (a, b) => a + "_" + b;
export async function followPerson(other) {
  if (!X.S.user) return X.signIn(); if (!requireName()) return;
  const on = X.S.fol.has(other);
  try {
    if (on) { X.S.fol.delete(other); await deleteDoc(doc(db, "fol", fid(uid(), other))); } else { X.S.fol.add(other); await setDoc(doc(db, "fol", fid(uid(), other)), { a: uid(), b: other, createdAt: serverTimestamp() }); }
    if (X.S.follows.people.includes(other) === on) X.follow("people", other); // keeps the "friends" feature in step
    X.changed();
  } catch (e) { toast("Could not update. Check your connection."); if (on) X.S.fol.add(other); else X.S.fol.delete(other); X.changed(); }
}

/* ---------- posts ---------- */
async function toggleLike(p) {
  if (!X.S.user) return X.signIn(); if (!requireName()) return;
  const me = uid(), on = p.likers.includes(me), next = on ? p.likers.filter((x) => x !== me) : [...p.likers, me];
  p.likers = next;
  try { await updateDoc(doc(db, "posts", p.id), { likers: next }); } catch (e) { toast("Could not save your like."); p.likers = on ? [...next, me] : next.filter((x) => x !== me); }
}
const likeBtn = (p, onchange) => { const b = h("button", { class: "likebtn" + (p.likers.includes(uid()) ? " on" : ""), type: "button", "aria-label": "Like" }); const draw = () => { b.className = "likebtn" + (p.likers.includes(uid()) ? " on" : ""); b.replaceChildren(svg(HEART), String(p.likers.length)); }; draw(); b.addEventListener("click", async () => { await toggleLike(p); draw(); if (onchange) onchange(); }); return b; };
const mkPost = (d) => ({ id: d.id, ...d.data(), likers: Array.isArray(d.data().likers) ? d.data().likers : [] });

function commentsBox(p) {
  let list = [], seen = false;
  const ul = h("div", { class: "cmts" }), inp = h("input", { id: "cmIn", class: "search", type: "text", maxlength: "300", placeholder: "Add a comment", "aria-label": "Add a comment", autocomplete: "off" });
  const form = h("form", { class: "sendrow", novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); if (!X.S.user) return X.signIn(); if (!requireName()) return; const t = inp.value.trim(); if (!t) return; inp.value = "";
    try { await setDoc(doc(db, "comments", "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)), { post: p.id, uid: uid(), username: X.S.profile.username, name: String(X.S.profile.name || X.myName()).slice(0, 60), text: t.slice(0, 300), createdAt: serverTimestamp() }); }
    catch (x) { toast("Could not post your comment."); inp.value = t; } } }, inp, h("button", { class: "gold", type: "submit", text: "Send", style: "min-height:50px" }));
  const el = h("div", { class: "cmbox" }, h("h3", { text: "Comments" }), ul, form);
  function draw() {
    ul.replaceChildren(...(list.length ? list.map((c) => { const pr = U.get(c.uid) || { name: c.name, username: c.username }, mine = X.S.user && (c.uid === uid() || p.uid === uid());
      return h("div", { class: "cm" }, h("div", { class: "cmh" }, h("a", { href: "#/u/" + c.uid, style: "color:inherit;text-decoration:none", onclick: () => { const o = document.querySelector(".overlay"); if (o) o.click(); } }, h("strong", null, nameLine(pr, c.name))), h("span", { class: "hint", text: handle(pr) || handle(c) }), h("span", { class: "hint", text: X.when(c.createdAt) }),
        mine ? h("button", { class: "linkbtn", type: "button", "aria-label": "Delete comment", text: "Delete", onclick: async () => { try { await deleteDoc(doc(db, "comments", c.id)); } catch (e) { toast("Could not delete."); } } }) : null), h("div", { class: "cmt", text: c.text })); }) : [h("p", { class: "muted", style: "margin:0", text: "No comments yet. Be the first." })]));
  }
  const unsub = onSnapshot(query(collection(db, "comments"), where("post", "==", p.id)), (s) => {
    if (el.isConnected) seen = true; else if (seen) { unsub(); return; }
    list = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (X.ms(a.createdAt) || Date.now()) - (X.ms(b.createdAt) || Date.now())); loadUsers(list.map((c) => c.uid)).then(draw); draw(); }, () => {});
  return el;
}

export function openPost(p) {
  const au = U.get(p.uid) || { name: p.name, username: p.username };
  const mine = X.S.user && p.uid === uid();
  const close = X.sheet(h("a", { class: "person", href: "#/u/" + p.uid, style: "text-decoration:none;color:inherit", onclick: () => close() }, X.avatar(au), h("div", { class: "who" }, h("strong", null, nameLine(au, p.name)), h("small", { text: handle(au) || handle(p) }))),
    h("img", { class: "bigpost", src: p.img, alt: p.cap || "Photo" }), p.cap ? h("p", { style: "margin:0;overflow-wrap:anywhere;white-space:pre-wrap", text: p.cap }) : null,
    h("div", { class: "row" }, likeBtn(p), h("span", { class: "hint", text: X.when(p.createdAt) })), commentsBox(p),
    mine ? h("button", { class: "pillbtn danger", type: "button", text: "Delete this post", onclick: async () => { try { await deleteDoc(doc(db, "posts", p.id)); toast("Post deleted"); close(); } catch (e) { toast("Could not delete."); } } }) : null,
    h("button", { class: "pillbtn", type: "button", text: "Close", onclick: () => close() }));
}

export function newPostSheet() {
  if (!X.S.user) return X.signIn(); if (!requireName(newPostSheet)) return;
  let data = "";
  const file = h("input", { id: "pFile", type: "file", accept: "image/*", style: "display:none" }), prev = h("div", { class: "bigpost", style: "display:none;background:#000 center/contain no-repeat;aspect-ratio:4/5" });
  const cap = h("textarea", { id: "pCap", maxlength: "300", placeholder: "Write something (optional)" }), err = h("div", { class: "err", role: "alert" });
  const pick = h("button", { class: "pillbtn on", type: "button", text: "Choose a photo", onclick: () => file.click() }), go = h("button", { class: "gold", type: "button", text: "Post" });
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0]; if (!f) return; err.textContent = "Preparing your photo..."; go.disabled = true;
    try { data = await shrink(f); } catch (e) { data = ""; }
    if (!data) { err.textContent = "That photo could not be used. Try a different one."; go.disabled = false; return; }
    err.textContent = ""; prev.style.display = "block"; prev.style.backgroundImage = "url(" + data + ")"; pick.textContent = "Choose another"; go.disabled = false;
  });
  const close = X.sheet(h("h2", { text: "New post" }), h("p", { class: "muted", style: "margin:0", text: "Share a photo. Posts are for everyone to see." }), file, prev, pick, h("div", { class: "field" }, h("label", { for: "pCap", text: "Caption" }), cap), err, go, h("button", { class: "pillbtn", type: "button", text: "Cancel", onclick: () => close() }));
  go.addEventListener("click", async () => {
    if (!data) { err.textContent = "Choose a photo first."; return; }
    go.disabled = true; go.textContent = "Posting...";
    try {
      const id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), pf = X.S.profile || {};
      await setDoc(doc(db, "posts", id), { uid: uid(), username: pf.username, name: String(pf.name || X.myName()).slice(0, 60), photo: String(pf.photo || "").slice(0, 400), img: data, cap: cap.value.trim().slice(0, 300), createdAt: serverTimestamp(), likers: [] });
      toast("Posted"); close(); if (location.hash !== "#/feed") location.hash = "#/me";
    } catch (e) { err.textContent = "Could not post. Check your connection and try again."; go.disabled = false; go.textContent = "Post"; }
  });
}

/* ---------- people search ---------- */
async function findPeople(q) {
  q = q.trim().toLowerCase().replace(/^@/, ""); if (q.length < 2) return [];
  const s = await getDocs(query(collection(db, "users"), where("username", ">=", q), where("username", "<=", q + "\uf8ff"), limit(20)));
  return s.docs.map((d) => { U.set(d.id, d.data()); return { id: d.id, ...d.data() }; });
}
function personRow(id, extra) {
  const p = U.get(id) || { name: "Person" };
  return h("div", { class: "row2" }, h("a", { href: "#/u/" + id, style: "text-decoration:none" }, X.avatar(p)), h("a", { class: "who", href: "#/u/" + id }, h("strong", null, nameLine(p)), h("small", { text: handle(p) || p.bio || "" })), extra || null);
}
const followBtn = (id) => { if (id === uid()) return null; const on = X.S.fol.has(id); return h("button", { class: on ? "pillbtn small on" : "gold", style: on ? "" : "min-height:36px;padding:0 14px", type: "button", text: on ? "Following" : "Follow", onclick: async (e) => { e.target.disabled = true; await followPerson(id); } }); };

/* ---------- feed ---------- */
export function Feed() {
  let posts = [], loaded = false, tab = "all", results = null, qv = "", t = 0, counts = new Map();
  const list = h("div", { style: "display:flex;flex-direction:column;gap:16px" }), res = h("div", { class: "panel", hidden: true }), tabs = h("div", { class: "row" });
  const q = h("input", { class: "search", type: "search", placeholder: "Search people by username", "aria-label": "Search people", oninput: (e) => { qv = e.target.value; clearTimeout(t); t = setTimeout(async () => { if (qv.trim().length < 2) { results = null; draw(); return; } try { results = await findPeople(qv); } catch (x) { results = []; } draw(); }, 280); } });
  const add = h("button", { class: "gold", type: "button", text: "+ Post", style: "min-height:50px;padding:0 18px", onclick: () => newPostSheet() });
  const el = h("div", { style: "display:flex;flex-direction:column;gap:16px" }, h("div", { class: "hello" }, h("h1", { text: "Feed" }), h("p", { text: "Photos from people on Tixora Hub. A verified account's new post stays on top for 10 minutes." })), h("div", { class: "top2" }, q, add), res, tabs, list);
  const sub = onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(80)), (s) => { posts = s.docs.map(mkPost); loaded = true; loadUsers(posts.map((p) => p.uid)).then(draw); draw(); }, () => { loaded = true; draw(); });
  const csub = onSnapshot(query(collection(db, "comments"), orderBy("createdAt", "desc"), limit(600)), (s) => { counts = new Map(); s.docs.forEach((d) => { const k = d.data().post; counts.set(k, (counts.get(k) || 0) + 1); }); draw(); }, () => {});
  const tm = setInterval(() => draw(), 30000); // when a verified post's 10 minutes are over, newer posts move above it
  function draw() {
    tabs.replaceChildren(...[["all", "For you"], ["following", "Following"]].map(([k, n]) => h("button", { class: "pillbtn small" + (tab === k ? " on" : ""), type: "button", text: n, onclick: () => { tab = k; draw(); } })));
    res.hidden = results === null; if (results !== null) res.replaceChildren(...(results.length ? results.map((p) => personRow(p.id, followBtn(p.id))) : [X.empty("No one with that username.")]));
    if (!loaded) { list.replaceChildren(X.empty("Loading posts...")); return; }
    let L = posts.slice(); if (tab === "following") L = L.filter((p) => X.S.fol.has(p.uid) || p.uid === uid());
    const age = (p) => Date.now() - (X.ms(p.createdAt) || Date.now()), top = (p) => ((U.get(p.uid) || {}).verified && age(p) < 600000 ? 1 : 0); L.sort((a, b) => top(b) - top(a) || (X.ms(b.createdAt) || Date.now()) - (X.ms(a.createdAt) || Date.now()));
    list.replaceChildren(...(L.length ? L.map(feedCard) : [X.empty(tab === "following" ? (X.S.user ? "Follow people to see their posts here." : "Sign in and follow people to see their posts here.") : "No posts yet. Be the first to post a photo.")]));
  }
  function feedCard(p) {
    const au = U.get(p.uid) || { name: p.name, username: p.username, photo: p.photo };
    return h("article", { class: "feedcard" }, h("a", { class: "who", href: "#/u/" + p.uid }, X.avatar(au), h("div", { class: "person", style: "flex:1" }, h("div", { class: "who" }, h("strong", null, nameLine(au, p.name)), h("small", { text: (handle(au) || handle(p)) + " · " + X.when(p.createdAt) })))),
      h("button", { class: "pic", type: "button", "aria-label": "Open photo", style: "background-image:url(" + p.img + ")", onclick: () => { location.hash = "#/u/" + p.uid + "?post=" + p.id; } }),
      p.cap ? h("div", { class: "cap", text: p.cap }) : null, h("div", { class: "act" }, likeBtn(p), h("button", { class: "likebtn", type: "button", "aria-label": "Comments", onclick: () => openPost(p) }, svg(CHAT), String(counts.get(p.id) || 0))));
  }
  return { el, update: draw, done() { sub(); csub(); clearInterval(tm); } };
}

/* ---------- profile (anyone, including me) ---------- */
export function Profile(id, params) {
  const self = X.S.user && id === uid();
  let p = null, loaded = false, posts = [], liked = [], tab = (params && params.get("tab")) || "posts", following = [], followers = [], fLoaded = false, orders = [];
  const box = h("div", { class: "prof" }), el = h("div", { style: "display:flex;flex-direction:column;gap:16px;max-width:640px" }, box);
  const subs = [];
  const watch = () => {
    subs.push(onSnapshot(doc(db, "users", id), (s) => { p = s.exists() ? s.data() : null; if (p) U.set(id, p); loaded = true; draw(); }, () => { loaded = true; draw(); }));
    subs.push(onSnapshot(query(collection(db, "posts"), where("uid", "==", id)), (s) => { posts = s.docs.map(mkPost).sort((a, b) => X.ms(b.createdAt) - X.ms(a.createdAt)); draw(); openFromLink(); }, () => {}));
    subs.push(onSnapshot(query(collection(db, "fol"), where("a", "==", id)), (s) => { following = s.docs.map((d) => d.data().b); fLoaded = true; loadUsers(following).then(draw); draw(); }, () => {}));
    subs.push(onSnapshot(query(collection(db, "fol"), where("b", "==", id)), (s) => { followers = s.docs.map((d) => d.data().a); loadUsers(followers).then(draw); draw(); }, () => {}));
    if (self) {
      subs.push(onSnapshot(query(collection(db, "posts"), where("likers", "array-contains", id)), (s) => { liked = s.docs.map(mkPost).sort((a, b) => X.ms(b.createdAt) - X.ms(a.createdAt)); loadUsers(liked.map((x) => x.uid)); draw(); }, () => {}));
    }
  };
  let opened = false; function openFromLink() { const pid = params && params.get("post"); if (!pid || opened) return; const f = posts.find((x) => x.id === pid); if (f) { opened = true; openPost(f); } }
  const likesTotal = () => posts.reduce((n, x) => n + x.likers.length, 0);
  const tiles = (L, empt) => L.length ? h("div", { class: "tiles" }, L.map((x) => h("button", { type: "button", "aria-label": "Open photo", style: "background-image:url(" + x.img + ")", onclick: () => openPost(x) }, h("span", { class: "lk", text: "♥ " + x.likers.length })))) : X.empty(empt);
  const peopleList = (ids, empt) => ids.length ? h("div", { class: "panel", style: "padding-block:6px" }, ids.map((i) => personRow(i, followBtn(i)))) : X.empty(empt);
  function draw() {
    if (!X.S.authReady) return; if (!X.S.user) { box.replaceChildren(X.needSignIn("An account is free. Sign in to post photos, follow people, message friends and book tickets.")); return; }
    if (!loaded) { box.replaceChildren(h("p", { class: "muted", text: "Loading..." })); return; }
    if (!p && !self) { box.replaceChildren(X.empty("This profile does not exist.")); return; }
    const pf = p || { name: X.myName(), photo: X.S.user.photoURL || "" }, staff = self && X.S.isStaff;
    const big = h("span", { class: "big" + (staff ? " org" : ""), text: pf.photo ? "" : initials(pf.name || "?"), role: "img", "aria-label": "Profile picture" }); if (pf.photo) big.style.backgroundImage = "url(" + pf.photo + ")";
    const stat = (n, label, t) => h("button", { type: "button", onclick: () => { tab = t; draw(); } }, h("b", { text: String(n) }), h("span", { text: label }));
    const head = h("div", { class: "head" }, big, h("div", { style: "min-width:0;flex:1" }, h("h1", null, nameLine(pf)), pf.username ? h("div", { class: "un", text: "@" + pf.username }) : (self ? h("button", { class: "pillbtn small", type: "button", text: "Choose a username", onclick: () => usernameSheet() }) : null), staff ? h("div", { style: "margin-top:6px" }, h("span", { class: "orgtag", text: "Organiser" })) : null));
    const stats = h("div", { class: "stats" }, stat(following.length, "Following", "following"), stat(followers.length, "Followers", "followers"), stat(likesTotal(), "Likes", "posts"));
    const acts = h("div", { class: "row" });
    if (self) acts.append(h("button", { class: "gold", type: "button", style: "min-height:44px", text: "Edit profile", onclick: () => editSheet() }), h("button", { class: "pillbtn", type: "button", text: "New post", onclick: () => newPostSheet() }), h("button", { class: "pillbtn", type: "button", text: "Share", onclick: () => X.share("Follow me on Tixora Hub.", X.hubLink("#/u/" + id)) }));
    else acts.append(followBtn(id), h("button", { class: "pillbtn", type: "button", text: "Message", onclick: () => { if (!X.S.user) return X.signIn(); if (!requireName()) return; location.hash = "#/m/" + id; } }));
    const TABS = [["posts", "Posts"]].concat(self ? [["liked", "Liked"]] : [], [["following", "Following"], ["followers", "Followers"]], self ? [["tickets", "Tickets"], ["settings", "Settings"]] : []);
    const bar = h("div", { class: "ptabs", role: "tablist" }, TABS.map(([k, n]) => h("button", { type: "button", role: "tab", "aria-pressed": String(tab === k), text: n, onclick: () => { tab = k; draw(); } })));
    let body;
    if (tab === "posts") body = tiles(posts, self ? "You have not posted yet. Tap New post to share a photo." : "No posts yet.");
    else if (tab === "liked") body = tiles(liked, "Posts you like will appear here.");
    else if (tab === "following") body = peopleList(following, "Not following anyone yet.");
    else if (tab === "followers") body = peopleList(followers, "No followers yet.");
    else if (tab === "tickets") body = ticketsPanel();
    else body = settingsPanel();
    box.replaceChildren(...[head, stats, pf.bio ? h("p", { style: "margin:0;overflow-wrap:anywhere", text: pf.bio }) : null, acts, staff ? staffPanel() : null, bar, body].filter(Boolean));
  }
  function staffPanel() {
    const t = X.HUB.tixoraUrl;
    return h("section", { class: "panel", style: "border-color:var(--gold)" }, h("h2", { text: "Organiser tools" }), h("p", { class: "muted", style: "margin:0", text: "This account is a Tixora staff account. Ticket requests from the Hub arrive on your staff page." }),
      h("div", { class: "row" }, h("a", { class: "gold", style: "text-decoration:none", href: t + "staff.html", target: "_blank", rel: "noopener", text: "Booking requests" }), h("a", { class: "pillbtn", style: "text-decoration:none", href: t + "staff.html", target: "_blank", rel: "noopener", text: "Create tickets" }), h("a", { class: "pillbtn", style: "text-decoration:none", href: t + "events.html", target: "_blank", rel: "noopener", text: "Promote an event" })));
  }
  function ticketsPanel() {
    orders = X.S.orders || []; markSeen(orders); X.pip();
    const lab = { new: "Waiting for the organiser", issued: "Your ticket is ready", rejected: "Payment not received" };
    return h("section", { class: "panel" }, h("h2", { text: "My tickets" }), ...(orders.length ? orders.map(orderCard) : [X.empty("No bookings yet. Open an event and tap Book ticket.")]));
    function orderCard(o) {
      const box = h("div", { class: "ordc" }, h("div", { class: "row2", style: "border:0;padding:0" }, h("div", { class: "who" }, h("strong", { text: o.listingTitle }), h("small", { text: (o.type || "") + " · " + money(o.amount) + " · " + (lab[o.status] || o.status) })), o.status === "issued" && o.code ? h("span", { class: "codebox", style: "font-size:1.1rem;padding:6px 12px;letter-spacing:.1em", text: o.code }) : null));
      if (o.status === "issued" && o.code) ticketPicture(o, box);
      else if (o.status === "rejected") box.append(h("p", { class: "muted", style: "margin:8px 0 0", text: "The organiser did not receive your payment. Check the number you paid and contact them on WhatsApp." }));
      else if (o.ref && o.ref !== "BOOKED") box.append(h("p", { class: "muted", style: "margin:8px 0 0", text: "Payment ID sent: " + o.ref + ". The organiser is checking it." }));
      else box.append(h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "gold", style: "min-height:42px", type: "button", text: "I have paid", onclick: () => payIdSheet(o) }), h("span", { class: "hint", text: "Send the payment message or ID after you deposit." })));
      return box;
    }
  }
  function settingsPanel() {
    const show = h("input", { id: "pShow", type: "checkbox", style: "width:22px;height:22px;accent-color:#FFB52E" }); show.checked = !!(p && p.showGoing);
    show.addEventListener("change", async () => { try { await updateDoc(doc(db, "users", uid()), { showGoing: show.checked, updatedAt: serverTimestamp() }); await Promise.all([...X.S.going.entries()].filter(([, g]) => g.visible !== show.checked).map(([l]) => updateDoc(doc(db, "going", l + "_" + uid()), { visible: show.checked }))); toast("Saved"); } catch (e) { toast("Could not save."); } });
    const orgName = (e) => (X.S.listings.find((l) => l.staff === e) || {}).staffName || e;
    return h("div", { style: "display:flex;flex-direction:column;gap:16px" },
      h("section", { class: "panel" }, h("h2", { text: "Account" }), h("p", { class: "muted", style: "margin:0;overflow-wrap:anywhere", text: X.S.user.email }),
        h("label", { class: "row", style: "flex-wrap:nowrap;cursor:pointer" }, show, h("span", { text: "Let friends (people who follow me and I follow back) see events I'm going to" })),
        h("div", { class: "row" }, h("a", { class: "pillbtn", style: "text-decoration:none", href: "#/groups", text: "My groups" }), h("button", { class: "pillbtn", type: "button", text: "Sign out", onclick: () => X.signOut(X.auth) }))),
      h("section", { class: "panel" }, h("h2", { text: "Events I follow" }), h("div", { class: "row" }, ...X.S.follows.cats.map((c) => h("button", { class: "pillbtn small on", type: "button", text: "✓ " + (X.KIND_NAME[c] || c) + "s", onclick: () => X.follow("cats", c) })), ...X.S.follows.orgs.map((o) => h("button", { class: "pillbtn small on", type: "button", text: "✓ " + orgName(o), onclick: () => X.follow("orgs", o) })),
        !X.S.follows.cats.length && !X.S.follows.orgs.length ? X.empty("Follow organisers and categories from event pages.") : null)));
  }
  function editSheet() {
    const nm = h("input", { id: "eName", type: "text", maxlength: "60", value: (p && p.name) || X.myName() }), bio = h("textarea", { id: "eBio", maxlength: "160", placeholder: "A line about you" }, (p && p.bio) || ""), err = h("div", { class: "err", role: "alert" });
    const close = X.sheet(h("h2", { text: "Edit profile" }), h("div", { class: "field" }, h("label", { for: "eName", text: "Name" }), nm), h("div", { class: "field" }, h("label", { for: "eBio", text: "About you" }), bio),
      h("div", { class: "row" }, h("span", { class: "muted", text: p && p.username ? "@" + p.username : "No username yet" }), h("button", { class: "pillbtn small", type: "button", text: p && p.username ? "Change username" : "Choose username", onclick: () => { close(); usernameSheet(); } })), err,
      h("button", { class: "gold", type: "button", text: "Save", onclick: async () => { const n = nm.value.trim().slice(0, 60); if (!n) { err.textContent = "Enter your name."; return; } try { await updateDoc(doc(db, "users", uid()), { name: n, bio: bio.value.trim().slice(0, 160), updatedAt: serverTimestamp() }); toast("Profile saved"); close(); } catch (e) { err.textContent = "Could not save."; } } }),
      h("button", { class: "pillbtn", type: "button", text: "Cancel", onclick: () => close() }));
  }
  watch();
  return { el, update: draw, done() { subs.forEach((f) => f()); } };
}

/* ---------- messages ---------- */
const chatId = (a, b) => (a < b ? a + "_" + b : b + "_" + a);
export function Inbox() {
  let chats = [], loaded = false, sub = null;
  const notes = h("div"), box = h("div", { class: "panel", style: "padding-block:6px" }), q = h("input", { class: "search", type: "search", placeholder: "Find someone to message", "aria-label": "Find someone to message" }), res = h("div", { class: "panel", hidden: true });
  const el = h("div", { style: "display:flex;flex-direction:column;gap:16px;max-width:640px" }, h("div", { class: "hello" }, h("h1", { text: "Inbox" }), h("p", { text: "Messages with people you know." })), q, res, notes, box, h("a", { class: "pillbtn", style: "text-decoration:none;align-self:flex-start", href: "#/groups", text: "Event groups" }));
  let t = 0; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => { const v = q.value; if (v.trim().length < 2) { res.hidden = true; return; } let r = []; try { r = await findPeople(v); } catch (e) {} r = r.filter((x) => x.id !== uid()); res.hidden = false; res.replaceChildren(...(r.length ? r.map((x) => personRow(x.id, h("a", { class: "gold", style: "text-decoration:none;min-height:36px;padding:0 14px", href: "#/m/" + x.id, text: "Message" }))) : [X.empty("No one with that username.")])); }, 280); });
  function start() { if (sub || !X.S.user) return; sub = onSnapshot(query(collection(db, "chats"), where("members", "array-contains", uid())), (s) => { chats = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => X.ms(b.lastAt) - X.ms(a.lastAt)); loaded = true; loadUsers(chats.map((c) => c.members.find((m) => m !== uid()))).then(draw); draw(); }, () => { loaded = true; draw(); }); }
  function draw() {
    if (!X.S.authReady) return; if (!X.S.user) { box.replaceChildren(X.needSignIn("Sign in to send and receive messages.")); q.hidden = true; return; } q.hidden = false; start();
    if (!loaded) { box.replaceChildren(h("p", { class: "muted", text: "Loading..." })); return; }
    markSeen(X.S.orders); X.pip(); const tn = ticketNotes(); notes.replaceChildren(...(tn ? [tn] : []));
    box.replaceChildren(...(chats.length ? chats.map((c) => { const o = c.members.find((m) => m !== uid()), pr = U.get(o) || { name: "Person" }, unread = (c.unread || []).includes(uid());
      return h("div", { class: "row2" }, h("a", { href: "#/m/" + o, style: "text-decoration:none" }, X.avatar(pr)), h("a", { class: "who", href: "#/m/" + o }, h("strong", null, nameLine(pr)), h("small", { style: unread ? "color:var(--fg);font-weight:700" : "", text: (c.lastFrom === uid() ? "You: " : "") + (c.last || "") })), unread ? h("span", { class: "dot", "aria-label": "Unread" }) : null); }) : [X.empty("No messages yet. Search for a username above to start one.")]));
  }
  return { el, update: draw, done() { if (sub) sub(); } };
}

export function Chat(other) {
  const me = X.S.user ? uid() : "", cid = chatId(me, other);
  let msgs = [], subs = [], ready = false;
  const feed = h("div", { class: "chat" }), head = h("div", { class: "person" });
  const text = h("input", { id: "mText", class: "search", type: "text", maxlength: "1000", placeholder: "Write a message", "aria-label": "Message", autocomplete: "off" });
  const form = h("form", { class: "sendrow", novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); const t = text.value.trim(); if (!t) return; text.value = "";
    try { const b = writeBatch(db), members = [me, other].sort(), mid = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      b.set(doc(db, "chats", cid), { members, last: t.slice(0, 80), lastAt: serverTimestamp(), lastFrom: me, unread: [other] }); b.set(doc(db, "dms", mid), { chat: cid, from: me, text: t.slice(0, 1000), createdAt: serverTimestamp() }); await b.commit();
    } catch (x) { toast("Could not send."); text.value = t; } } }, text, h("button", { class: "gold", type: "submit", text: "Send", style: "min-height:50px" }));
  const el = h("div", { style: "display:flex;flex-direction:column;gap:14px;max-width:640px" }, h("a", { class: "back", href: "#/inbox", text: "← Inbox" }), h("div", { class: "panel" }, head, feed, form));
  function draw() {
    if (!X.S.authReady) return; if (!X.S.user) { el.replaceChildren(X.needSignIn("Sign in to send and receive messages.")); return; }
    const pr = U.get(other) || { name: "Person" };
    head.replaceChildren(h("a", { href: "#/u/" + other, style: "text-decoration:none" }, X.avatar(pr)), h("a", { class: "who", href: "#/u/" + other, style: "text-decoration:none;color:inherit" }, h("strong", null, nameLine(pr)), h("small", { text: handle(pr) })));
    const stick = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 40;
    feed.replaceChildren(...(msgs.length ? msgs.map((m) => h("div", { class: "bub" + (m.from === me ? " me" : "") }, m.text)) : [h("span", { class: "muted", text: ready ? "Say hello." : "Loading..." })])); if (stick) feed.scrollTop = feed.scrollHeight;
  }
  if (X.S.user && other !== me) {
    loadUsers([other]).then(draw);
    subs.push(onSnapshot(query(collection(db, "dms"), where("chat", "==", cid)), (s) => { msgs = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => X.ms(a.createdAt) - X.ms(b.createdAt)); ready = true; draw(); markRead(); }, () => { ready = true; draw(); }));
  }
  let lastMark = 0; function markRead() { if (Date.now() - lastMark < 2000) return; lastMark = Date.now(); getDoc(doc(db, "chats", cid)).then((s) => { if (s.exists() && (s.data().unread || []).includes(me)) return updateDoc(doc(db, "chats", cid), { unread: (s.data().unread || []).filter((x) => x !== me) }); }).catch(() => {}); }
  return { el, update: draw, done() { subs.forEach((f) => f()); } };
}
export function watchUnread(cb) { return onSnapshot(query(collection(db, "chats"), where("members", "array-contains", uid())), (s) => cb(s.docs.some((d) => (d.data().unread || []).includes(uid()))), () => {}); }

/* ---------- congratulations when the admin verifies you ---------- */
export function congrats(name) {
  if ($(".vover")) return;
  const o = h("div", { class: "vover", role: "dialog", "aria-modal": "true", "aria-label": "You are verified" });
  const cols = ["#1D9BF0", "#FFB52E", "#FF4D6A", "#5FD18F", "#fff"];
  for (let i = 0; i < 26; i++) o.append(h("i", { style: "left:" + Math.round(Math.random() * 100) + "%;background:" + cols[i % 5] + ";animation-duration:" + (2.6 + Math.random() * 2.4).toFixed(2) + "s;animation-delay:" + (Math.random() * 1.8).toFixed(2) + "s" }));
  const b = h("span", { class: "badge2" }); b.innerHTML = TICK;
  o.append(b, h("h2", { text: "Congratulations" + (name ? ", " + name : "") + "!" }), h("p", { text: "Your Tixora Hub account is now verified. A blue tick shows beside your name and your posts appear first." }),
    h("button", { class: "gold", type: "button", text: "Great", onclick: () => o.remove() }));
  document.body.append(o);
}

/* ---------- the buyer's ticket picture ---------- */
const TKPIC = new Map();
function ticketPicture(o, box) {
  const key = o.id + ":" + o.code, hold = h("div", { class: "tkhold" }, h("p", { class: "muted", style: "margin:0", text: "Preparing your ticket..." }));
  box.append(hold);
  const show = (url) => { hold.replaceChildren(h("img", { class: "tkimg", src: url, alt: "Ticket " + o.code + " for " + o.listingTitle }), h("div", { class: "row", style: "margin-top:8px" }, h("a", { class: "gold", style: "text-decoration:none;min-height:42px", href: url, download: "Ticket-" + o.code + ".png", text: "Save picture" }), h("span", { class: "hint", text: "Show this at the gate. You can also press and hold the picture to save it." }))); };
  if (TKPIC.has(key)) { show(TKPIC.get(key)); return; }
  const l = (X.S.listings || []).find((x) => x.id === o.listing) || {}, tk = o.tk || {};
  const cfg = { title: o.listingTitle, date: l.date || "", location: l.location || "", design: tk.design || undefined, c1: tk.c1 || undefined, c2: tk.c2 || undefined, quote: tk.quote || "", contact: tk.contact || "", email: tk.email || "", bg: l.poster || "" };
  renderTicket({ name: o.name, code: o.code, cat: o.type === "Ordinary" ? "" : o.type, issuedAt: o.issuedAt || new Date() }, cfg, 0.6)
    .then((c) => { const url = c.toDataURL("image/png"); TKPIC.set(key, url); show(url); })
    .catch(() => hold.replaceChildren(h("p", { class: "muted", style: "margin:0", text: "Your ticket number is " + o.code + ". Show this number at the gate." })));
}

/* ---------- the buyer sends the mobile money payment ID ---------- */
export function payIdSheet(o) {
  const inp = h("input", { id: "pidIn", type: "text", maxlength: "60", autocomplete: "off", placeholder: "For example the ID in your payment message" }), err = h("div", { class: "err", role: "alert" });
  const go = h("button", { class: "gold", type: "button", text: "Send to organiser" });
  const close = X.sheet(h("h2", { text: "I have paid" }), h("p", { class: "muted", style: "margin:0", text: "Type the transaction ID from your mobile money message for " + o.listingTitle + ". The organiser matches it to the money received." }),
    h("div", { class: "field" }, h("label", { for: "pidIn", text: "Payment message or transaction ID" }), inp), err, go, h("button", { class: "pillbtn", type: "button", text: "Cancel", onclick: () => close() }));
  go.addEventListener("click", async () => {
    const v = inp.value.trim(); err.textContent = ""; if (v.length < 3) { err.textContent = "Enter the transaction ID from the message."; return; }
    go.disabled = true; go.textContent = "Sending...";
    try { await updateDoc(doc(db, "orders", o.id), { ref: v.slice(0, 60), paid: true }); toast("Sent to the organiser"); close(); }
    catch (e) { err.textContent = "Could not send. Check your connection and try again."; go.disabled = false; go.textContent = "Send to organiser"; }
  });
}

/* ---------- ticket updates in the inbox ---------- */
export function ticketNotes() {
  const L = (X.S.orders || []).filter((o) => o.status !== "new");
  if (!L.length) return null;
  return h("section", { class: "panel" }, h("h2", { text: "Ticket updates" }), ...L.slice(0, 6).map((o) => h("div", { class: "row2" },
    h("div", { class: "who" }, h("strong", { text: o.status === "issued" ? "Your " + (o.type || "") + " ticket is ready" : "Payment not received" }), h("small", { text: o.listingTitle + (o.status === "issued" ? " · " + o.code : "") })),
    h("a", { class: o.status === "issued" ? "gold" : "pillbtn small", style: "text-decoration:none;min-height:36px;padding:0 14px", href: "#/me?tab=tickets", text: o.status === "issued" ? "View ticket" : "Details" }))));
}
