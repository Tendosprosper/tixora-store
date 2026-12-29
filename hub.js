import { $, h, fmtDay, initials, toast, money, waDigits, TIXORA_MARK, welcome, configured, app, db, collection, doc, onSnapshot, query, where, setDoc, getDoc, deleteDoc, updateDoc, serverTimestamp, getDocs } from "./common.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { HUB } from "./hub-config.js";
import { initSocial, Feed, Profile, Inbox, Chat, congrats, watchUnread, cacheMe, usernameSheet, orderUnseen, payIdSheet, U } from "./social.js";

const KINDS = [["all", "All"], ["concert", "Concerts"], ["game", "Games"], ["party", "Parties"], ["other", "Other"]];
const KIND_NAME = { concert: "Concert", game: "Game", party: "Party", other: "Event" };
const S = { user: null, authReady: false, profile: null, follows: { orgs: [], cats: [], people: [] }, listings: [], loaded: false, going: new Map(), groups: [], fol: new Set(), orders: [], isStaff: false, unread: false, tab: "foryou", kind: "all", q: "", rank: null };
const subs = { user: [], view: [] };
const users = new Map();   // uid -> {name, photo}
let cur = null;            // the open view: { update(), done() }
let auth = null;
const today = () => new Date().toISOString().slice(0, 10);
const ended = (l) => !!l.date && l.date < today();
const prices = (l) => [["Ordinary", l.pOrd], ["VIP", l.pVip], ["VVIP", l.pVvip]].filter((p) => Number(p[1]) > 0);
const lowest = (l) => Math.min(...prices(l).map((p) => p[1]));
const rid = () => { const a = new Uint8Array(10); crypto.getRandomValues(a); return [...a].map((x) => "abcdefghjkmnpqrstuvwxyz23456789"[x % 31]).join(""); };
const ms = (v) => (v && v.toMillis ? v.toMillis() : v && v.seconds ? v.seconds * 1000 : Date.parse(v) || 0);
const when = (v) => { const t = ms(v); if (!t) return ""; const d = new Date(t), s = (Date.now() - t) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
const uid = () => (S.user ? S.user.uid : "");
const myName = () => (S.profile && S.profile.name) || (S.user && (S.user.displayName || S.user.email)) || "Guest";
const hubLink = (hash) => location.href.split("#")[0] + hash;
function img(el, src) { if (src) el.style.backgroundImage = "url(" + src + ")"; return el; }
function avatar(p, cls) { const a = h("span", { class: "avatar" + (cls ? " " + cls : ""), text: p && p.photo ? "" : initials((p && p.name) || "?") }); if (p && p.photo) a.style.backgroundImage = "url(" + p.photo + ")"; return a; }
function empty(t) { return h("div", { class: "empty", text: t }); }
async function share(text, url) {
  try { if (navigator.share) { await navigator.share({ text, url }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
  window.open("https://wa.me/?text=" + encodeURIComponent(text + " " + url), "_blank", "noopener");
}

/* ---------- sign in and the signed-in data ---------- */
async function signIn() {
  if (!auth) return toast("This site is not connected yet.");
  try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { toast("Sign in did not finish. Please try again."); }
}
const needSignIn = (why) => h("div", { class: "panel" }, h("h2", { text: "Sign in to continue" }), h("p", { class: "muted", style: "margin:0", text: why }), h("button", { class: "gold", type: "button", text: "Sign in with Google", onclick: signIn }), h("span", { class: "hint", text: "An account is free." }));
function stopUser() { subs.user.forEach((f) => f()); subs.user = []; }
function startUser(u) {
  stopUser();
  S.profile = null; S.follows = { orgs: [], cats: [], people: [] }; S.going = new Map(); S.groups = []; S.fol = new Set(); S.orders = []; S.isStaff = false; S.unread = false;
  if (!u) { S.rank = null; changed(); return; }
  subs.user.push(onSnapshot(doc(db, "users", u.uid), (s) => { S.profile = s.exists() ? s.data() : null; if (S.profile) { users.set(u.uid, { name: S.profile.name, photo: S.profile.photo }); cacheMe(S.profile); if (S.profile.verified && S.profile.verifiedSeen === false && !S.cheered) { S.cheered = true; congrats((S.profile.name || "").split(" ")[0]); updateDoc(doc(db, "users", u.uid), { verifiedSeen: true }).catch(() => {}); } } changed(); }, () => {}));
  subs.user.push(onSnapshot(doc(db, "follows", u.uid), (s) => { const d = s.exists() ? s.data() : {}; S.follows = { orgs: d.orgs || [], cats: d.cats || [], people: d.people || [] }; S.rank = null; changed(); }, () => {}));
  subs.user.push(onSnapshot(query(collection(db, "going"), where("uid", "==", u.uid)), (s) => { S.going = new Map(s.docs.map((d) => [d.data().listing, d.data()])); changed(); }, () => {}));
  subs.user.push(onSnapshot(query(collection(db, "groups"), where("members", "array-contains", u.uid)), (s) => { S.groups = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)); changed(); }, () => {}));
  subs.user.push(onSnapshot(query(collection(db, "fol"), where("a", "==", u.uid)), (s2) => { S.fol = new Set(s2.docs.map((d) => d.data().b)); changed(); }, () => {}));
  if (u.email) getDoc(doc(db, "staff", u.email.toLowerCase())).then((s2) => { S.isStaff = s2.exists(); changed(); }).catch(() => {});
  subs.user.push(watchUnread((v) => { S.unread = v; pip(); }));
  if (u.email) subs.user.push(onSnapshot(query(collection(db, "orders"), where("buyer", "==", u.email.toLowerCase())), (s2) => { S.orders = s2.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)); pip(); changed(); }, () => {}));
}
async function ensureProfile(u) {
  let first = false;
  try { const s = await getDoc(doc(db, "users", u.uid)); if (!s.exists()) { first = true; await setDoc(doc(db, "users", u.uid), { name: (u.displayName || u.email.split("@")[0]).slice(0, 60), photo: (u.photoURL || "").slice(0, 400), bio: "", showGoing: false, updatedAt: serverTimestamp() }); } } catch (e) {}
  try { await setDoc(doc(db, "usersPrivate", u.uid), { email: (u.email || "").toLowerCase(), at: serverTimestamp() }); } catch (e) {}
  let back = !first; try { if (localStorage.getItem("hub_seen_" + u.uid)) back = true; localStorage.setItem("hub_seen_" + u.uid, "1"); } catch (e) {}
  welcome({ name: (u.displayName || "").split(" ")[0] || "friend", back, key: "hub-" + u.uid });
  setTimeout(() => { if (S.user && S.profile && !S.profile.username && !S.askedName) { S.askedName = true; usernameSheet(); } }, 5200);
}

