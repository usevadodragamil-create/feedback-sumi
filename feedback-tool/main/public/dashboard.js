import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence, inMemoryPersistence, initializeAuth, browserLocalPersistence, browserSessionPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, getDocs, setDoc, updateDoc, onSnapshot, query, where, orderBy, limit, startAfter, getCountFromServer, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { MAIN_CONFIG } from "./main-config.js";
import { STANDS, thumb, png } from "./stands.js";
import { account } from "./header.js";
import * as extra from "./extra.js";
import * as offers from "./offers.js";
import * as feed from "./feed.js";
import { openCache, clearCache } from "./cache.js";
import { initPin, askPin, changePin } from "./pin.js";
import { validPin } from "./pinhash.js";
import { DEFAULTS, esc, istDay, istStart, istEnd, licenseEnd, isOpen, cleanPlace, cleanList, searchTerm } from "./common.js";

const $ = id => document.getElementById(id);
const STATUSES = ["New", "In progress", "Resolved"], PAGE = 10, LOW = [1, 2, 3];
let app, auth, db, config, cfg = { ...DEFAULTS }, license = null, sheet = null;
// app/auth/db = jahan naya feedback jata hai. src = jahan jahan se padhna hai (pehla wahi write wala)
let src = [], home = null, missing = [];

/* ---------- login ---------- */
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} }
};
const cached = email => { try { return JSON.parse(store.get("rcfg:" + email.toLowerCase())); } catch { return null; } };
const persistence = () => store.get("rkeep") === "1" ? browserLocalPersistence : browserSessionPersistence;
const apps = new Map();
function openApp(c) {
  if (!apps.has(c.projectId)) {
    const app = initializeApp(c, c.projectId);
    apps.set(c.projectId, { app, auth: initializeAuth(app, { persistence: persistence() }), db: getFirestore(app) });
  }
  return apps.get(c.projectId);
}
function connect(c) {
  config = c; home = openApp(c);
  ({ app, auth, db } = home);
}
// mere (main) Firebase se sirf 1 read
async function fetchConfig(email, pass) {
  const main = getApps().find(a => a.name === "main") || initializeApp(MAIN_CONFIG, "main");
  const a = getAuth(main);
  await setPersistence(a, inMemoryPersistence);
  const { user } = await signInWithEmailAndPassword(a, email, pass);
  const s = await getDoc(doc(getFirestore(main), "restaurants", user.uid));
  await signOut(a);
  if (!s.exists()) throw new Error("No restaurant for this account.");
  return s.data().webConfig;
}
$("login").onsubmit = async e => {
  e.preventDefault(); $("loginErr").textContent = ""; $("loginBtn").disabled = true;
  const email = $("email").value.trim(), pass = $("pass").value;
  await clearCache(); store.set("rkeep", $("keep").checked ? "1" : "0");
  const signIn = async () => { await setPersistence(auth, persistence()); return (await signInWithEmailAndPassword(auth, email, pass)).user; };
  try {
    let user, c = cached(email);
    if (c) try { connect(c); user = await signIn(); } catch { store.del("rcfg:" + email.toLowerCase()); }
    if (!user) { c = await fetchConfig(email, pass); connect(c); user = await signIn(); }
    store.set("rcfg:" + email.toLowerCase(), JSON.stringify(c)); store.set("rlast", email);
    await start(user, pass);
  } catch (x) { console.warn(x); $("loginErr").textContent = x.message?.startsWith("No ") ? x.message : "Wrong email or password."; }
  $("loginBtn").disabled = false;
};
$("out").onclick = async () => { await Promise.all([home, ...src].map(s => signOut(s.auth).catch(() => {}))); store.del("rlast"); await clearCache(); location.reload(); };

const last = store.get("rlast"), lastCfg = last && cached(last);
const askLogin = () => { clearCache(); $("keep").checked = store.get("rkeep") === "1"; $("login").classList.remove("hide"); };
if (lastCfg) {
  connect(lastCfg);
  const un = onAuthStateChanged(auth, u => { un(); u ? start(u) : askLogin(); });
} else askLogin();

