// Customers, Surprise (birthday/anniversary), Table QR aur Monthly report
import { doc, collection, getDoc, getDocs, setDoc, writeBatch, query, where, orderBy, limit, startAfter, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, istDay, istStart, istEnd } from "./common.js";
import { load as cached, save } from "./cache.js";
import { askPin } from "./pin.js";
import * as offers from "./offers.js";

const $ = id => document.getElementById(id);
// ctx: { src(), db(), cfg(), sheet() }
let ctx;
export const digits = m => { const d = String(m || "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
let stores = [], known = new Map(), soon = null, ready = null, syncing = null, syncError = "";
// seen: "kitvi baar" ke liye har number ki visit ki tareekhein (browser mein)
let seen = {}, queue = [], full = false, caughtUp = false, firstMeta = null;
const keepSeen = () => save("seen", seen);
const PAGE = 10;

// kai projects ka ek hi customer: sab jodo (naya wala jeetega)
function merge(a, b) {
  if (!a) return { ...b };
  const [old, neu] = (b.updated || 0) >= (a.updated || 0) ? [a, b] : [b, a];
  const out = { ...old, ...Object.fromEntries(Object.entries(neu).filter(([, v]) => v !== "" && v != null)) };
  out.times = [...new Set([...(a.times || []), ...(b.times || [])])].sort((x, y) => x - y);
  out.last = Math.max(a.last || 0, b.last || 0);
  if (a.codes || b.codes) out.codes = { ...a.codes, ...b.codes };
  if (a.mkt || b.mkt) out.mkt = { ...a.mkt, ...b.mkt };
  ["sentB", "sentA"].forEach(k => { const v = Math.max(a[k] || 0, b[k] || 0); if (v) out[k] = v; });
  return out;
}
function record(c) {
  const times = c.times || [];
  return { name: c.name || "", lname: (c.name || "").toLowerCase().trim(), mobile: c.mobile, dob: c.dob || "", anniversary: c.anniversary || "",
    bday: (c.dob || "").slice(5), anniv: (c.anniversary || "").slice(5), times, last: c.last || times.at(-1) || Date.now(),
    updated: c.updated || Date.now(), deleted: !!c.deleted, codes: c.codes || {}, mkt: c.mkt || {}, ...(c.sentB && { sentB: c.sentB }), ...(c.sentA && { sentA: c.sentA }) };
}
const col = i => collection(ctx.src()[i].db, "customers");
// purana storage padhne mein dikkat ho to chhod do; likhne wale mein ho to batao
const read = (q, i) => getDocs(q).then(s => s.docs, x => { if (i === 0) throw x; return []; });
const keep = i => save("cu:" + i, stores[i]);
const keepSoon = () => soon && save("soon", { key: soon.key, list: [...soon.map.values()] });
const inSoon = c => !c.deleted && (soon.days.has(c.bday) || soon.days.has(c.anniv));
// ek customer badla: yaad rakhi sab jagah badlo
function apply(c, i = 0) {
  known.set(c.mobile, merge(known.get(c.mobile), c));
  seen[c.mobile] = known.get(c.mobile).times; keepSeen();
  const s = stores[i];
  if (s && (!s.more || c.last >= s.floor || s.items[c.mobile])) { s.items[c.mobile] = c; keep(i); }
  if (soon) { const m = merge(soon.map.get(c.mobile), c); if (inSoon(m)) soon.map.set(c.mobile, m); else soon.map.delete(c.mobile); keepSoon(); }
}
async function write(c) {
  const next = record({ ...c, updated: Date.now() });
  await setDoc(doc(ctx.db(), "customers", next.mobile), next);
  apply(next);
  return next;
}
export async function customer(mobile) {
  if (known.has(mobile)) return known.get(mobile);
  const found = (await Promise.all(ctx.src().map(s => getDoc(doc(s.db, "customers", mobile)).catch(() => null))))
    .map(x => x?.data()).filter(Boolean).reduce(merge, null);
  known.set(mobile, found);
  if (found) { seen[mobile] = found.times; keepSeen(); }
  return found;
}
// kitvi baar aaya
export async function visit(mobile, time) {
  await ready; await syncing;
  const m = digits(mobile);
  const times = known.has(m) ? known.get(m)?.times : seen[m] || (await customer(m))?.times;
  return (times || []).filter(t => t <= time + 1000).length;
}

/* ---------- shuru mein: browser ka data + Firebase se sirf badla hua ---------- */
async function open() {
  const meta = doc(ctx.db(), "meta", "customers"), m = (await getDoc(meta)).data() || {};
  firstMeta = m;
  // browser ki ginti tabhi sahi maano jab customers ka data bhi browser mein ho (neeche "badle hue" se taaza hoti hai)
  if (ctx.src().every((_, i) => cached("cu:" + i)?.items)) seen = { ...cached("seen"), ...seen };
  // ek baar: purane records mein naye khane (last, lname) bharo
  if (m.v !== 2) {
    const all = new Map();
    for (let i = 0; i < ctx.src().length; i++) (await read(col(i), i)).forEach(d => all.set(d.id, merge(all.get(d.id), d.data())));
    const list = [...all.values()];
    for (let i = 0; i < list.length; i += 400) {
      const b = writeBatch(ctx.db());
      list.slice(i, i + 400).forEach(c => b.set(doc(ctx.db(), "customers", c.mobile), record({ ...c, updated: Date.now() })));
      await b.commit();
    }
    await setDoc(meta, { v: 2 }, { merge: true });
  }
  for (let i = 0; i < ctx.src().length; i++) {
    let s = cached("cu:" + i);
    if (!s?.items) {
      const rows = (await read(query(col(i), orderBy("last", "desc"), limit(PAGE + 1)), i)).map(d => d.data());
      s = { items: Object.fromEntries(rows.map(c => [c.mobile, c])), floor: rows.at(-1)?.last || 0, more: rows.length === PAGE + 1, since: Date.now() - 60000 };
      stores[i] = s;
    } else {
      stores[i] = s;
      const rows = (await read(query(col(i), where("updated", ">", s.since), orderBy("updated"), limit(500)), i)).map(d => d.data());
      rows.forEach(c => apply(c, i));
      s.since = Math.max(s.since, ...rows.map(c => c.updated));
    }
    Object.values(s.items).forEach(c => { known.set(c.mobile, merge(known.get(c.mobile), c)); seen[c.mobile] = known.get(c.mobile).times; });
    keep(i);
  }
  keepSeen();
}

// naye feedback se customers. shuru mein Firebase se chhoote hue; baad mein live aaye rows hi
export function sync(rows) {
  if (rows) queue.push(...rows); else full = true;
  return syncing ||= (ready || Promise.resolve()).then(drain).then(() => syncError = "", x => { console.warn(x);
    caughtUp = false; full = false; queue = [];
    syncError = x.code === "permission-denied" ? "Publish the new Firestore rules for this restaurant to use Customers and Surprise (see SETUP.md)." : "Customers could not be updated: " + x.message; })
    .finally(() => syncing = null);
}
async function drain() {
  while (full || queue.length) {
    if (full || !caughtUp) { full = false; queue = []; caughtUp = false; await run(); caughtUp = true; }
    else await live(queue.splice(0));
  }
}
const same = (a, b) => !!a && ["name", "dob", "anniversary", "deleted"].every(k => (a[k] || "") === (b[k] || "")) && (a.times || []).join() === (b.times || []).join();
const meta = () => doc(ctx.db(), "meta", "customers");
function visitOf(found, r) {
  const mobile = digits(r.mobile), time = r.feedback_date?.toMillis();
  if (mobile) found.set(mobile, merge(found.get(mobile), { mobile, name: r.customer_name, dob: r.dob, anniversary: r.anniversary, times: [time], last: time, updated: time }));
}
async function run() {
  const m = firstMeta || (await getDoc(meta())).data(); firstMeta = null;
  const since = m?.since || 0;
  const found = new Map(); let newest = since;
  for (const s of ctx.src()) for (let after = null; ;) {
    const snap = await getDocs(query(collection(s.db, "feedback"), where("feedback_date", ">", Timestamp.fromMillis(since)), orderBy("feedback_date"), ...(after ? [startAfter(after)] : []), limit(200)));
    for (const d of snap.docs) {
      const r = d.data(), time = r.feedback_date?.toMillis();
      if (!time) continue;
      newest = Math.max(newest, time); visitOf(found, r);
    }
    if (snap.docs.length < 200) break;
    after = snap.docs.at(-1);
  }
  await record_(found, since, newest);
}
async function live(rows) {
  const since = (await getDoc(meta())).data()?.since || 0;
  const found = new Map(); let newest = since;
  for (const r of rows) {
    const time = r.feedback_date?.toMillis(), mobile = digits(r.mobile);
    if (!time) continue;
    if (time > since) { newest = Math.max(newest, time); visitOf(found, r); }
    // doosre phone ne gin liya: purani ginti bhool jao, zarurat par dobara padhenge
    else if (mobile && !known.get(mobile)?.times?.includes(time)) { known.delete(mobile); delete seen[mobile]; keepSeen(); }
  }
  await record_(found, since, newest);
}
async function record_(found, since, newest) {
  for (const [mobile, c] of found) {
    const old = await customer(mobile);
    const fresh = (c.times || []).some(t => !old?.times?.includes(t));
    if (!fresh) continue; // ye visit pehle se gini hui hai
    const next = merge(old, { ...c, deleted: false });
    if (!same(old, next)) await write(next);
  }
  if (newest > since) await setDoc(meta(), { since: newest }, { merge: true });
}

/* ---------- Customers tab: ek page par 10 ---------- */
let page = 0, searched = new Map(), editing = "";
const day = d => d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
function visible() {
  const map = new Map();
  stores.forEach(s => Object.values(s.items).forEach(c => { if (!s.more || c.last >= s.floor) map.set(c.mobile, merge(map.get(c.mobile), c)); }));
  return [...map.values()].filter(c => !c.deleted).sort((a, b) => b.last - a.last);
}
async function pageRows(p) {
  for (;;) {
    const list = visible(), i = stores.findIndex(s => s.more);
    if (list.length > (p + 1) * PAGE || i < 0) return { rows: list.slice(p * PAGE, (p + 1) * PAGE), hasNext: list.length > (p + 1) * PAGE };
    const s = stores[i];
    const rows = (await read(query(col(i), orderBy("last", "desc"), startAfter(s.floor), limit(PAGE)), i)).map(d => d.data());
    rows.forEach(c => { s.items[c.mobile] = merge(s.items[c.mobile], c); known.set(c.mobile, merge(known.get(c.mobile), c)); });
    s.floor = rows.at(-1)?.last ?? s.floor; s.more = rows.length === PAGE; keep(i);
  }
}
async function search(q) {
  const mobile = /^[\d\s+\-()]+$/.test(q) ? digits(q) : "";
  if (mobile) { const c = await customer(mobile); return c && !c.deleted ? [c] : []; }
  const low = q.toLowerCase().slice(0, 40);
  if (!searched.has(low)) {
    const map = new Map();
    for (let i = 0; i < ctx.src().length; i++) (await read(query(col(i), where("lname", ">=", low), where("lname", "<=", low + "\uf8ff"), orderBy("lname"), limit(PAGE)), i))
      .forEach(d => map.set(d.id, merge(map.get(d.id), d.data())));
    searched.set(low, [...map.keys()]); map.forEach((c, id) => known.set(id, merge(known.get(id), c)));
  }
  return searched.get(low).map(id => known.get(id)).filter(c => c && !c.deleted);
}
let shown = [], turn = 0;
export async function showCustomers() {
  const me = ++turn;
  if (!shown.length) $("custMsg").textContent = "Loading...";
  try {
    await ready; await syncing; await offers.whenReady();
    const q = $("custQ").value.trim();
    const { rows, hasNext } = q ? { rows: await search(q), hasNext: false } : await pageRows(page);
    if (me !== turn) return;
    shown = rows;
    $("custRows").innerHTML = rows.map(c => `<tr><td>${esc(c.name || "–")}</td><td>${esc(c.mobile)}</td><td>${esc(day(c.dob))}</td><td>${esc(day(c.anniversary))}</td><td>${(c.times || []).length}</td>
      <td style="white-space:nowrap"><button type="button" class="alt" data-edit="${esc(c.mobile)}">Edit</button> <button type="button" class="danger" data-del="${esc(c.mobile)}">Delete</button></td></tr>`).join("") || `<tr><td colspan="6">No customers found.</td></tr>`;
    $("custPage").textContent = q ? "Search results" : `Page ${page + 1}`;
    $("custPrev").disabled = !!q || !page; $("custNext").disabled = !hasNext;
    $("custMsg").textContent = syncError;
  } catch (x) { console.warn(x); $("custMsg").textContent = syncError || "Could not load customers: " + x.message; }
}
function form(c) {
  editing = c?.mobile || "";
  $("custForm").reset(); $("custForm").classList.remove("hide"); $("custFormTitle").textContent = c ? "Edit customer" : "Add customer";
  $("cMobile").readOnly = !!c;
  if (c) { $("cName").value = c.name; $("cMobile").value = c.mobile; $("cDob").value = c.dob || ""; $("cAnniv").value = c.anniversary || ""; }
}
export const waLink = (mobile, text) => `https://wa.me/91${mobile}?text=${encodeURIComponent(text)}`;
export function send(win, url) { if (win) { win.opener = null; win.location.href = url; } else if (!window.open(url, "_blank", "noopener")) location.href = url; }

function wireCustomers() {
  let timer;
  $("custQ").oninput = () => { clearTimeout(timer); timer = setTimeout(() => { page = 0; showCustomers(); }, 500); };
  $("custPrev").onclick = () => { page--; showCustomers(); };
  $("custNext").onclick = () => { page++; showCustomers(); };
  $("custAdd").onclick = () => editing || $("custForm").classList.contains("hide") ? form() : $("custForm").classList.add("hide");
  $("custForm").onsubmit = async e => {
    e.preventDefault();
    const mobile = editing || digits($("cMobile").value);
    if (!mobile) return $("custMsg").textContent = "Enter a 10 digit mobile number.";
    const fields = { name: $("cName").value.trim(), dob: $("cDob").value, anniversary: $("cAnniv").value };
    if (!await askPin(editing ? "Save changes to this customer" : "Add this customer")) return;
    try {
      const old = await customer(mobile);
      await write({ ...old, mobile, ...fields, last: old && !old.deleted ? old.last : Date.now(), deleted: false });
      searched.clear(); $("custForm").classList.add("hide"); editing = ""; page = 0; await showCustomers();
    } catch (x) { $("custMsg").textContent = "Could not save: " + x.message; }
  };
  $("custRows").onclick = async e => {
    const { del, edit } = e.target.dataset, mobile = del || edit;
    if (!mobile) return;
    const c = shown.find(x => x.mobile === mobile);
    if (edit) return form(c);
    if (!await askPin(`Remove ${c.name || mobile} from the customer list. Their feedback is not deleted.`)) return;
    try { await write({ ...c, deleted: true }); searched.clear(); await showCustomers(); }
    catch (x) { $("custMsg").textContent = "Could not delete: " + x.message; }
  };
  $("custExport").onclick = exportCustomers;
}
// ek baar mein zyada se zyada 31 din
export const span = (from, to) => {
  if (!from || !to) return "Choose the From and To dates first.";
  const days = Math.round((istStart(to) - istStart(from)) / 86400000) + 1;
  return days < 1 ? "The From date is after the To date." : days > 31 ? "You can export up to 31 days at a time." : "";
};
export const cell = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
export function csv(rows, name) {
  const blob = new Blob(["\ufeff" + rows.map(l => l.map(cell).join(",")).join("\n")], { type: "text/csv" });
  Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }).click();
}
async function exportCustomers() {
  const from = $("custFrom").value, to = $("custTo").value, problem = span(from, to);
  if (problem) return alert(problem);
  if (!await askPin("Export customers")) return;
  try {
    const map = new Map();
    for (let i = 0; i < ctx.src().length; i++) for (let after = null; ;) {
      const docs = await read(query(col(i), where("last", ">=", istStart(from).getTime()), where("last", "<=", istEnd(to).getTime()), orderBy("last"), ...(after ? [startAfter(after)] : []), limit(500)), i);
      docs.forEach(d => map.set(d.id, merge(map.get(d.id), d.data())));
      if (docs.length < 500) break;
      after = docs.at(-1);
    }
    const list = [...map.values()].filter(c => !c.deleted).sort((a, b) => b.last - a.last);
    csv([["Name", "Mobile", "Date of birth", "Anniversary", "Visits", "Last visit"], ...list.map(c => [c.name, c.mobile, c.dob, c.anniversary, (c.times || []).length, istDay(c.last)])], `customers-${from}-to-${to}.csv`);
  } catch (x) { alert("Could not export: " + x.message); }
}