/* ---------- follows, going ---------- */
const saveFollows = (f) => setDoc(doc(db, "follows", uid()), { orgs: f.orgs.slice(0, 200), cats: f.cats.slice(0, 20), people: f.people.slice(0, 200) }).catch(() => toast("Could not save. Check your connection."));
const toggleIn = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
function follow(kind, v) {
  if (!S.user) return signIn();
  const f = { ...S.follows }; f[kind] = toggleIn(f[kind], v); S.follows = f; changed();
  saveFollows(f).then(() => toast(f[kind].includes(v) ? "Following" : "Unfollowed"));
}
const isFollowing = (kind, v) => S.follows[kind].includes(v);
async function toggleGoing(l) {
  if (!S.user) return signIn();
  const id = l.id + "_" + uid();
  try {
    if (S.going.has(l.id)) { await deleteDoc(doc(db, "going", id)); toast("Removed from your plans"); }
    else { await setDoc(doc(db, "going", id), { listing: l.id, uid: uid(), name: myName().slice(0, 60), photo: ((S.profile && S.profile.photo) || "").slice(0, 400), visible: !!(S.profile && S.profile.showGoing), createdAt: serverTimestamp() }); toast("You are going"); }
  } catch (e) { toast("Could not save. Check your connection."); }
}

/* ---------- recommendations ---------- */
function localScore(l) {
  let s = 0; if (S.follows.orgs.includes(l.staff)) s += 6; if (S.follows.cats.includes(l.kind)) s += 3;
  const gk = [...S.going.keys()].map((id) => (S.listings.find((x) => x.id === id) || {}).kind).filter(Boolean); s += Math.min(2, gk.filter((k) => k === l.kind).length * 0.7);
  if (l.date) { const d = Math.round((Date.parse(l.date) - Date.parse(today())) / 86400000); s += d < 0 ? -100 : Math.max(0, 1.5 - Math.min(d, 90) / 60); }
  return s;
}
const forYou = () => (S.rank ? S.rank.map((id) => S.listings.find((l) => l.id === id)).filter(Boolean).concat(S.listings.filter((l) => !S.rank.includes(l.id))) : S.listings.slice().sort((a, b) => localScore(b) - localScore(a) || String(a.date || "9").localeCompare(String(b.date || "9"))));
let rankTried = "";
async function loadRank() {
  if (!HUB.apiUrl || !S.user || rankTried === uid() + S.listings.length) return; rankTried = uid() + S.listings.length;
  try {
    const t = await S.user.getIdToken(), c = new AbortController(), to = setTimeout(() => c.abort(), 5000);
    const r = await fetch(HUB.apiUrl + "/api/recommendations", { headers: { Authorization: "Bearer " + t }, signal: c.signal }); clearTimeout(to);
    if (r.ok) { S.rank = (await r.json()).ids || null; changed(); }
  } catch (e) { /* the page falls back to its own ranking */ }
}