async function start(user, pass) {
  ({ app, auth, db } = home);
  const t = await getDoc(doc(db, "team", user.uid)).catch(() => null);
  if (t?.data()?.role !== "owner") {
    await signOut(auth); $("login").classList.remove("hide");
    $("loginErr").textContent = "This account is not on the team list. User ID: " + user.uid; return;
  }
  sheet = (await getDoc(doc(db, "settings", "private")).catch(() => null))?.data() || null;
  if (!await connectSources(user.email, pass)) return;
  const [l, s] = await Promise.all([getDoc(doc(db, "license", "status")), getDoc(doc(db, "settings", "profile"))]);
  license = l.data(); cfg = { ...DEFAULTS, ...s.data() };
  $("login").classList.add("hide"); $("app").classList.remove("hide");
  account(cfg.businessName, user.email, cfg.logo);
  openCache(store.get("rkeep") === "1", user.uid + ":" + config.projectId);
  initPin(home.db);
  const context = { src: () => src, db: () => db, cfg: () => cfg, sheet: () => sheet, config: () => sheet?.write || config };
  offers.init(context); extra.init(context);
  $("reportBox").classList.toggle("hide", !sheet?.report); $("rMonth").value = istDay(Date.now()).slice(0, 7);
  fillSettings(); brand(); plan(); drawQr();
  if (missing.length) warn("data", `Some older data could not be loaded (${missing.join(", ")}). Please contact your provider.`);
  try { await feed.init(src, newFeedback); drawLatest(); } catch (x) { loadError(x); }
  watchStats();
  if (PHONE) document.addEventListener("visibilitychange", () => document.hidden ? sleep() : wake());
}
// phone par screen band / app background: live connection band (computer par chalu, taaki alert bajta rahe)
const PHONE = matchMedia("(hover: none) and (pointer: coarse)").matches;
let statStops = [], lives = [], seenStats = [];
function watchStats() {
  statStops = src.map((s, i) => onSnapshot(doc(s.db, "stats", "lifetime"), snap => {
    const data = snap.data() || {}, text = JSON.stringify(data);
    if (seenStats[i] === text) return; // kuch nahi badla: dobara ginti nahi
    seenStats[i] = text; lives[i] = data;
    if (lives.filter(Boolean).length < src.length) return;
    const first = !statsReady; statsReady = true;
    life = lives.reduce(add, {}); months = {}; openCount = null; dashboard(); if (first) syncSheet();
    if (listReady && plain(filters())) { total = life.total || 0; pager(); }
  }, loadError));
}
let statsReady = false, asleep = false;
function sleep() {
  if (asleep) return;
  asleep = true; feed.pause(); statStops.forEach(stop => stop()); statStops = [];
}
async function wake() {
  if (!asleep) return;
  asleep = false; watchStats();
  if (await feed.resume()) { memo.clear(); openCount = null; drawLatest(); dashboard(); if (listReady && !page) { cursors = [[]]; load(); } }
  if (!sheetOk) syncSheet();
}
// har read project mein usi email/password se login; reload par saved session chalta hai
async function connectSources(email, pass) {
  const write = sheet?.write || config, reads = sheet?.read || [];
  src = []; missing = [];
  for (const c of [write, ...reads.filter(c => c.projectId !== write.projectId)]) {
    const s = c.projectId === config.projectId ? home : openApp(c);
    if (s !== home) {
      let ok = false;
      try {
        if (pass) { await setPersistence(s.auth, persistence()); await signInWithEmailAndPassword(s.auth, email, pass); } else await s.auth.authStateReady();
        ok = !!s.auth.currentUser;
      } catch (x) { console.warn(x); }
      if (!ok && !pass) { // storage badal gaya hai, password dobara chahiye
        await signOut(home.auth); $("login").classList.remove("hide"); $("loginErr").textContent = "Please log in again."; return false;
      }
      if (!ok && c === write) throw new Error("No access to the current storage. Please contact your provider.");
      if (!ok) { missing.push(c.projectId); continue; }
    }
    src.push(s);
  }
  ({ app, auth, db } = src[0]);
  return true;
}
// sab theek ho to page khali; dikkat ho tabhi page par line
const warnings = {};
function warn(key, text = "") { warnings[key] = text; $("warn").textContent = Object.values(warnings).filter(Boolean).join(" "); }
const loadError = x => { console.error(x); warn("data", "Data could not load: " + x.message); };
function sheetStatus(text, bad) { $("sheetMsg").textContent = text; warn("sheet", bad ? text : ""); }

const niceDate = d => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
function plan() {
  if (!license) { $("plan").textContent = "Plan details are missing."; return warn("plan", "Plan details are missing. Please contact your provider."); }
  const end = licenseEnd(license), days = end ? Math.ceil((end.toMillis() - Date.now()) / 86400000) : 0;
  const date = end ? niceDate(end.toDate()) : "", off = !license.active || days <= 0;
  const text = off ? "Your plan is not active. Old data stays visible, but new feedback is closed."
    : (license.testMode ? `Trial: ${days} day(s) left (ends ${date}).` : `Plan active until ${date}.`) + (license.qrOn ? "" : " QR is turned off.");
  $("plan").textContent = text;
  // khatam hone wala (7 din), band, ya QR off
  warn("plan", off || !license.qrOn ? text : days <= 7 ? `Your plan ends in ${days} day(s), on ${date}.` : "");
}
function brand() {
  $("brandName").textContent = cfg.businessName;
  $("navLogo").classList.toggle("hide", !cfg.logo); if (cfg.logo) $("navLogo").src = cfg.logo;
}
document.querySelector("nav").onclick = async e => {
  const t = e.target.dataset.t; if (!t) return;
  // Marketing har baar PIN se
  if (t === "mktTab" && !e.target.classList.contains("on") && !await askPin("Open Marketing")) return;
  ["dash", "list", "custTab", "surpriseTab", "offerTab", "mktTab", "qrTab", "settingsWrap"].forEach(i => $(i).classList.toggle("hide", i !== (t === "settings" ? "settingsWrap" : t)));
  document.querySelectorAll("[data-t]").forEach(b => b.classList.toggle("on", b === e.target));
  if (t === "list" && !listReady) resetList();
  if (t === "offerTab") offers.show();
  if (t === "mktTab") extra.showMarketing();
  if (t === "custTab") extra.showCustomers();
  if (t === "surpriseTab") extra.showSurprise();
};

/* ---------- Google Sheet: sirf naya feedback bhejo ---------- */
let syncing = null, sheetRows = [], sheetFull = false, sheetOk = false;
async function sendToSheet(rows) {
  // Content-Type header jaan-boojhkar nahi: Apps Script preflight request nahi leta
  const res = await fetch(sheet.sheetUrl, { method: "POST", body: JSON.stringify({ key: sheet.sheetKey, rows }) });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error);
  return out;
}
// rows: abhi aaya naya feedback (dobara padhna nahi). rows na ho to Firebase se chhoota hua dhundo
function syncSheet(rows) {
  if (!sheet?.sheetUrl) return;
  if (missing.length) return sheetStatus("Google Sheet sync is paused until all data loads.", true);
  if (rows) sheetRows.push(...rows); else sheetFull = true;
  return syncing ||= pushSheet().finally(() => syncing = null);
}
const sheetRow = r => ({ id: r.id, time: r.feedback_date.toMillis(), name: r.customer_name, mobile: r.mobile, rating: r.rating,
  reasons: (r.reasons || []).join(", "), message: r.message, staff: r.staff_name, source: r.source, dob: r.dob, anniversary: r.anniversary });