/* ---------- Surprise: agle 7 din ke birthday aur anniversary ---------- */
export const MESSAGES = {
  birthday: "Hi {name}, advance Happy Birthday from {restaurant}! Visit us around {date} and enjoy a special offer.",
  anniversary: "Hi {name}, advance Happy Anniversary from {restaurant}! Celebrate with us around {date} and enjoy a special offer."
};
const leap = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
export function upcoming(now = Date.now()) {
  const map = new Map(); // MM-DD -> tareekh
  for (let i = 0; i <= 7; i++) {
    const d = istDay(now + i * 86400000); map.set(d.slice(5), d);
    if (d.slice(5) === "02-28" && !leap(+d.slice(0, 4))) map.set("02-29", d);
  }
  return map;
}
// din mein ek hi baar Firebase se; baad mein browser se
async function coming() {
  const key = istDay(Date.now());
  if (soon?.key === key) return soon;
  const days = upcoming(), stored = cached("soon"), map = new Map();
  if (stored?.key === key) stored.list.forEach(c => map.set(c.mobile, merge(c, known.get(c.mobile) || c)));
  else for (const field of ["bday", "anniv"]) for (let i = 0; i < ctx.src().length; i++)
    (await read(query(col(i), where(field, "in", [...days.keys()])), i)).forEach(d => map.set(d.id, merge(map.get(d.id), d.data())));
  soon = { key, days, map };
  map.forEach((c, id) => { known.set(id, merge(known.get(id), c)); if (c.deleted) map.delete(id); });
  keepSoon();
  return soon;
}