/* ---------- Discover ---------- */
function Discover() {
  const list = h("div", { class: "grid" }), chips = h("div", { class: "scroll" }), tabs = h("div", { class: "row" });
  const q = h("input", { class: "search", type: "search", placeholder: "Search events, places or organisers", "aria-label": "Search events", value: S.q, oninput: (e) => { S.q = e.target.value; update(); } });
  const el = h("div", { style: "display:flex;flex-direction:column;gap:16px" },
    h("div", { class: "hello" }, h("h1", { text: S.user ? "Hello, " + myName().split(" ")[0] : "Find your next night out" }), h("p", { text: "Concerts, games and parties. Follow organisers and go with friends." })),
    q, chips, tabs, list);
  function update() {
    chips.replaceChildren(...KINDS.map(([k, n]) => h("button", { class: "pillbtn" + (S.kind === k ? " on" : ""), type: "button", text: n, "aria-pressed": String(S.kind === k), onclick: () => { S.kind = k; update(); } })));
    tabs.replaceChildren(...[["foryou", "For you"], ["all", "All events"], ["following", "Following"], ["past", "Past"]].map(([k, n]) => h("button", { class: "pillbtn small" + (S.tab === k ? " on" : ""), type: "button", text: n, onclick: () => { S.tab = k; update(); } })));
    let L = S.tab === "foryou" ? forYou() : S.listings.slice().sort((a, b) => String(a.date || "9").localeCompare(String(b.date || "9")));
    if (S.tab === "past") L = L.filter(ended).sort((x, y) => String(y.date).localeCompare(String(x.date)));
    else if (S.tab !== "foryou") L = L.filter((l) => !ended(l)); else L = L.filter((l) => !ended(l) || S.q);
    if (S.tab === "following") L = L.filter((l) => S.follows.orgs.includes(l.staff) || S.follows.cats.includes(l.kind));
    if (S.kind !== "all") L = L.filter((l) => l.kind === S.kind);
    const t = S.q.trim().toLowerCase(); if (t) L = L.filter((l) => (l.title + " " + l.location + " " + l.staffName + " " + (KIND_NAME[l.kind] || "")).toLowerCase().includes(t));
    if (!S.loaded) { list.replaceChildren(empty("Loading events...")); return; }
    list.replaceChildren(...(L.length ? L.map(card) : [empty(S.tab === "past" ? "No past events yet." : S.tab === "following" ? (S.user ? "Follow organisers or categories to see their events here." : "Sign in and follow organisers to see their events here.") : "No events match. Try another search or category.")]));
  }
  return { el, update, done() {} };
}
function card(l) {
  const lo = prices(l).length ? lowest(l) : null;
  return h("a", { class: "card", href: "#/e/" + l.id }, img(h("div", { class: "img", role: "img", "aria-label": "Poster for " + l.title }), l.poster), h("span", { class: "kind", text: KIND_NAME[l.kind] || "Event" }),
    h("div", { class: "meta" }, h("h3", { text: l.title }), h("div", { class: "sub", text: [fmtDay(l.date), l.location].filter(Boolean).join(" · ") }), lo !== null ? h("div", { class: "price", text: "From " + money(lo) }) : null));
}