async function pushSheet() {
  let count = 0;
  try {
    while (sheetFull || sheetRows.length) {
      if (sheetFull || !sheetOk) {
        sheetFull = false; sheetRows = []; sheetOk = false;
        let { last } = await sendToSheet();
        last = Math.max(last, sheet.since || 0); // nayi Sheet mein sirf badalne ke baad ka
        for (;;) {
          const lists = await Promise.all(src.map(s => getDocs(query(collection(s.db, "feedback"), where("feedback_date", ">", Timestamp.fromMillis(last)), orderBy("feedback_date"), limit(100)))));
          const docs = unique(lists.flatMap(l => l.docs).sort((a, b) => at(a.data()) - at(b.data()))).slice(0, 100);
          if (!docs.length) break;
          const out = await sendToSheet(docs.map(x => sheetRow({ ...x.data(), id: x.id })));
          count += out.saved;
          if (docs.length < 100 || out.last <= last) break;
          last = out.last;
        }
        sheetOk = true;
      } else { // Apps Script ID se dohrav khud rokta hai
        const list = unique(sheetRows.splice(0).sort((a, b) => at(a) - at(b))).filter(r => at(r) > (sheet.since || 0));
        for (let i = 0; i < list.length; i += 100) count += (await sendToSheet(list.slice(i, i + 100).map(sheetRow))).saved;
      }
    }
    sheetStatus(`Google Sheet is up to date${count ? ` (${count} new)` : ""}.`);
  } catch (x) {
    sheetOk = false; sheetFull = false; sheetRows = [];
    console.warn(x); sheetStatus("Google Sheet sync failed: " + x.message, true);
  }
}

/* ---------- dashboard: sirf stats documents ---------- */
let life = {}, months = {}, period = "week", run = 0, openCount = null;
// kai projects ke stats jodna (numbers judte hain)
function add(a, b) {
  for (const [k, v] of Object.entries(b || {}))
    if (typeof v === "number") a[k] = (a[k] || 0) + v;
    else if (v && typeof v === "object") a[k] = add(a[k] || {}, v);
  return a;
}
const at = r => r.feedback_date?.toMillis() || 0;
// ek ID ek hi baar
const unique = list => [...new Map(list.map(x => [x.id, x])).values()];
const month = id => months[id] ||= Promise.all(src.map(s => getDoc(doc(s.db, "stats", id)))).then(list => list.map(x => x.data()).reduce(add, {}),
  x => { delete months[id]; throw x; });
function bar(label, value, max, text) {
  return `<div class="line"><span>${esc(label)}</span><div class="bar"><i style="width:${max ? value / max * 100 : 0}%"></i></div><span>${text ?? value}</span></div>`;
}
const sum = list => list.reduce((a, d) => { ["total","s1","s2","s3","s4","s5"].forEach(k => a[k] += d?.[k] || 0); return a; }, { total: 0, s1: 0, s2: 0, s3: 0, s4: 0, s5: 0 });
async function dashboard() {
  const me = ++run, today = istDay(Date.now());
  const last7 = [...Array(7)].map((_, i) => istDay(Date.now() - (6 - i) * 86400000));
  let days = last7, data, reasons = null, open = "–";
  try {
    open = openCount ??= await count([where("status", "in", ["New", "In progress"]), where("rating", "in", LOW)]);
    if (period === "month") {
      const id = $("month").value || today.slice(0, 7), m = await month(id);
      const [y, mo] = id.split("-").map(Number);
      days = [...Array(new Date(y, mo, 0).getDate())].map((_, i) => id + "-" + String(i + 1).padStart(2, "0"));
      data = sum([m]); reasons = m.reasons || {};
    }
    const per = await Promise.all(days.map(async d => (await month(d.slice(0, 7))).days?.[d.slice(8)] || {}));
    if (period === "week") data = sum(per);
    if (period === "life") { data = sum([life]); reasons = life.reasons || {}; }
    if (me !== run) return;
    draw(data, reasons, days, per, open);
  } catch (x) { loadError(x); }
}
function draw(d, reasons, days, per, open) {
  const n = d.total, avg = n ? ([1,2,3,4,5].reduce((a, s) => a + s * d["s" + s], 0) / n).toFixed(1) : "–";
  const happy = n ? Math.round((d.s4 + d.s5) / n * 100) + "%" : "–";
  const max = Math.max(1, ...per.map(p => p.total || 0)), title = period === "month" ? "Feedback by day this month" : "Feedback in the last 7 days";
  const reasonRows = reasons && Object.entries(reasons).map(([k, v]) =>
    `<div class="aspect"><span>${esc(k)}</span><span><span class="badge Resolved">${v.pos || 0} positive</span> <span class="badge" style="background:#fdecec;color:#b42318">${v.neg || 0} negative</span></span></div>`).join("");
  $("dashBody").innerHTML = `<div class="kpis">
    <div class="card">Total feedback<b>${n}</b></div><div class="card">Average rating<b>${avg} ★</b></div>
    <div class="card">Happy customers<b>${happy}</b></div><div class="card">Open complaints<b>${open}</b></div></div>
    <div class="two"><div class="card"><h2>Rating breakdown</h2>${[5,4,3,2,1].map(s => bar(s + " ★", d["s" + s], n)).join("")}</div>
    <div class="card"><h2>Reasons for rating</h2>${reasons ? reasonRows || `<p class="muted">No data yet.</p>` : `<p class="muted">Shown in the Monthly and Lifetime views.</p>`}</div></div>
    <div class="card"><h2>${title}</h2><div class="cols" style="gap:${days.length > 7 ? 2 : 10}px">${days.map((day, i) => `<div>${per[i].total || (days.length > 7 ? "" : 0)}<i style="height:${(per[i].total || 0) / max * 80}%"></i>${days.length > 7 ? (i % 5 ? "&nbsp;" : i + 1) : day.slice(5)}</div>`).join("")}</div></div>`;
}
$("period").onclick = e => { const p = e.target.dataset.p; if (!p) return; period = p;
  [...$("period").children].forEach(b => b.classList.toggle("on", b === e.target));
  $("month").classList.toggle("hide", p !== "month"); $("month").value ||= istDay(Date.now()).slice(0, 7); dashboard(); };