/* ---------- Surprise: sirf offer ke saath. "To send" aur "Sent" ---------- */
let surprises = [], sView = "send";
const shortDate = on => new Date(on + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
export async function showSurprise() {
  if (!soon) $("surpriseMsg").textContent = "Loading...";
  try {
    await ready; await syncing; await offers.whenReady();
    const { days, map } = await coming();
    surprises = [];
    for (const [dayField, label, sent, type] of [["dob", "Birthday", "sentB", "birthday"], ["anniversary", "Anniversary", "sentA", "anniversary"]])
      if (offers.allowed(type)) map.forEach(c => { const on = days.get((c[dayField] || "").slice(5)); if (on) surprises.push({ c, on, label, sent, type, done: c[sent] === +on.slice(0, 4) }); });
    surprises.sort((a, b) => a.on.localeCompare(b.on));
    drawSurprise();
    const missing = [["birthday", "birthday"], ["anniversary", "anniversary"]].filter(([t]) => offers.allowed(t) && !offers.forOccasion(t)).map(x => x[1]);
    $("surpriseMsg").textContent = syncError || (missing.length ? `Set a ${missing.join(" and ")} offer in the Offers tab to send messages.` : "");
  } catch (x) { console.warn(x); $("surpriseMsg").textContent = syncError || "Could not load: " + x.message; }
}
function counts(prefix, todo, done, view) {
  $(prefix + "Todo").textContent = `To send (${todo})`; $(prefix + "Done").textContent = `Sent (${done})`;
  $(prefix + "Todo").classList.toggle("on", view === "send"); $(prefix + "Done").classList.toggle("on", view === "sent");
}
function drawSurprise() {
  const done = surprises.filter(x => x.done).length;
  counts("s", surprises.length - done, done, sView);
  $("surpriseRows").innerHTML = surprises.map((x, n) => (x.done !== (sView === "sent")) ? "" : `<tr><td>${esc(x.c.name || "–")}<br><span class="muted">${esc(x.c.mobile)}</span></td><td>${x.label}</td><td>${esc(shortDate(x.on))}</td>
      <td>${!offers.forOccasion(x.type) ? `<span class="muted">No offer set</span>` : `<button type="button" data-n="${n}">${x.done ? "Resend" : "WhatsApp"}</button>`}</td></tr>`).join("")
    || `<tr><td colspan="4">${sView === "sent" ? "Nothing sent yet." : "Nothing left to send for the next 7 days."}</td></tr>`;
}
function wireSurprise() {
  $("sTodo").onclick = () => { sView = "send"; drawSurprise(); };
  $("sDone").onclick = () => { sView = "sent"; drawSurprise(); };
  $("surpriseRows").onclick = async e => {
    const row = surprises[e.target.dataset.n];
    if (e.target.dataset.n === undefined || !row) return;
    const { c, on, sent, type, done } = row, cfg = ctx.cfg(), offer = offers.forOccasion(type);
    if (!offer) return;
    let win;
    if (done) { // dobara bhejna: PIN
      const ok = await askPin("Send this message again", true); if (!ok) return; win = ok.win;
    } else win = window.open("");
    let text = (cfg[type + "Msg"] || MESSAGES[type]).replaceAll("{name}", c.name || "there").replaceAll("{restaurant}", cfg.businessName).replaceAll("{date}", shortDate(on));
    try {
      const who = await customer(c.mobile) || c, out = await offers.link(offer, who, `${offer.id}-${on}`, on);
      await write({ ...who, codes: { ...who.codes, [out.key]: out.code }, [sent]: +on.slice(0, 4) });
      send(win, waLink(c.mobile, text + "\n" + out.url)); await showSurprise();
    } catch (x) { win?.close(); $("surpriseMsg").textContent = "Could not send: " + x.message; }
  };
}

/* ---------- Marketing: Special / Custom offer. Load hue customers, ya last visit ka filter ---------- */
let mPage = 0, mView = "send", mRange = null, mRows = [], mTurn = 0;
const filteredStores = new Map(); // filter ke dekhe hue page dobara Firebase se nahi
async function rangeRows(p) {
  const key = mRange.from + "|" + mRange.to;
  if (!filteredStores.has(key)) filteredStores.set(key, ctx.src().map(() => ({ items: {}, floor: null, more: true })));
  const state = filteredStores.get(key);
  const bounds = [where("last", ">=", mRange.from ? istStart(mRange.from).getTime() : 0), where("last", "<=", mRange.to ? istEnd(mRange.to).getTime() : 4e12)];
  for (;;) {
    const map = new Map();
    state.forEach(s => Object.values(s.items).forEach(c => { if (!s.more || c.last >= s.floor) map.set(c.mobile, merge(c, known.get(c.mobile) || c)); }));
    const list = [...map.values()].filter(c => !c.deleted).sort((a, b) => b.last - a.last), i = state.findIndex(s => s.more);
    if (list.length > (p + 1) * PAGE || i < 0) return { rows: list.slice(p * PAGE, (p + 1) * PAGE), hasNext: list.length > (p + 1) * PAGE };
    const s = state[i], n = s.floor === null ? PAGE + 1 : PAGE;
    const rows = (await read(query(col(i), ...bounds, orderBy("last", "desc"), ...(s.floor === null ? [] : [startAfter(s.floor)]), limit(n)), i)).map(d => d.data());
    rows.forEach(c => { s.items[c.mobile] = c; known.set(c.mobile, merge(known.get(c.mobile), c)); });
    s.floor = rows.at(-1)?.last ?? s.floor; s.more = rows.length === n;
  }
}
const mOffer = () => offers.marketing().find(o => o.id === $("mOffer").value);
export async function showMarketing() {
  const me = ++mTurn;
  $("mktMsg").textContent = "Loading...";
  try {
    await ready; await syncing; await offers.whenReady();
    const list = offers.marketing(), now = $("mOffer").value;
    $("mOffer").innerHTML = list.map(o => `<option value="${esc(o.id)}">${esc(o.title)}</option>`).join("");
    if (list.some(o => o.id === now)) $("mOffer").value = now;
    const { rows, hasNext } = mRange ? await rangeRows(mPage) : await pageRows(mPage);
    if (me !== mTurn) return;
    mRows = rows.map(c => merge(c, known.get(c.mobile) || c)).filter(c => !c.deleted);
    drawMarketing();
    $("mPageNo").textContent = `Page ${mPage + 1}`; $("mPrev").disabled = !mPage; $("mNext").disabled = !hasNext;
    $("mktMsg").textContent = !list.length ? "Create a Special or Custom offer in the Offers tab to send messages." : syncError;
  } catch (x) { console.warn(x); $("mktMsg").textContent = "Could not load: " + x.message; }
}
function drawMarketing() {
  const offer = mOffer(), sent = c => !!(offer && c.mkt?.[offer.id]), done = mRows.filter(sent).length;
  counts("m", mRows.length - done, done, mView);
  $("mktRows").innerHTML = mRows.filter(c => sent(c) === (mView === "sent")).map(c => `<tr><td>${esc(c.name || "–")}<br><span class="muted">${esc(c.mobile)}</span></td><td>${esc(day(istDay(c.last)))}</td>
      <td>${offer ? `<button type="button" data-m="${esc(c.mobile)}">${sent(c) ? "Resend" : "WhatsApp"}</button>` : ""}</td></tr>`).join("")
    || `<tr><td colspan="3">${mView === "sent" ? "Nothing sent on this page." : "No customers left on this page."}</td></tr>`;
}
function monthsAgo(n) {
  const d = new Date(istDay(Date.now()) + "T00:00:00Z"), date = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() - n); if (d.getUTCDate() !== date) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
function wireMarketing() {
  const apply = () => { const from = $("mFrom").value, to = $("mTo").value; mRange = from || to ? { from, to } : null; mPage = 0; showMarketing(); };
  $("mTodo").onclick = () => { mView = "send"; drawMarketing(); };
  $("mDone").onclick = () => { mView = "sent"; drawMarketing(); };
  $("mOffer").onchange = drawMarketing;
  $("mShow").onclick = apply;
  $("mClear").onclick = () => { $("mFrom").value = $("mTo").value = ""; apply(); };
  $("m3").onclick = () => { $("mFrom").value = ""; $("mTo").value = monthsAgo(3); apply(); };
  $("m6").onclick = () => { $("mFrom").value = ""; $("mTo").value = monthsAgo(6); apply(); };
  $("mPrev").onclick = () => { mPage--; showMarketing(); };
  $("mNext").onclick = () => { $("mNext").disabled = true; mPage++; showMarketing(); };
  $("mktRows").onclick = async e => {
    const c = mRows.find(x => x.mobile === e.target.dataset.m), offer = mOffer(), cfg = ctx.cfg();
    if (!c || !offer) return;
    const win = window.open("");
    try {
      const who = await customer(c.mobile) || c, out = await offers.link(offer, who, offer.id);
      const next = await write({ ...who, codes: { ...who.codes, [out.key]: out.code }, mkt: { ...who.mkt, [offer.id]: Date.now() } });
      mRows = mRows.map(x => x.mobile === c.mobile ? merge(x, next) : x);
      send(win, waLink(c.mobile, `Hi ${c.name || "there"}, ${cfg.businessName} has a special offer for you: ${offer.title}\n${out.url}`));
      drawMarketing();
    } catch (x) { win?.close(); $("mktMsg").textContent = "Could not send: " + x.message; }
  };
}

/* ---------- Monthly report PDF ---------- */
// beete mahine ka data ab badalta nahi: ek baar padh kar browser mein rakho
async function reportData(month) {
  const key = `rep:${month}:${ctx.src().map(s => s.db.app?.options.projectId ?? s.db.p).join()}:${!!ctx.sheet()?.tableQr}`;
  const past = month < istDay(Date.now()).slice(0, 7), hit = past && cached(key);
  if (hit) return hit;
  const stats = (await Promise.all(ctx.src().map(s => getDoc(doc(s.db, "stats", month))))).map(x => x.data() || {});
  const tables = {};
  if (ctx.sheet()?.tableQr) {
    const [y, m] = month.split("-").map(Number), last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    for (const s of ctx.src()) (await getDocs(query(collection(s.db, "feedback"), where("rating", "in", [1, 2, 3]), where("feedback_date", ">=", Timestamp.fromDate(istStart(month + "-01"))),
      where("feedback_date", "<=", Timestamp.fromDate(istEnd(last))), orderBy("feedback_date", "desc"), limit(500)))).docs
      .forEach(d => { const t = d.data().table; if (t) tables[t] = (tables[t] || 0) + 1; });
  }
  const out = { stats, tables };
  if (past) save(key, out);
  return out;
}
export async function report(month) {
  const { stats, tables } = await reportData(month);
  const total = k => stats.reduce((a, x) => a + (x[k] || 0), 0);
  const reasons = {};
  stats.forEach(x => Object.entries(x.reasons || {}).forEach(([k, v]) => { const r = reasons[k] ||= { pos: 0, neg: 0 }; r.pos += v.pos || 0; r.neg += v.neg || 0; }));
  const n = total("total"), avg = n ? ([1,2,3,4,5].reduce((a, s) => a + s * total("s" + s), 0) / n).toFixed(1) : "–";
  const top = key => Object.entries(reasons).sort((a, b) => b[1][key] - a[1][key]).find(x => x[1][key] > 0);
  const c = Object.assign(document.createElement("canvas"), { width: 1240, height: 1754 }), x = c.getContext("2d");
  const text = (t, px, py, size = 30, color = "#14233d", weight = 400, max = 1080) => { x.fillStyle = color; x.font = `${weight} ${size}px system-ui, sans-serif`; x.fillText(t, px, py, max); };
  x.fillStyle = "#fff"; x.fillRect(0, 0, 1240, 1754);
  x.fillStyle = "#021E42"; x.fillRect(0, 0, 1240, 220);
  const name = new Date(month + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  text(ctx.cfg().businessName, 80, 105, 52, "#fff", 800); text("Feedback report, " + name, 80, 165, 32, "#9ff0d8");
  [["Total feedback", n], ["Average rating", avg + " ★"], ["Happy customers", n ? Math.round((total("s4") + total("s5")) / n * 100) + "%" : "–"]].forEach(([l, v], i) => {
    x.fillStyle = "#effbf8"; x.fillRect(80 + i * 370, 270, 340, 170); text(l, 105 + i * 370, 320, 26, "#68758b"); text(String(v), 105 + i * 370, 400, 62, "#021E42", 800, 300); });
  const bad = top("neg"), good = top("pos");
  text("Biggest complaint", 80, 520, 26, "#68758b"); text(bad ? `${bad[0]} (${bad[1].neg})` : "None", 80, 572, 40, "#c9202f", 700, 500);
  text("Best thing", 660, 520, 26, "#68758b"); text(good ? `${good[0]} (${good[1].pos})` : "None yet", 660, 572, 40, "#00857A", 700, 500);
  text("Ratings", 80, 670, 36, "#021E42", 800);
  [5,4,3,2,1].forEach((s, i) => { const y = 730 + i * 52, v = total("s" + s); text(s + " ★", 80, y); x.fillStyle = "#eef2f5"; x.fillRect(180, y - 22, 850, 24);
    x.fillStyle = s >= 4 ? "#02B282" : "#c9202f"; x.fillRect(180, y - 22, n ? 850 * v / n : 0, 24); text(String(v), 1060, y); });
  text("Reasons for rating", 80, 1040, 36, "#021E42", 800); text("Positive", 700, 1040, 26, "#00857A", 700); text("Negative", 920, 1040, 26, "#c9202f", 700);
  const rows = Object.entries(reasons).slice(0, 8);
  rows.forEach(([k, v], i) => { const y = 1100 + i * 48; text(k, 80, y, 30, "#14233d", 400, 580); text(String(v.pos), 740, y); text(String(v.neg), 960, y); });
  if (!rows.length) text("No data for this month.", 80, 1100, 28, "#68758b");
  const worst = Object.entries(tables).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (worst.length) { text("Low ratings by table", 80, 1530, 36, "#021E42", 800); text(worst.map(([t, v]) => `Table ${t}: ${v}`).join("   "), 80, 1590, 30); }
  [["Powered by ", "#68758b", 400], ["Resto", "#021E42", 800], ["Feed", "#02B282", 800]].reduce((px, [t, color, weight]) => { text(t, px, 1700, 24, color, weight); return px + x.measureText(t).width; }, 80);
  await load("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", () => window.jspdf);
  const pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
  pdf.addImage(c.toDataURL("image/jpeg", .92), "JPEG", 0, 0, 210, 297);
  pdf.save(`report-${month}.pdf`);
}
const load = (src, ready) => ready() ? Promise.resolve() : new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"),
  { src, onload: ok, onerror: () => no(new Error("Could not load. Check your internet.")) })));

export function init(context) {
  ctx = context; known = new Map(); stores = []; soon = null; syncError = "";
  seen = {}; queue = []; full = false; caughtUp = false; firstMeta = null;
  wireCustomers(); wireSurprise(); wireMarketing();
  mPage = 0; mRange = null; filteredStores.clear();
  ready = open().catch(x => { console.warn(x); syncError = x.code === "permission-denied"
    ? "Publish the new Firestore rules for this restaurant to use Customers and Surprise (see SETUP.md)." : "Customers could not be loaded: " + x.message; });
  sync();
}