/* ---------- one event ---------- */
function EventView(id) {
  const posts = h("div", { style: "display:flex;flex-direction:column;gap:12px" }), friends = h("div", { class: "row" }), acts = h("div", { class: "row" }), body = h("div"), orgRow = h("div", { class: "row" });
  const text = h("textarea", { id: "dText", maxlength: "500", placeholder: "Say something about this event", "aria-label": "Your message" });
  const err = h("div", { class: "err", role: "alert" });
  let list = [], friendDocs = [], friendKey = "";
  const form = h("form", { class: "field", novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); if (!S.user) return signIn(); const t = text.value.trim(); if (!t) return;
    try { await setDoc(doc(db, "discuss", rid()), { listing: id, uid: uid(), name: myName().slice(0, 60), photo: ((S.profile && S.profile.photo) || "").slice(0, 400), text: t.slice(0, 500), createdAt: serverTimestamp() }); text.value = ""; err.textContent = ""; }
    catch (x) { err.textContent = "Could not post. Check your connection."; } } }, text, err, h("div", { class: "row" }, h("button", { class: "pillbtn on", type: "submit", text: "Post" })));
  const el = h("div", { style: "display:flex;flex-direction:column;gap:18px" }, h("a", { class: "back", href: "#/", text: "← All events" }), body,
    h("section", { class: "panel" }, h("h2", { text: "Friends going" }), friends, h("span", { class: "hint", text: "You see friends who follow you back and chose to show their plans." })),
    h("section", { class: "panel" }, h("h2", { text: "Discussion" }), form, posts));
  subs.view.push(onSnapshot(query(collection(db, "discuss"), where("listing", "==", id)), (s) => { list = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)); drawPosts(); }, () => { posts.replaceChildren(empty("Could not load the discussion.")); }));
  function drawPosts() {
    posts.replaceChildren(...(list.length ? list.slice(0, 80).map((p) => h("div", { class: "post" }, avatar(p), h("div", { class: "body" }, h("div", null, h("strong", { text: p.name || "Someone" }), " ", h("small", { text: when(p.createdAt) })), h("p", { text: p.text }),
      (p.uid === uid()) ? h("button", { class: "pillbtn small danger", type: "button", style: "margin-top:6px", text: "Delete", onclick: () => deleteDoc(doc(db, "discuss", p.id)).catch(() => toast("Could not delete.")) }) : null))) : [empty("No messages yet. Start the conversation.")]));
  }
  async function loadFriends() {
    const key = id + "|" + S.follows.people.join(","); if (key === friendKey) return; friendKey = key;
    const got = await Promise.all(S.follows.people.slice(0, 25).map((p) => getDoc(doc(db, "going", id + "_" + p)).then((s) => (s.exists() ? s.data() : null)).catch(() => null)));
    friendDocs = got.filter(Boolean); drawFriends();
  }
  function drawFriends() {
    friends.replaceChildren(...(!S.user ? [h("span", { class: "muted", text: "Sign in to see friends who are going." })] : friendDocs.length ? friendDocs.map((f) => h("a", { class: "person", href: "#/u/" + f.uid, style: "text-decoration:none;color:inherit" }, avatar(f), h("div", { class: "who" }, h("strong", { text: f.name }))))
      : [h("span", { class: "muted", text: "None of your friends have shared plans for this event yet." })]));
  }
  function update() {
    const l = S.listings.find((x) => x.id === id);
    if (!S.loaded) { body.replaceChildren(empty("Loading...")); return; }
    if (!l) { body.replaceChildren(empty("This event is not available. It may have ended or been taken down.")); return; }
    const going = S.going.has(id), over = ended(l), tp = prices(l);
    body.replaceChildren(h("div", { class: "ev" }, img(h("div", { class: "poster", role: "img", "aria-label": "Poster for " + l.title }), l.poster),
      h("div", { style: "display:flex;flex-direction:column;gap:14px;min-width:0" },
        h("div", null, h("span", { class: "badge", text: KIND_NAME[l.kind] || "Event" }), over ? h("span", { class: "badge bad", style: "margin-left:6px", text: "Ended" }) : null),
        h("h1", { style: "font-size:clamp(1.7rem,5vw,2.4rem);line-height:1.1", text: l.title }),
        h("ul", { class: "facts" }, l.date ? h("li", null, h("b", { text: "When" }), fmtDay(l.date) + (l.time ? " · " + l.time : "")) : null, l.location ? h("li", null, h("b", { text: "Where" }), l.location) : null, l.staffName ? h("li", null, h("b", { text: "By" }), l.staffName) : null),
        l.desc ? h("p", { style: "margin:0;white-space:pre-wrap;overflow-wrap:anywhere", text: l.desc }) : null,
        tp.length ? h("div", { class: "tiers" }, tp.map(([n, v]) => h("div", { class: "tier" }, h("b", { text: money(v) }), h("span", { text: n })))) : null,
        h("div", { class: "row" }, h("button", { class: "gold", type: "button", disabled: over || !tp.length, text: over ? "Event ended" : "Book ticket", onclick: () => ticketSheet(l) })),
        acts, orgRow)));
    acts.replaceChildren(h("button", { class: "pillbtn" + (going ? " on" : ""), type: "button", text: going ? "✓ I'm going" : "I'm going", onclick: () => toggleGoing(l) }),
      h("button", { class: "pillbtn", type: "button", text: "Invite friends", onclick: () => share("Join me at " + l.title + (l.date ? " on " + fmtDay(l.date) : "") + (l.location ? " at " + l.location : "") + ".", hubLink("#/e/" + id)) }),
      h("button", { class: "pillbtn", type: "button", text: "Start a group", onclick: () => groupSheet(l) }));
    orgRow.replaceChildren(h("button", { class: "pillbtn small" + (isFollowing("orgs", l.staff) ? " on" : ""), type: "button", text: isFollowing("orgs", l.staff) ? "✓ Following " + (l.staffName || "organiser") : "Follow " + (l.staffName || "organiser"), onclick: () => follow("orgs", l.staff) }),
      h("button", { class: "pillbtn small" + (isFollowing("cats", l.kind) ? " on" : ""), type: "button", text: isFollowing("cats", l.kind) ? "✓ Following " + (KIND_NAME[l.kind] || "Event") + "s" : "Follow " + (KIND_NAME[l.kind] || "Event") + "s", onclick: () => follow("cats", l.kind) }));
    loadFriends(); drawFriends();
  }
  return { el, update, done() {} };
}