$("month").onchange = dashboard;

/* ---------- complaint alert ---------- */
let audio;
// browsers allow sound only after the page has been tapped once
addEventListener("pointerdown", () => { audio ||= new AudioContext(); audio.resume(); });
function beep() {
  if (!audio) return;
  [0, .25].forEach(t => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = .15;
    o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .15); });
}
// sirf naya aaya feedback (feed.js sunta hai)
function newFeedback(fresh, gap) {
  if (!fresh.length) return;
  memo.clear(); openCount = null; months = {};
  // bahut zyada ek saath aaye (gap) to Firebase se poora milao
  extra.sync(gap ? null : fresh); syncSheet(gap ? null : fresh); slide = 0; drawLatest();
  const bad = fresh.filter(r => r.rating < 4).sort((a, b) => at(b) - at(a));
  if (bad.length) {
    const r = bad[0];
    $("alertText").textContent = `${r.rating}★ from ${r.customer_name || "a guest"}: ${r.message.slice(0, 120)}` + (bad.length > 1 ? ` (+${bad.length - 1} more)` : "");
    $("alert").classList.remove("hide"); document.title = "New complaint"; beep(); dashboard();
  }
  if (listReady && !page) { cursors = [[]]; load(); } // bina likha hua note mitaye
}
let slide = 0;
const closeAlert = () => { $("alert").classList.add("hide"); document.title = "RestoFeed"; };
$("alertClose").onclick = closeAlert;
$("alertView").onclick = () => { closeAlert(); ["q","fr","from","to"].forEach(i => $(i).value = "");
  document.querySelector("[data-t=list]").click(); document.querySelector("[data-c=action]").click(); };

/* ---------- latest feedback carousel ---------- */
const latestRows = () => feed.latest(5);
function drawLatest() {
  const list = latestRows(), box = $("latest");
  box.classList.toggle("hide", !list.length);
  if (!list.length) return;
  slide = (slide + list.length) % list.length;
  const r = list[slide];
  box.innerHTML = `<h2>Latest feedback</h2><div class="carousel"><button type="button" class="arrow" data-go="-1" aria-label="Previous">‹</button>${card(r, true)}<button type="button" class="arrow" data-go="1" aria-label="Next">›</button></div>
    <div class="dots">${list.map((_, i) => `<i class="${i === slide ? "on " + (r.rating < 4 ? "neg" : "") : ""}"></i>`).join("")}</div>`;
  visits(box, [r]);
}
$("latest").onclick = e => {
  if (e.target.dataset.go) { slide += +e.target.dataset.go; return drawLatest(); }
  if (e.target.dataset.a !== "more") return;
  const more = e.target.closest("[data-id]").querySelector(".more"), show = more.classList.contains("hide");
  more.classList.toggle("hide", !show); e.target.textContent = show ? "Close details" : "View details";
};
$("rBtn").onclick = async () => {
  $("rBtn").disabled = true;
  try { await extra.report($("rMonth").value || istDay(Date.now()).slice(0, 7)); } catch (x) { alert("Could not make the report: " + x.message); }
  $("rBtn").disabled = false;
};

/* ---------- feedback list: 10 per page, cursor pagination ---------- */
let chip = "", page = 0, cursors = [[]], listReady = false, rows = [], total = 0, turn = 0;
const memo = new Map(); // dekhe hue pages: dobara Firebase se nahi
const open_ = new Set();
// null = in filters se koi result ho hi nahi sakta
function filters() {
  const c = [], fr = $("fr").value, q = searchTerm($("q").value.trim()), from = $("from").value, to = $("to").value;
  let ratings = null;
  const only = a => ratings = ratings ? ratings.filter(x => a.includes(x)) : a;
  if (chip === "negative" || chip === "action" || fr === "low") only(LOW);
  if (fr === "high") only([4, 5]);
  if (ratings && !ratings.length) return null;
  if (ratings) c.push(where("rating", "in", ratings));
  if (chip === "action") c.push(where("status", "in", ["New", "In progress"]));
  else if (STATUSES.includes(chip)) c.push(where("status", "==", chip));
  if (q) c.push(where("search", "array-contains", q));
  if (from) c.push(where("feedback_date", ">=", Timestamp.fromDate(istStart(from))));
  if (to) c.push(where("feedback_date", "<=", Timestamp.fromDate(istEnd(to))));
  return c;
}
const listQuery = (db, c, after, n) => query(collection(db, "feedback"), ...c, orderBy("feedback_date", "desc"), ...(after ? [startAfter(after)] : []), limit(n));
const count = async c => (await Promise.all(src.map(s => getCountFromServer(query(collection(s.db, "feedback"), ...c))))).reduce((a, x) => a + x.data().count, 0);
const filterKey = () => JSON.stringify([chip, $("fr").value, $("q").value.trim(), $("from").value, $("to").value]);
const plain = c => c && !c.length;
async function resetList() {
  page = 0; cursors = [[]]; total = 0; listReady = true; open_.clear(); $("items").innerHTML = "";
  await load();
  const c = filters(); if (!c) return;
  const key = filterKey();
  try {
    // bina filter: stats se ginti (koi extra read nahi)
    total = plain(c) ? life.total || 0 : memo.has("n" + key) ? memo.get("n" + key) : await count(c);
    memo.set("n" + key, total); pager();
  } catch (x) { console.warn(x); }
}
let hasNext = false;
function pager() {
  $("pageNo").textContent = `Page ${page + 1}` + (total ? ` of ${Math.max(page + 1, Math.ceil(total / PAGE))}` : "");
  $("prev").disabled = !page; $("next").disabled = !hasNext;
}
// filter wale page: har project se 1 extra document, phir date se milakar 10; cursor har project ka alag
async function filtered(c) {
  const key = filterKey() + page;
  if (memo.has(key)) return memo.get(key);
  const here = cursors[page] || [];
  const lists = await Promise.all(src.map(async (s, i) => (await getDocs(listQuery(s.db, c, here[i], PAGE + 1))).docs));
  const groups = new Map();
  lists.flatMap((docs, n) => docs.map(d => ({ d, n, r: { id: d.id, ...d.data({ serverTimestamps: "estimate" }), _s: n } })))
    .sort((a, b) => at(b.r) - at(a.r))
    .forEach(x => groups.has(x.r.id) ? groups.get(x.r.id).push(x) : groups.set(x.r.id, [x]));
  const all = [...groups.values()], shown = all.slice(0, PAGE), next = [...here];
  shown.flat().forEach(x => next[x.n] = x.d);
  const out = { rows: shown.map(g => g[0].r), hasNext: all.length > PAGE, next };
  memo.set(key, out);
  return out;
}
async function load() {
  const me = ++turn, c = filters();
  try {
    const out = !c ? { rows: [], hasNext: false } : plain(c) ? await feed.page(page, PAGE) : await filtered(c);
    if (me !== turn) return;
    if (out.next) cursors[page + 1] = out.next;
    rows = out.rows; hasNext = out.hasNext; render();
  } catch (x) { $("items").innerHTML = `<div class="card">Could not load: ${esc(x.message)}</div>`; }
}
$("prev").onclick = () => { page--; $("items").innerHTML = ""; load(); scrollTo(0, 0); };
$("next").onclick = () => { $("next").disabled = true; page++; $("items").innerHTML = ""; load(); scrollTo(0, 0); };

