// Customers, Surprise (birthday/anniversary), Table QR aur Monthly report
import { doc, collection, getDoc, getDocs, setDoc, deleteDoc, query, where, orderBy, limit, startAfter, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, istDay, istStart, istEnd } from "./common.js";

const $ = id => document.getElementById(id);
// ctx: { src(), db(), cfg(), sheet() }
let ctx;
export const digits = m => { const d = String(m || "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const cache = new Map(); // mobile -> customer
let everyone = null, syncing = null, syncError = "";

// kai projects ka ek hi customer: sab jodo
function merge(a, b) {
  if (!a) return { ...b };
  const newer = (b.updated || 0) >= (a.updated || 0) ? [a, b] : [b, a];
  const out = { ...newer[0], ...Object.fromEntries(Object.entries(newer[1]).filter(([, v]) => v !== "" && v != null)) };
  out.times = [...new Set([...(a.times || []), ...(b.times || [])])].sort((x, y) => x - y);
  ["sentB", "sentA"].forEach(k => { const v = Math.max(a[k] || 0, b[k] || 0); if (v) out[k] = v; });
  return out;
}
const record = c => ({ name: c.name || "", mobile: c.mobile, dob: c.dob || "", anniversary: c.anniversary || "",
  bday: (c.dob || "").slice(5), anniv: (c.anniversary || "").slice(5), times: c.times || [], updated: c.updated || Date.now(),
  ...(c.sentB && { sentB: c.sentB }), ...(c.sentA && { sentA: c.sentA }) });
export async function customer(mobile) {
  if (!cache.has(mobile)) cache.set(mobile, Promise.all(ctx.src().map(s => getDoc(doc(s.db, "customers", mobile)).catch(() => null)))
    .then(list => list.map(x => x?.data()).filter(Boolean).reduce(merge, null)));
  return cache.get(mobile);
}
// kitvi baar aaya
export async function visit(mobile, time) {
  const c = await customer(digits(mobile));
  return c ? (c.times || []).filter(t => t <= time + 1000).length : 0;
}

// sirf naya feedback padhkar customers banao
export function sync() {
  return syncing ||= run().then(() => syncError = "", x => { console.warn(x);
    syncError = x.code === "permission-denied" ? "Publish the new Firestore rules for this restaurant to use Customers and Surprise (see SETUP.md)." : "Customers could not be updated: " + x.message; })
    .finally(() => syncing = null);
}
async function run() {
  const db = ctx.db(), meta = doc(db, "meta", "customers");
  const since = (await getDoc(meta)).data()?.since || 0;
  const found = new Map(); let newest = since;
  for (const s of ctx.src()) for (let after = null; ;) {
    const snap = await getDocs(query(collection(s.db, "feedback"), where("feedback_date", ">", Timestamp.fromMillis(since)), orderBy("feedback_date"), ...(after ? [startAfter(after)] : []), limit(200)));
    for (const d of snap.docs) {
      const r = d.data(), mobile = digits(r.mobile), time = r.feedback_date?.toMillis();
      if (!time) continue;
      newest = Math.max(newest, time);
      if (mobile) found.set(mobile, merge(found.get(mobile), { mobile, name: r.customer_name, dob: r.dob, anniversary: r.anniversary, times: [time], updated: time }));
    }
    if (snap.docs.length < 200) break;
    after = snap.docs.at(-1);
  }
  for (const [mobile, c] of found) {
    const ref = doc(db, "customers", mobile), old = (await getDoc(ref)).data();
    await setDoc(ref, record(merge(old, c)));
    cache.delete(mobile);
  }
  if (found.size) everyone = null;
  // 1 minute peeche se, taaki koi feedback na chhoote (times dobara nahi jodte)
  if (newest > since) await setDoc(meta, { since: Math.max(since, newest - 60000) });
}
async function all() {
  if (everyone) return everyone;
  const map = new Map();
  for (const s of ctx.src()) (await getDocs(collection(s.db, "customers")).catch(x => { if (s.db === ctx.db()) throw x; return { docs: [] }; }))
    .docs.forEach(d => map.set(d.id, merge(map.get(d.id), d.data())));
  map.forEach((c, id) => cache.set(id, Promise.resolve(c)));
  return everyone = [...map.values()].sort((a, b) => (a.name || "~").localeCompare(b.name || "~"));
}

/* ---------- Customers tab ---------- */
let page = 0;
const day = d => d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
export async function showCustomers() {
  $("custMsg").textContent = "Loading...";
  try {
    await sync();
    const list = await all(), q = $("custQ").value.trim().toLowerCase();
    const found = q ? list.filter(c => (c.name || "").toLowerCase().includes(q) || c.mobile.includes(q)) : list;
    const pages = Math.max(1, Math.ceil(found.length / 10)); page = Math.min(page, pages - 1);
    $("custRows").innerHTML = found.slice(page * 10, page * 10 + 10).map(c => `<tr><td>${esc(c.name || "–")}</td><td>${esc(c.mobile)}</td><td>${esc(day(c.dob))}</td><td>${esc(day(c.anniversary))}</td><td>${(c.times || []).length}</td>
      <td><button type="button" class="danger" data-del="${esc(c.mobile)}">Delete</button></td></tr>`).join("") || `<tr><td colspan="6">No customers yet.</td></tr>`;
    $("custPage").textContent = `Page ${page + 1} of ${pages} (${found.length} customers)`;
    $("custPrev").disabled = !page; $("custNext").disabled = page >= pages - 1;
    $("custMsg").textContent = syncError;
  } catch (x) { console.warn(x); $("custMsg").textContent = syncError || "Could not load customers: " + x.message; }
}
function wireCustomers() {
  $("custQ").oninput = () => { page = 0; showCustomers(); };
  $("custPrev").onclick = () => { page--; showCustomers(); };
  $("custNext").onclick = () => { page++; showCustomers(); };
  $("custAdd").onclick = () => $("custForm").classList.toggle("hide");
  $("custForm").onsubmit = async e => {
    e.preventDefault();
    const mobile = digits($("cMobile").value);
    if (!mobile) return $("custMsg").textContent = "Enter a 10 digit mobile number.";
    try {
      cache.delete(mobile);
      const old = await customer(mobile);
      const c = merge(old, { mobile, name: $("cName").value.trim(), dob: $("cDob").value, anniversary: $("cAnniv").value, updated: Date.now() });
      await setDoc(doc(ctx.db(), "customers", mobile), record(c));
      cache.delete(mobile); everyone = null; $("custForm").reset(); $("custForm").classList.add("hide"); await showCustomers();
    } catch (x) { $("custMsg").textContent = "Could not save: " + x.message; }
  };
  $("custRows").onclick = async e => {
    const mobile = e.target.dataset.del;
    if (!mobile || !confirm("Remove this customer from the list? Their feedback is not deleted.")) return;
    try {
      for (const s of ctx.src()) await deleteDoc(doc(s.db, "customers", mobile)).catch(x => { if (s.db === ctx.db()) throw x; });
      cache.delete(mobile); everyone = null; await showCustomers();
    } catch (x) { $("custMsg").textContent = "Could not delete: " + x.message; }
  };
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
export async function showSurprise() {
  $("surpriseMsg").textContent = "Loading...";
  try {
    await sync();
    const days = upcoming(), keys = [...days.keys()], rows = [];
    for (const [field, dayField, label, sent, text] of [["bday", "dob", "Birthday", "sentB", "birthday"], ["anniv", "anniversary", "Anniversary", "sentA", "anniversary"]]) {
      const map = new Map();
      for (const s of ctx.src()) (await getDocs(query(collection(s.db, "customers"), where(field, "in", keys))).catch(x => { if (s.db === ctx.db()) throw x; return { docs: [] }; }))
        .docs.forEach(d => map.set(d.id, merge(map.get(d.id), d.data())));
      map.forEach(c => { const on = days.get((c[dayField] || "").slice(5)); if (on) rows.push({ c, on, label, sent, text }); });
    }
    rows.sort((a, b) => a.on.localeCompare(b.on));
    const cfg = ctx.cfg();
    $("surpriseRows").innerHTML = rows.map(({ c, on, label, sent, text }) => {
      const date = new Date(on + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
      const msg = (cfg[text + "Msg"] || MESSAGES[text]).replaceAll("{name}", c.name || "there").replaceAll("{restaurant}", cfg.businessName).replaceAll("{date}", date);
      const done = c[sent] === +on.slice(0, 4);
      return `<tr><td>${esc(c.name || "–")}<br><span class="muted">${esc(c.mobile)}</span></td><td>${label}</td><td>${esc(date)}</td>
        <td>${done ? `<span class="badge Resolved">Sent</span> ` : ""}<a class="btn" target="_blank" rel="noopener" href="https://wa.me/91${esc(c.mobile)}?text=${encodeURIComponent(msg)}" data-m="${esc(c.mobile)}" data-k="${sent}" data-y="${on.slice(0, 4)}">WhatsApp</a></td></tr>`;
    }).join("") || `<tr><td colspan="4">No birthdays or anniversaries in the next 7 days.</td></tr>`;
    $("surpriseMsg").textContent = syncError;
  } catch (x) { console.warn(x); $("surpriseMsg").textContent = syncError || "Could not load: " + x.message; }
}
function wireSurprise() {
  $("surpriseRows").onclick = async e => {
    const { m, k, y } = e.target.dataset;
    if (!m) return;
    const cell = e.target.parentElement;
    if (!cell.querySelector(".badge")) cell.insertAdjacentHTML("afterbegin", `<span class="badge Resolved">Sent</span> `);
    try {
      cache.delete(m);
      const c = await customer(m);
      await setDoc(doc(ctx.db(), "customers", m), record({ ...c, [k]: +y }));
      cache.delete(m); everyone = null;
    } catch (x) { $("surpriseMsg").textContent = "Could not mark as sent: " + x.message; }
  };
}

/* ---------- Monthly report PDF ---------- */
export async function report(month) {
  const stats = (await Promise.all(ctx.src().map(s => getDoc(doc(s.db, "stats", month))))).map(x => x.data() || {});
  const total = k => stats.reduce((a, x) => a + (x[k] || 0), 0);
  const reasons = {};
  stats.forEach(x => Object.entries(x.reasons || {}).forEach(([k, v]) => { const r = reasons[k] ||= { pos: 0, neg: 0 }; r.pos += v.pos || 0; r.neg += v.neg || 0; }));
  const tables = {};
  if (ctx.sheet()?.tableQr) {
    const [y, m] = month.split("-").map(Number), last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    for (const s of ctx.src()) (await getDocs(query(collection(s.db, "feedback"), where("rating", "in", [1, 2, 3]), where("feedback_date", ">=", Timestamp.fromDate(istStart(month + "-01"))),
      where("feedback_date", "<=", Timestamp.fromDate(istEnd(last))), orderBy("feedback_date", "desc"), limit(500)))).docs
      .forEach(d => { const t = d.data().table; if (t) tables[t] = (tables[t] || 0) + 1; });
  }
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
  text("Powered by RestoFeed", 80, 1700, 24, "#68758b");
  await load("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", () => window.jspdf);
  const pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
  pdf.addImage(c.toDataURL("image/jpeg", .92), "JPEG", 0, 0, 210, 297);
  pdf.save(`report-${month}.pdf`);
}
const load = (src, ready) => ready() ? Promise.resolve() : new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"),
  { src, onload: ok, onerror: () => no(new Error("Could not load. Check your internet.")) })));

export function init(context) {
  ctx = context; cache.clear(); everyone = null;
  wireCustomers(); wireSurprise();
  sync();
}