/* ---------- sheets ---------- */
function sheet(...kids) {
  const ov = h("div", { class: "overlay", role: "dialog", "aria-modal": "true", onclick: (e) => { if (e.target === ov) close(); } }, h("div", { class: "sheet" }, kids));
  const close = () => { ov.remove(); document.removeEventListener("keydown", esc); }, esc = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc); document.body.append(ov); return close;
}
function ticketSheet(l) {
  if (!S.user) { const c = sheet(h("h2", { text: "Book your ticket" }), needSignIn("Sign in so the organiser knows who the ticket is for."), h("button", { class: "pillbtn", type: "button", text: "Close", onclick: () => c() })); return; }
  const tp = prices(l); let type = tp[0][0];
  const name = h("input", { id: "tName", type: "text", maxlength: "60", value: myName(), autocomplete: "name" }), wa = h("input", { id: "tWa", type: "tel", inputmode: "tel", placeholder: "+256 7XX XXX XXX", autocomplete: "tel" }), err = h("div", { class: "err", role: "alert" });
  const choice = h("div", { class: "choice" }), go = h("button", { class: "gold", type: "button" });
  const drawChoice = () => { choice.replaceChildren(...tp.map(([n, v]) => h("button", { type: "button", "aria-pressed": String(n === type), onclick: () => { type = n; drawChoice(); } }, h("b", { text: money(v) }), n))); go.textContent = "Book ticket"; };
  drawChoice();
  const close = sheet(h("h2", { text: l.title }), h("p", { class: "muted", style: "margin:0", text: "Choose a ticket" }), choice,
    h("div", { class: "field" }, h("label", { for: "tName", text: "Name on the ticket" }), name), h("div", { class: "field" }, h("label", { for: "tWa", text: "Your WhatsApp number" }), wa),
    h("p", { class: "hint", style: "margin:0", text: "You are only booking now. Next you will see where to send the money, and your ticket comes to your WhatsApp after you pay." }), err, go, h("button", { class: "pillbtn", type: "button", text: "Cancel", onclick: () => close() }));
  go.addEventListener("click", async () => {
    err.textContent = ""; const nm = name.value.trim(), num = wa.value.trim();
    if (nm.length < 2) { err.textContent = "Enter the name for the ticket."; return; } if (!/^[+]?[0-9][0-9 ()-]{6,18}$/.test(num)) { err.textContent = "Enter a valid WhatsApp number."; return; }
    go.disabled = true; go.textContent = "Booking...";
    const amount = (tp.find((p) => p[0] === type) || [0, 0])[1], id = "o" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try {
      await Promise.race([setDoc(doc(db, "orders", id), { listing: l.id, listingTitle: l.title.slice(0, 80), staff: l.staff, buyer: S.user.email.toLowerCase(), name: nm, whatsapp: num, type, amount, ref: "BOOKED", paid: false, status: "new", hubUid: uid(), hubUser: String((S.profile && S.profile.username) || ""), createdAt: serverTimestamp() }), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 15000))]);
      close(); bookedSheet(l, type, amount, nm, num, { id, listingTitle: l.title });
    } catch (e) { err.textContent = e && e.code === "permission-denied" ? "The booking was refused. The event may no longer be on sale." : "Could not send your booking. Check your connection and try again."; go.disabled = false; drawChoice(); }
  });
}
function bookedSheet(l, type, amount, nm, num, ord) {
  const dep = HUB.depositNumber || "0702640109", chat = "https://wa.me/" + waDigits(HUB.whatsapp || "256702640109") + "?text=" + encodeURIComponent("Hello, I booked a " + type + " ticket for " + l.title + " (" + money(amount) + ") on Tixora Hub. Name: " + nm + ". My WhatsApp: " + num + ". I have paid and I am sending the payment message.");
  const close = sheet(h("div", { class: "bkok" }, h("div", { class: "tickc", text: "✓", "aria-hidden": "true" }), h("h2", { text: "Your ticket is booked" }),
    h("p", { style: "margin:0", text: type + " ticket for " + l.title + ", in the name " + nm + ". The organiser has your request." }),
    h("div", { class: "panel", style: "background:var(--surface2)" }, h("strong", { text: "To get your ticket, deposit " + money(amount) }), h("div", { class: "depnum", text: dep }),
      h("button", { class: "pillbtn small", type: "button", text: "Copy number", onclick: () => navigator.clipboard.writeText(dep).then(() => toast("Copied")).catch(() => toast("Copy it by hand: " + dep)) }),
      h("p", { class: "hint", style: "margin:0", text: "Then send us the payment message on WhatsApp. Your ticket will be sent to " + num + " after we confirm the payment." })),
    h("button", { class: "gold", type: "button", text: "I have paid", onclick: () => { close(); payIdSheet(ord); } }),
    h("a", { class: "pillbtn", style: "text-decoration:none", href: chat, target: "_blank", rel: "noopener", text: "Open WhatsApp" }),
    h("a", { class: "pillbtn", style: "text-decoration:none", href: "#/me", onclick: () => close(), text: "See my bookings" }), h("button", { class: "pillbtn", type: "button", text: "Close", onclick: () => close() })));
}
function groupSheet(l) {
  if (!S.user) { signIn(); return; }
  const n = h("input", { id: "gName", type: "text", maxlength: "50", value: (l.title || "Event").slice(0, 36) + " crew" }), err = h("div", { class: "err", role: "alert" });
  const close = sheet(h("h2", { text: "Start a group" }), h("p", { class: "muted", style: "margin:0", text: "A private chat for you and the friends you invite to " + l.title + "." }), h("div", { class: "field" }, h("label", { for: "gName", text: "Group name" }), n), err,
    h("button", { class: "gold", type: "button", text: "Create group", onclick: async (e) => { const name = n.value.trim(); if (name.length < 2) { err.textContent = "Give the group a name."; return; } e.target.disabled = true;
      const id = rid(); try { await setDoc(doc(db, "groups", id), { name, listing: l.id, listingTitle: l.title.slice(0, 80), owner: uid(), members: [uid()], createdAt: serverTimestamp() }); close(); location.hash = "#/g/" + id; } catch (x) { err.textContent = "Could not create the group."; e.target.disabled = false; } } }),
    h("button", { class: "pillbtn", type: "button", text: "Cancel", onclick: () => close() }));
}