const tel = p => p.replace(/[^\d+]/g, "");
// 10-digit numbers are treated as Indian mobiles
const wa = p => { const d = p.replace(/\D/g, ""); return d.length === 10 ? "91" + d : d; };
const apology = r => r.rating < 4 ? "?text=" + encodeURIComponent(`Hello ${r.customer_name || ""}, this is ${cfg.businessName}. We are sorry your experience was not good. We would like to understand what happened and make it right. When can we call you?`) : "";
const when = t => t.toDate().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const ICON_SOURCE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 10v4h3l9 4V6l-9 4H4zM8 14l1 6h3l-1-5M19 9v6"/></svg>`;
const ICON_REASON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 11h4v9H3zM7 11l4-8c2 0 3 1 2.5 3L13 9h6c1.500 0 2.3 1 2 2.500l-1.500 7c-.3 1-1 1.500-2 1.500H7"/></svg>`;
const masked = m => { const d = extra.digits(m); return d ? d.slice(0, 2) + "XXXXXX" + d.slice(-2) : m; };
function card(r, latestOnly) {
  const neg = r.rating < 4, more = !latestOnly && open_.has(r.id), list = r.reasons || [];
  const tags = a => a.map(x => `<span class="tag">${esc(x)}</span>`).join("");
  const time = r.feedback_date.toDate().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  return `<div class="fbc ${neg ? "neg" : ""}" data-id="${esc(r.id)}">
    <div class="fbc-top"><span class="ava">${esc((r.customer_name || "A").trim().charAt(0).toUpperCase() || "A")}</span>
      <div class="who"><b>${esc(r.customer_name || "Anonymous")}</b><small>${r.mobile ? esc(masked(r.mobile)) + " · " : ""}${time}</small></div>
      <div class="fbc-meta"><span data-visit></span><span>${when(r.feedback_date)}</span>${r.table ? `<span>Table ${Number(r.table)}</span>` : ""}<span class="badge ${r.status === "In progress" ? "prog" : esc(r.status)}">${esc(r.status)}</span></div>
      <div class="score"><b>${Number(r.rating)} ★</b>${neg ? "Negative" : "Positive"}</div></div>
    ${r.message ? `<p class="quote">${esc(r.message)}</p>` : ""}
    <div class="fb-row">
      <div class="info">${ICON_SOURCE}<div><small>How did you hear about us?</small>${esc(r.source || "–")}</div></div>
      <div class="info">${ICON_REASON}<div><small>Reason for rating</small>${tags(list.slice(0, 2))}${list.length > 2 ? `<span class="tag">+ ${list.length - 2}</span>` : ""}${list.length ? "" : "–"}</div></div>
      <button class="plainbtn" data-a="more">${more ? "Close details" : "View details"}</button>
    </div>
    <div class="more ${more ? "" : "hide"}">
      <p class="muted">${tags(list)}<br>Mobile: ${esc(r.mobile || "–")} · Served by: ${esc(r.staff_name || "–")} · Date of birth: ${esc(r.dob || "–")} · Anniversary: ${esc(r.anniversary || "–")}</p>
      ${latestOnly ? "" : `<div class="row" style="margin:10px 0"><select data-f="status">${STATUSES.map(s => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select>
      <input data-f="assignee" placeholder="Assigned to" maxlength="80" value="${esc(r.assignee)}"></div>
      <textarea data-f="notes" rows="2" maxlength="2000" placeholder="Notes">${esc(r.notes)}</textarea>
      <div class="acts"><button data-a="save">Save</button></div>`}
    </div>
    ${latestOnly ? "" : `<div class="fbc-foot">${!neg ? `<button data-a="share">Share Online</button>` : `${r.mobile ? `<span class="contact hide"><a class="btn" href="tel:${esc(tel(r.mobile))}">Call</a> <a class="btn" target="_blank" rel="noopener" href="https://wa.me/${wa(r.mobile)}${esc(apology(r))}">WhatsApp</a></span><button data-a="action">Take Action</button>` : ""}`}</div>`}
  </div>`;
}
// "2nd visit": customers list se, har dikhne wale card ke liye
function visits(box, list) {
  list.forEach(async r => {
    if (!extra.digits(r.mobile)) return;
    const n = await extra.visit(r.mobile, at(r)).catch(() => 0);
    const el = box.querySelector(`[data-id="${CSS.escape(r.id)}"] [data-visit]`);
    if (el && n) el.textContent = n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th") + " visit";
  });
}
function render() {
  // keep unsaved notes on screen when the list refreshes
  const drafts = {}, contact = new Set();
  document.querySelectorAll("#items [data-id][data-dirty]").forEach(c => drafts[c.dataset.id] = [...c.querySelectorAll("[data-f]")].map(f => f.value));
  document.querySelectorAll("#items .contact:not(.hide)").forEach(c => contact.add(c.closest("[data-id]").dataset.id));
  $("items").innerHTML = rows.map(r => card(r)).join("") || `<div class="card">No feedback found.</div>`;
  document.querySelectorAll("#items [data-id]").forEach(c => {
    const d = drafts[c.dataset.id];
    if (d) { c.dataset.dirty = 1; c.querySelectorAll("[data-f]").forEach((f, i) => f.value = d[i]); }
    if (contact.has(c.dataset.id)) c.querySelector(".contact")?.classList.remove("hide");
  });
  visits($("items"), rows);
  pager();
}
$("chips").onclick = e => { if (e.target.dataset.c === undefined) return; chip = e.target.dataset.c;
  [...$("chips").children].forEach(b => b.classList.toggle("on", b === e.target)); resetList(); };
let timer;
$("q").oninput = () => { clearTimeout(timer); timer = setTimeout(resetList, 500); };
["fr", "from", "to"].forEach(i => $(i).onchange = resetList);
$("items").oninput = e => { const c = e.target.closest("[data-id]"); if (c) c.dataset.dirty = 1; };
$("items").onclick = async e => {
  const a = e.target.dataset.a; if (!a) return;
  const el = e.target.closest("[data-id]"), r = rows.find(x => x.id === el.dataset.id), ref = doc(src[r._s].db, "feedback", r.id);
  if (a === "more") {
    const show = !open_.has(r.id); show ? open_.add(r.id) : open_.delete(r.id);
    el.querySelector(".more").classList.toggle("hide", !show); e.target.textContent = show ? "Close details" : "View details"; return;
  }
  if (a === "action") return el.querySelector(".contact").classList.toggle("hide");
  if (a === "share") return share(r);
  try {
    if (a !== "save") return;
    const data = Object.fromEntries([...el.querySelectorAll("[data-f]")].map(f => [f.dataset.f, f.value]));
    delete el.dataset.dirty;
    await updateDoc(ref, { ...data, changed: serverTimestamp() });
    Object.assign(r, data); feed.patch(r, data); memo.clear(); openCount = null;
    e.target.textContent = "Saved"; dashboard();
  } catch (x) { alert("Could not save: " + x.message); }
};

/* ---------- Share Online: PNG, mobile number ke bina ---------- */
function wrap(x, text, width) {
  const lines = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (let word of para.split(" ")) {
      while (x.measureText(word).width > width) { // bahut lamba shabd
        let i = word.length; while (i > 1 && x.measureText(word.slice(0, i)).width > width) i--;
        if (line) { lines.push(line); line = ""; }
        lines.push(word.slice(0, i)); word = word.slice(i);
      }
      const t = line ? line + " " + word : word;
      if (x.measureText(t).width > width) { lines.push(line); line = word; } else line = t;
    }
    lines.push(line);
  }
  return lines;
}
function share(r) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), font = (s, w = 400) => `${w} ${s}px system-ui, sans-serif`;
  // message mein likha phone number bhi hata do
  const msg = (r.message || "").replace(/\+?\d(?:[\s().-]*\d){8,}/g, "");
  x.font = font(44, 600);
  let lines = wrap(x, msg, 880); if (lines.length > 14) lines = [...lines.slice(0, 13), lines[13] + " ..."];
  c.width = 1080; c.height = 560 + lines.length * 62;
  x.fillStyle = cfg.color; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#fff"; x.beginPath(); x.roundRect(40, 40, 1000, c.height - 80, 32); x.fill();
  x.textAlign = "center";
  x.fillStyle = "#171a2b"; x.font = font(48, 700); x.fillText(cfg.businessName, 540, 150, 900);
  x.fillStyle = "#ffb020"; x.font = font(84); x.fillText("★".repeat(r.rating), 540, 270);
  x.fillStyle = "#171a2b"; x.font = font(44, 600); lines.forEach((l, i) => x.fillText(l, 540, 360 + i * 62));
  const y = 380 + lines.length * 62;
  x.font = font(36, 700); x.fillText((r.customer_name || "A happy guest").replace(/\d{7,}/g, ""), 540, y, 900);
  x.fillStyle = "#6b7085"; x.font = font(30); x.fillText(r.feedback_date.toDate().toLocaleDateString("en-IN", { dateStyle: "medium" }), 540, y + 56);
  Object.assign(document.createElement("a"), { href: c.toDataURL("image/png"), download: "review-" + istDay(r.feedback_date.toMillis()) + ".png" }).click();
}

/* ---------- CSV: sirf chuni hui date range ---------- */
$("csv").onclick = async () => {
  const problem = extra.span($("from").value, $("to").value);
  if (problem) return alert(problem);
  if (!await askPin("Export feedback")) return;
  const c = filters(), all = [];
  $("csv").disabled = true;
  try {
    for (const source of c ? src : []) for (let after = null; ;) {
      const s = await getDocs(listQuery(source.db, c, after, 500));
      all.push(...s.docs);
      if (s.docs.length < 500) break;
      after = s.docs.at(-1);
    }
    const data = unique(all).map(d => d.data()).sort((a, b) => at(b) - at(a));
    extra.csv([["Date","Rating","Comment","Name","Mobile","Staff","Reasons","Source","DOB","Anniversary","Status","Assigned to","Notes","Table"],
      ...data.map(r => [when(r.feedback_date), r.rating, r.message, r.customer_name, r.mobile, r.staff_name, (r.reasons || []).join("; "), r.source, r.dob, r.anniversary, r.status, r.assignee, r.notes, r.table])],
      `feedback-${$("from").value}-to-${$("to").value}.csv`);
  } catch (x) { alert("Could not export: " + x.message); }
  $("csv").disabled = false;
};

/* ---------- settings ---------- */
function fillSettings() {
  $("sName").value = cfg.businessName; $("sShort").value = cfg.shortName; $("sNeedName").checked = cfg.needName; $("sNeedPhone").checked = cfg.needPhone; $("sColor").value = cfg.color; $("sPlace").value = cfg.placeId;
  $("sAsp").value = cfg.reasons.join("\n"); $("sStaff").checked = cfg.askStaff; $("sAskSource").checked = cfg.askSource;
  $("sSources").value = cfg.sources.join("\n"); $("sRating").value = cfg.ratingStyle; $("sOwnHappy").value = cfg.ownHappy.join("\n"); $("sOwnSad").value = cfg.ownSad.join("\n"); $("sOwnOnly").checked = cfg.ownOnly; $("sQrUrl").value = cfg.qrUrl; $("sStorage").checked = cfg.useStorage;
  $("sLogo").value = ""; $("sNoLogo").checked = false;
  $("sBday").value = cfg.birthdayMsg || extra.MESSAGES.birthday; $("sAnniv").value = cfg.anniversaryMsg || extra.MESSAGES.anniversary;
  $("sTables").value = cfg.tables || ""; $("tablesRow").classList.toggle("hide", !sheet?.tableQr);
}
// logo chhota karke (max 240px)
async function shrink(file) {
  const img = await createImageBitmap(file), s = Math.min(1, 240 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * s), height: Math.round(img.height * s) });
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c;
}
async function saveLogo(file, useStorage) {
  const c = await shrink(file);
  if (!useStorage) return c.toDataURL("image/webp", .8);
  const { getStorage, ref, uploadBytes, getDownloadURL } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js");
  const blob = await new Promise(ok => c.toBlob(ok, "image/webp", .8));
  const target = ref(getStorage(app), "restaurant-logos/logo");
  await uploadBytes(target, blob, { contentType: blob.type });
  return getDownloadURL(target);
}
$("pinChange").onsubmit = async e => {
  e.preventDefault();
  const pin = $("newPin").value;
  if (!validPin(pin) || pin !== $("newPin2").value) return $("pinChangeMsg").textContent = "Enter the same 4 to 8 digits in both boxes.";
  if (!await askPin("Change the Owner PIN. Enter the current PIN.")) return;
  try { await changePin(pin); $("pinChange").reset(); $("pinChangeMsg").textContent = "PIN changed."; }
  catch (x) { $("pinChangeMsg").textContent = "Could not change: " + x.message; }
};
const lines = id => $(id).value.split("\n").map(x => x.trim().slice(0, 150)).filter(Boolean).slice(0, 10);
$("settings").onsubmit = async e => {
  e.preventDefault(); $("saveMsg").textContent = "";
  if (!await askPin("Save settings")) return;
  $("saveMsg").textContent = "Saving...";
  try {
    const useStorage = $("sStorage").checked, file = $("sLogo").files[0];
    // Storage band karne par Storage wala logo URL hata do
    let logo = !useStorage && cfg.logo.startsWith("http") ? "" : cfg.logo;
    if ($("sNoLogo").checked) logo = ""; else if (file) logo = await saveLogo(file, useStorage);
    const data = { businessName: $("sName").value.trim(), shortName: $("sShort").value.trim(), needName: $("sNeedName").checked, needPhone: $("sNeedPhone").checked, color: $("sColor").value, placeId: cleanPlace($("sPlace").value), logo,
      reasons: cleanList($("sAsp").value, 8), askStaff: $("sStaff").checked, askSource: $("sAskSource").checked,
      sources: cleanList($("sSources").value, 12), ratingStyle: $("sRating").value, ownHappy: lines("sOwnHappy"), ownSad: lines("sOwnSad"), ownOnly: $("sOwnOnly").checked, qrUrl: $("sQrUrl").value.trim(), useStorage,
      birthdayMsg: $("sBday").value.trim(), anniversaryMsg: $("sAnniv").value.trim(), tables: Math.min(200, Math.max(0, parseInt($("sTables").value, 10) || 0)) };
    await setDoc(doc(db, "settings", "profile"), data, { merge: true });
    cfg = { ...cfg, ...data }; fillSettings(); brand(); drawQr(); account(cfg.businessName, src[0].auth.currentUser.email, cfg.logo);
    $("saveMsg").textContent = "Saved.";
  } catch (x) { $("saveMsg").textContent = "Could not save: " + x.message; }
};