/* ---------- groups ---------- */
function Groups() {
  const box = h("div", { style: "display:flex;flex-direction:column;gap:12px" }), el = h("div", { style: "display:flex;flex-direction:column;gap:16px" }, h("div", { class: "hello" }, h("h1", { text: "Groups" }), h("p", { text: "Plan an event with friends. Start a group from any event page." })), box);
  function update() {
    if (!S.user) { box.replaceChildren(needSignIn("Sign in to see and start groups.")); return; }
    box.replaceChildren(...(S.groups.length ? S.groups.map((g) => h("a", { class: "panel", href: "#/g/" + g.id, style: "text-decoration:none;color:inherit" }, h("h2", { text: g.name }), h("span", { class: "muted", text: (g.listingTitle || "Event") + " · " + g.members.length + (g.members.length === 1 ? " member" : " members") }))) : [empty("You are not in any group yet. Open an event and tap Start a group.")]));
  }
  return { el, update, done() {} };
}
function GroupView(id) {
  let g = null, msgs = [], loaded = false, drawnKey = "";
  const box = h("div", { style: "display:flex;flex-direction:column;gap:14px" }), chat = h("div", { class: "chat" }), members = h("div", { class: "row" });
  const text = h("input", { id: "gText", class: "search", type: "text", maxlength: "500", placeholder: "Message the group", "aria-label": "Message", autocomplete: "off" });
  const form = h("form", { class: "row", style: "flex-wrap:nowrap", novalidate: true, onsubmit: async (e) => { e.preventDefault(); const t = text.value.trim(); if (!t) return;
    try { await setDoc(doc(db, "gmsgs", rid()), { group: id, uid: uid(), name: myName().slice(0, 60), text: t.slice(0, 500), createdAt: serverTimestamp() }); text.value = ""; } catch (x) { toast("Could not send."); } } }, text, h("button", { class: "gold", type: "submit", text: "Send", style: "min-height:50px" }));
  const el = h("div", { style: "display:flex;flex-direction:column;gap:16px" }, h("a", { class: "back", href: "#/groups", text: "← Groups" }), box);
  subs.view.push(onSnapshot(doc(db, "groups", id), (s) => { g = s.exists() ? { id, ...s.data() } : null; loaded = true; update(); }, () => { loaded = true; g = null; update(); }));
  subs.view.push(onSnapshot(query(collection(db, "gmsgs"), where("group", "==", id)), (s) => { msgs = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(a.createdAt) - ms(b.createdAt)); drawChat(); }, () => {}));
  const isMember = () => !!g && g.members.includes(uid());
  function drawChat() { const stick = chat.scrollTop + chat.clientHeight >= chat.scrollHeight - 40; chat.replaceChildren(...(msgs.length ? msgs.slice(-150).map((m) => h("div", { class: "bub" + (m.uid === uid() ? " me" : "") }, m.uid === uid() ? null : h("small", { text: m.name }), m.text)) : [h("span", { class: "muted", text: "No messages yet. Say hello." })])); if (stick) chat.scrollTop = chat.scrollHeight; }
  async function names() { const need = (g ? g.members : []).filter((m) => !users.has(m)); await Promise.all(need.map((m) => getDoc(doc(db, "users", m)).then((s) => { if (s.exists()) users.set(m, s.data()); }).catch(() => {}))); }
  function update() {
    if (!S.authReady) return; if (!S.user) { drawnKey = ""; box.replaceChildren(needSignIn("Sign in to join this group.")); return; }
    if (!loaded) { drawnKey = ""; box.replaceChildren(empty("Loading...")); return; } if (!g) { drawnKey = ""; box.replaceChildren(empty("This group does not exist.")); return; }
    const member = isMember(), key = [g.name, member, g.members.join(",")].join("|");
    if (key === drawnKey) { drawChat(); return; } drawnKey = key;
    members.replaceChildren(...g.members.map((m) => { const u = users.get(m) || { name: "Member" }; return h("a", { class: "person", href: "#/u/" + m, style: "text-decoration:none;color:inherit" }, avatar(u), h("div", { class: "who" }, h("strong", { text: u.name }))); }));
    names().then(() => { if (cur && cur.el === el) members.replaceChildren(...g.members.map((m) => { const u = users.get(m) || { name: "Member" }; return h("a", { class: "person", href: "#/u/" + m, style: "text-decoration:none;color:inherit" }, avatar(u), h("div", { class: "who" }, h("strong", { text: u.name }))); })); });
    box.replaceChildren(h("div", { class: "panel" }, h("h1", { style: "font-size:1.6rem", text: g.name }), h("a", { href: "#/e/" + g.listing, text: g.listingTitle || "Event" }),
      h("div", { class: "row" }, h("button", { class: "pillbtn on", type: "button", text: "Invite friends", onclick: () => share("Join our group \"" + g.name + "\" for " + (g.listingTitle || "the event") + ".", hubLink("#/g/" + id)) }),
        member ? h("button", { class: "pillbtn danger", type: "button", text: "Leave group", onclick: leave }) : h("button", { class: "gold", type: "button", text: "Join group", onclick: join }))),
      member ? h("div", { class: "panel" }, h("h2", { text: "Members (" + g.members.length + ")" }), members) : null,
      member ? h("div", { class: "panel" }, h("h2", { text: "Chat" }), chat, form) : h("div", { class: "panel" }, h("p", { class: "muted", style: "margin:0", text: "Join the group to see the members and the chat." })));
    drawChat();
  }
  async function join() { try { await updateDoc(doc(db, "groups", id), { members: [...g.members, uid()] }); toast("You joined the group"); } catch (e) { toast("Could not join. The group may be full."); } }
  async function leave() { try { await updateDoc(doc(db, "groups", id), { members: g.members.filter((m) => m !== uid()) }); location.hash = "#/groups"; } catch (e) { toast("Could not leave."); } }
  return { el, update, done() {} };
}