/* ---------- QR ---------- */
const baseUrl = () => cfg.qrUrl || (sheet?.slug ? new URL(`../../../${sheet.slug}/`, location.href).href : `https://${config.projectId}.web.app/`);
// table wale QR mein link ke saath ?t=5
function qrUrl(table = +$("tableSel").value || 0) {
  if (!table) return baseUrl();
  const u = new URL(baseUrl()); u.searchParams.set("t", table); return u.href;
}
const qrTitle = () => cfg.businessName + (+$("tableSel").value ? " - Table " + $("tableSel").value : "");
function fillTables() {
  const n = sheet?.tableQr ? cfg.tables || 0 : 0, now = +$("tableSel").value || 0;
  $("tableBox").classList.toggle("hide", !n);
  $("tableSel").innerHTML = `<option value="">Common QR (no table)</option>` + [...Array(n)].map((_, i) => `<option value="${i + 1}">Table ${i + 1}</option>`).join("");
  if (now <= n) $("tableSel").value = now || "";
  // admin ke diye stand designs: "Print all tables" inhi mein chhapta hai
  const mine = STANDS.filter(s => sheet?.stands?.includes(s.id)), was = $("tableDesign").value;
  $("tableDesign").innerHTML = mine.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("") + `<option value="">Simple QR</option>`;
  if (mine.some(s => s.id === was) || (was === "" && $("tableDesign").dataset.picked)) $("tableDesign").value = was;
  $("tableDesign").closest("label").classList.toggle("hide", !mine.length);
}
function drawQr() {
  fillTables(); paintQr();
}
$("tableSel").onchange = () => paintQr();
$("tableDesign").onchange = e => { e.target.dataset.picked = 1; };
$("printTables").onclick = async e => {
  const w = window.open(""); if (!w) return alert("Allow pop-ups to print."); // click ke turant baad hi khul sakta hai
  const id = $("tableDesign").value, total = cfg.tables || 0, btn = e.currentTarget, label = btn.textContent;
  if (!id) {
    const pages = [...Array(total)].map((_, i) => `<div style="page-break-after:always;text-align:center;font-family:sans-serif"><h1>${esc(cfg.businessName)}</h1><h2>Table ${i + 1}</h2><img src="${bigQr(i + 1)}" style="width:80mm"><p>Scan to share your feedback</p><small>Powered by <b style="color:#021E42">Resto</b><b style="color:#02B282">Feed</b></small></div>`).join("");
    w.document.write(`<body>${pages}</body>`); w.document.close(); setTimeout(() => w.print(), 400);
    return;
  }
  btn.disabled = true;
  try {
    const pages = [];
    for (let t = 1; t <= total; t++) { // ek-ek karke, taaki phone atke nahi
      if (w.closed) return;
      btn.textContent = w.document.body.textContent = `Making table ${t} of ${total}...`;
      pages.push(await png(id, { name: cfg.businessName, logo: cfg.logo, qr: bigQr(t), table: t }));
    }
    w.document.open();
    w.document.write(`<style>@page{size:100mm 150mm;margin:0}body{margin:0}img{width:100mm;height:150mm;display:block;break-after:page}img:last-child{break-after:auto}</style>${pages.map(p => `<img src="${p}">`).join("")}`);
    w.document.close();
    await Promise.all([...w.document.images].map(i => i.decode().catch(() => {})));
    w.print();
  } catch (x) { w.close(); alert("Could not make the design: " + (x.message || "please try again.")); }
  finally { btn.disabled = false; btn.textContent = label; }
};
function paintQr() {
  $("qrNote").textContent = isOpen(license) ? "Customers scan this code to share feedback." : "The form is closed right now, so scanning this code will not accept feedback.";
  $("qrList").innerHTML = `<div class="card" style="text-align:center"><h2>${esc(qrTitle())}</h2><div class="qr"></div><p class="muted" style="word-break:break-all">${esc(qrUrl())}</p>
    <div class="row"><button data-a="dl">Download</button><button class="alt" data-a="print">Print</button></div></div>`;
  new QRCode($("qrList").querySelector(".qr"), { text: qrUrl(), width: 240, height: 240 });
  drawStands();
}
/* ---------- QR stands: sirf wahi design jo admin ne is restaurant ko diye ---------- */
// print ke liye bada QR, safed border ke saath
function bigQr(table) {
  const box = document.createElement("div");
  new QRCode(box, { text: qrUrl(table), width: 960, height: 960 });
  const c = document.createElement("canvas"); c.width = c.height = 1040;
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 1040, 1040); x.drawImage(box.querySelector("canvas"), 40, 40, 960, 960);
  return c.toDataURL();
}
function drawStands() {
  const mine = STANDS.filter(s => sheet?.stands?.includes(s.id));
  $("standList").replaceChildren();
  if (!mine.length) return;
  const info = { name: cfg.businessName, logo: cfg.logo, qr: bigQr(), table: +$("tableSel").value || 0 };
  for (const s of mine) {
    const card = document.createElement("div");
    card.className = "card"; card.style.textAlign = "center"; card.dataset.stand = s.id;
    card.innerHTML = `<h2>${esc(s.name)}</h2><div class="row" style="justify-content:center;margin-top:10px"><button data-s="dl">Download</button><button class="alt" data-s="print">Print</button></div>`;
    card.querySelector("h2").after(thumb(s.id, 220, info));
    $("standList").append(card);
  }
}
$("standList").onclick = async e => {
  const action = e.target.dataset.s; if (!action) return;
  const id = e.target.closest("[data-stand]").dataset.stand;
  const w = action === "print" ? window.open("") : null; // click ke turant baad hi khul sakta hai
  if (action === "print" && !w) return alert("Allow pop-ups to print.");
  e.target.disabled = true;
  try {
    const img = await png(id, { name: cfg.businessName, logo: cfg.logo, qr: bigQr(), table: +$("tableSel").value || 0 });
    if (action === "dl") Object.assign(document.createElement("a"), { href: img, download: `qr-stand-${id}${+$("tableSel").value ? "-table-" + $("tableSel").value : ""}-10x15cm.png` }).click();
    else { w.document.write(`<style>@page{size:100mm 150mm;margin:0}body{margin:0}img{width:100mm;height:150mm;display:block}</style><img src="${img}" onload="print()">`); w.document.close(); }
  } catch (x) { w?.close(); alert("Could not make the design: " + (x.message || "please try again.")); }
  e.target.disabled = false;
};
$("qrList").onclick = e => { const a = e.target.dataset.a; if (!a) return;
  const c = document.createElement("canvas"); c.width = c.height = 280;
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 280, 280); x.drawImage($("qrList").querySelector("canvas"), 20, 20, 240, 240);
  const img = c.toDataURL();
  if (a === "dl") return Object.assign(document.createElement("a"), { href: img, download: "qr-" + qrTitle().replace(/[^\p{L}\p{N}]+/gu, "-") + ".png" }).click();
  const w = window.open(""); if (!w) return alert("Allow pop-ups to print.");
  w.document.write(`<body style="text-align:center;font-family:sans-serif"><h1>${esc(qrTitle())}</h1><h2>Scan to share your feedback</h2><img src="${img}" onload="print()"><p>Powered by <b style="color:#021E42">Resto</b><b style="color:#02B282">Feed</b></p></body>`); w.document.close(); };