/* ---------- people and me ---------- */
// Views that need a signed-in person are created only once sign-in is known.
function lazy(make, why) {
  let inner = null; const el = h("div");
  function update() {
    if (!S.authReady) return;
    if (!S.user) { if (inner) { inner.done(); inner = null; } el.replaceChildren(needSignIn(why)); return; }
    if (!inner) { inner = make(); el.replaceChildren(inner.el); } inner.update();
  }
  return { el, update, done() { if (inner) inner.done(); } };
}

/* ---------- router ---------- */
function pip() { const p = document.querySelector("#pipInbox"); if (p) p.hidden = !(S.user && (S.unread || orderUnseen(S.orders))); }
function changed() { if (cur) cur.update(); const a = $("#meLink"); a.hidden = !S.user; $("#btnIn").hidden = !!S.user; if (S.user) { a.textContent = S.profile && S.profile.photo ? "" : initials(myName()); a.style.backgroundImage = S.profile && S.profile.photo ? "url(" + S.profile.photo + ")" : ""; } loadRank(); }
function route() {
  subs.view.forEach((f) => f()); subs.view = []; if (cur) cur.done();
  const raw = location.hash.replace(/^#/, "") || "/", [path, qs] = raw.split("?"), seg = path.split("/").filter(Boolean), params = new URLSearchParams(qs || "");
  // The payment company may put its answer before the # instead of after it, so read both places.
  new URLSearchParams(location.search).forEach((val, k) => { if (!params.has(k)) params.set(k, val); });
  let v, r = "home";
  if (seg[0] === "e" && seg[1]) v = EventView(seg[1]); else if (seg[0] === "groups") { v = Groups(); r = "groups"; } else if (seg[0] === "g" && seg[1]) { v = GroupView(seg[1]); r = "groups"; }
  else if (seg[0] === "u" && seg[1]) { if (S.user && seg[1] === uid()) { location.replace("#/me"); return; } v = lazy(() => Profile(seg[1], params), "Sign in to see profiles, follow people and send messages."); r = seg[1] === uid() ? "me" : "feed"; }
  else if (seg[0] === "me") { v = lazy(() => Profile(uid(), params), "An account is free. Sign in to post photos, follow people, message friends and book tickets."); r = "me"; }
  else if (seg[0] === "feed") { v = lazy(() => Feed(), "Sign in to see photos from people on Tixora Hub."); r = "feed"; }
  else if (seg[0] === "inbox") { v = lazy(() => Inbox(), "Sign in to send and receive messages."); r = "inbox"; }
  else if (seg[0] === "m" && seg[1]) { v = lazy(() => Chat(seg[1]), "Sign in to send and receive messages."); r = "inbox"; }
  else v = Discover();
  v.path = raw; cur = v; $("#view").replaceChildren(v.el); document.querySelectorAll(".nav a").forEach((a) => a.classList.toggle("on", a.dataset.r === r)); v.update(); window.scrollTo(0, 0);
}
initSocial({ pip, S, uid, signIn, needSignIn, avatar, empty, share, hubLink, myName, follow, changed, get auth() { return auth; }, signOut, sheet, HUB, KIND_NAME, ms, when });
$("#logo").src = TIXORA_MARK; $("#tixLink").href = HUB.tixoraUrl; $("#btnIn").addEventListener("click", signIn);
window.addEventListener("hashchange", route);
if (!configured) { $("#noconf").hidden = false; S.loaded = true; route(); }
else {
  auth = getAuth(app);
  onSnapshot(query(collection(db, "listings"), where("status", "==", "live")), (s) => {
    S.listings = s.docs.map((d) => ({ id: d.id, ...d.data(), pOrd: Number(d.data().pOrd) || 0, pVip: Number(d.data().pVip) || 0, pVvip: Number(d.data().pVvip) || 0 })); S.loaded = true; S.rank = null; changed();
  }, () => { S.loaded = true; changed(); toast("Could not load events. Check your connection."); });
  onAuthStateChanged(auth, (u) => { S.user = u; S.authReady = true; startUser(u); if (u) ensureProfile(u); changed(); });
  route();
}
