import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, setPersistence, inMemoryPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, getDocs, setDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { MAIN_CONFIG } from "./main-config.js";
import { STANDS, thumb } from "./stands.js";
import { account } from "./header.js";
import { validPin, newPin } from "./pinhash.js";
import { DEFAULTS, esc, istDay, istStart, istEnd, licenseEnd, cleanPlace } from "./common.js";

const $ = id => document.getElementById(id);
const main = initializeApp(MAIN_CONFIG), auth = getAuth(main), db = getFirestore(main);
// adminPass sirf memory mein: taaki wahi password restaurant project mein na chale
let adminEmail = "", adminPass = "", list = {}, stores = {}, editing = null, editingStore = null;
const persisted = setPersistence(auth, inMemoryPersistence);

$("login").onsubmit = async e => {
  e.preventDefault(); $("loginErr").textContent = "";
  try {
    await persisted;
    const { user } = await signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value);
    if (!(await getDoc(doc(db, "admins", user.uid))).exists()) { await signOut(auth); return $("loginErr").textContent = "Not an admin. Add this ID under admins: " + user.uid; }
    adminEmail = user.email; adminPass = $("pass").value;
    $("login").classList.add("hide"); $("app").classList.remove("hide"); account("App owner", user.email); await refresh();
  } catch (x) { console.warn(x); $("loginErr").textContent = "Could not log in: " + x.message; }
};
$("out").onclick = () => location.reload();

const dayOf = t => t ? istDay(t.toMillis()) : "";
async function refresh() {
  // rules publish na hue hon to bhi restaurants ki list chale
  try { stores = Object.fromEntries((await getDocs(collection(db, "storage"))).docs.map(d => [d.id, d.data()])); }
  catch (x) { console.warn(x); stores = {}; }
  const s = await getDocs(collection(db, "restaurants"));
  list = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
  drawList();
}
function drawList() {
  $("rows").innerHTML = Object.keys(list).sort().map(id => { const r = list[id], end = licenseEnd(r), live = r.active && end && end.toMillis() > Date.now();
    return `<tr><td>${esc(r.name)}</td><td>${esc(r.owner)}</td><td>${esc(r.phone)}</td>
      <td><span class="badge ${live ? "Resolved" : "prog"}">${!r.active ? "Off" : !live ? "Expired" : r.testMode ? "Test" : "Active"}</span></td>
      <td>${esc(dayOf(end))}</td><td>${r.qrOn ? "On" : "Off"}</td><td><button class="alt" data-id="${esc(id)}">Edit</button></td></tr>`; }).join("")
    || `<tr><td colspan="7">No restaurants yet.</td></tr>`;
}
function view(name) {
  if (name === true) name = "edit"; if (!name) name = "list";
  [["list", "listView", "navList"], ["edit", "edit", "add"], ["store", "storeView", "navStore"]].forEach(([n, box, nav]) => {
    $(box).classList.toggle("hide", n !== name); $(nav).classList.toggle("on", n === name); });
  $("stubBox").classList.add("hide");
}
// is restaurant ke pehle (home) project ke alawa jude hue storage
const usedBy = id => Object.values(list).filter(r => r.writeId === id || r.readIds?.includes(id) || r.sheetSel === id);
function choice(type, name, value, text, on, off) {
  return `<label class="check"><input type="${type}" name="${name}" value="${esc(value)}" ${on ? "checked" : ""} ${off ? "disabled" : ""}>${esc(text)}</label>`;
}
const picked = name => [...document.querySelectorAll(`input[name=${name}]:checked`)].map(x => x.value);
function drawChoices(r) {
  const reads = r?.readIds || ["home"], write = r?.writeId || "home", sheetSel = r?.sheetSel || "form";
  const items = type => Object.entries(stores).filter(([, s]) => s.type === type);
  const fb = [["home", { label: "First project (web config above)", active: true }], ...items("firebase")];
  // inactive ya kisi aur restaurant ka storage nahi chuna ja sakta
  const off = (id, s) => id !== "home" && (!s.active || usedBy(id).some(x => x !== r));
  $("readList").innerHTML = fb.map(([id, s]) => choice("checkbox", "readFb", id, s.label, reads.includes(id), off(id, s) && !reads.includes(id))).join("");
  $("writeList").innerHTML = fb.map(([id, s]) => choice("radio", "writeFb", id, s.label, write === id, off(id, s) && write !== id)).join("");
  $("sheetList").innerHTML = [["form", { label: "Sheet link typed above (blank means no Sheet)", active: true }], ...items("sheet")]
    .map(([id, s]) => choice("radio", "writeSheet", id, s.label, sheetSel === id, id !== "form" && off(id, s) && sheetSel !== id)).join("");
  lockWrite();
}
// jis project mein likhna hai, wahan se padhna bhi zaroori hai
function lockWrite() {
  const w = picked("writeFb")[0];
  document.querySelectorAll("input[name=readFb]").forEach(c => { if (c.value === w) c.checked = true; });
}
$("readList").onchange = $("writeList").onchange = lockWrite;
function open(id) {
  editing = id; const r = id ? list[id] : null;
  $("edit").reset(); $("msg").textContent = "";
  $("formTitle").textContent = id ? "Edit restaurant" : "Add restaurant";
  ["name","owner","phone","sheetId","placeId","sheetUrl","sheetKey"].forEach(k => $(k).value = r?.[k] || "");
  $("rEmail").value = r?.email || ""; $("rEmail").readOnly = !!id;
  $("passBox").classList.remove("hide"); $("rPass").required = !id;
  $("webConfig").value = r ? JSON.stringify(r.webConfig, null, 2) : ""; $("webConfig").readOnly = !!id;
  $("slug").value = r?.slug || ""; drawChoices(r); drawStandPick(r?.stands || []);
  // naya project jodne par owner account banane ke liye password chahiye
  if (id) { $("passBox").classList.remove("hide"); $("passBox").querySelector("label").textContent = "Owner's login password (only needed when you add a new Firebase project)"; }
  else $("passBox").querySelector("label").textContent = "Login password (at least 6 characters)";
  $("startDate").value = r ? dayOf(r.startDate) : istDay(Date.now());
  $("expiryDate").value = r ? dayOf(r.expiryDate) : istDay(Date.now() + 365 * 86400000);
  $("testEndDate").value = r ? dayOf(r.testEndDate) : "";
  $("active").checked = r ? r.active : true; $("testMode").checked = !!r?.testMode; $("qrOn").checked = r ? r.qrOn : true;
  document.querySelectorAll("input[name=offer]").forEach(c => c.checked = !!r?.offers?.includes(c.value)); tickAll();
  $("report").checked = !!r?.report; $("tableQr").checked = !!r?.tableQr;
  $("renew1").classList.toggle("hide", !id); $("renew12").classList.toggle("hide", !id);
  view(true);
  if (r?.slug) showStub(r);
}
const offerTicks = () => [...document.querySelectorAll("input[name=offer]")];
function tickAll() { $("offerAll").checked = offerTicks().every(c => c.checked); }
$("offerAll").onchange = () => offerTicks().forEach(c => c.checked = $("offerAll").checked);
offerTicks().forEach(c => c.onchange = tickAll);
function drawStandPick(chosen) {
  $("standPick").replaceChildren(...STANDS.map(s => {
    const label = document.createElement("label");
    label.style.cssText = "width:110px;text-align:center;cursor:pointer";
    label.innerHTML = `<input type="checkbox" name="stand" value="${s.id}" ${chosen.includes(s.id) ? "checked" : ""}> ${esc(s.name)}`;
    label.prepend(thumb(s.id, 100));
    return label;
  }));
}
function showStub(r) {
  const c = r.webConfig;
  $("stubText").value = `<!doctype html><meta charset="utf-8">
<script>location.replace("../feedback-tool/restaurant/public/index.html?p=${encodeURIComponent(c.projectId)}&k=${encodeURIComponent(c.apiKey)}" + location.search.replace("?", "&"))</scr` + `ipt>`;
  $("stubHelp").textContent = `On GitHub: Add file > Create new file, name it ${r.slug}/index.html, paste this text, then Commit. Needed once per restaurant.`;
  $("stubBox").classList.remove("hide");
}
$("stubCopy").onclick = async () => {
  try { await navigator.clipboard.writeText($("stubText").value); $("stubCopy").textContent = "Copied"; }
  catch { $("stubText").select(); }
};
$("add").onclick = () => open(null);
$("navList").onclick = () => view(false);
$("rows").onclick = e => { const id = e.target.dataset.id; if (id) open(id); };

// console se copy kiya snippet ya JSON, dono chalte hain. Sirf web config ki fields li jaati hain.
function parseConfig(text) {
  if (/private_key|service_account/i.test(text)) throw new Error("This is a service account key. Never paste it here. Paste the web config.");
  const c = {};
  ["apiKey","authDomain","projectId","storageBucket","messagingSenderId","appId"].forEach(k => {
    const m = text.match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`)); if (m) c[k] = m[1]; });
  if (!c.apiKey || !c.projectId || !c.appId) throw new Error("Web config needs apiKey, projectId and appId.");
  return c;
}
async function side(config, name) {
  const app = getApps().find(a => a.name === name) || initializeApp(config, name), a = getAuth(app);
  await setPersistence(a, inMemoryPersistence);
  return { a, db: getFirestore(app) };
}
// naya user banao; pehle se ho (adhoora save) to login karke uid lo
async function ensureUser(config, name, email, pass) {
  const { a } = await side(config, name);
  let user;
  try { user = (await createUserWithEmailAndPassword(a, email, pass)).user; }
  catch (x) { if (x.code !== "auth/email-already-in-use") throw x; user = (await signInWithEmailAndPassword(a, email, pass)).user; }
  await signOut(a);
  return user.uid;
}
const stamp = (v, end = true) => v ? Timestamp.fromDate(end ? istEnd(v) : istStart(v)) : null;

const same = (a, b) => a.projectId === b.projectId;
const uniq = configs => [...new Map(configs.map(c => [c.projectId, c])).values()];
async function save(action) {
  $("msg").textContent = "Saving..."; document.querySelectorAll("#edit button").forEach(b => b.disabled = true);
  let step = "details";
  try {
    const webConfig = parseConfig($("webConfig").value), email = $("rEmail").value.trim().toLowerCase();
    if ($("testMode").checked && !$("testEndDate").value) throw new Error("Choose when the test period ends.");
    const license = { active: $("active").checked, expiryDate: stamp($("expiryDate").value), testMode: $("testMode").checked,
      testEndDate: stamp($("testEndDate").value), qrOn: $("qrOn").checked };
    const placeId = cleanPlace($("placeId").value);
    const pin = $("ownerPin").value.trim();
    if (pin && !validPin(pin)) throw new Error("The Owner PIN must be 4 to 8 digits.");
    const old = editing ? list[editing] : null;
    const others = Object.entries(list).filter(([id]) => id !== editing).map(([, r]) => r);

    // Firebase: kahan likhna hai, kahan kahan se padhna hai
    const writeId = picked("writeFb")[0] || "home", readIds = [...new Set([writeId, ...picked("readFb")])];
    const configOf = id => { if (id === "home") return webConfig;
      if (!stores[id]) throw new Error("A selected storage no longer exists. Open the restaurant again."); return stores[id].webConfig; };
    const write = configOf(writeId), reads = uniq(readIds.map(configOf)), selected = uniq([webConfig, ...reads]);
    const taken = others.flatMap(r => r.projects || [r.webConfig.projectId]);
    const clash = selected.find(c => taken.includes(c.projectId));
    if (clash) throw new Error(`Project ${clash.projectId} already belongs to another restaurant.`);

    // Google Sheet: sirf ek
    const sheetSel = picked("writeSheet")[0] || "form";
    const formUrl = $("sheetUrl").value.trim(), formKey = $("sheetKey").value.trim();
    const sheetUrl = sheetSel === "form" ? formUrl : stores[sheetSel]?.url || "";
    const sheetKey = sheetSel === "form" ? formKey : stores[sheetSel]?.key || "";
    if (!formUrl !== !formKey) throw new Error("Enter both the Sheet link and the key, or leave both blank.");
    if (formUrl && !SHEET_LINK.test(formUrl)) throw new Error("The Sheet link must be the web app link ending in /exec.");
    if (sheetUrl && others.some(r => (r.sheet ?? r.sheetUrl) === sheetUrl)) throw new Error("This Google Sheet is already used by another restaurant.");
    const oldSheet = old ? old.sheet ?? old.sheetUrl ?? "" : "";
    const since = oldSheet && oldSheet !== sheetUrl ? Date.now() : old?.since || 0;

    const slug = $("slug").value.trim().toLowerCase();
    if (slug && (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug === "feedback-tool")) throw new Error("Folder name can use small letters, numbers and - only.");
    if (slug && others.some(r => r.slug === slug)) throw new Error("This folder name is already used by another restaurant.");

    if (!editing && Object.values(list).some(x => x.email === email)) throw new Error("This email is already used by another restaurant.");
    // restaurant ka owner apne project ke password hash nikaal sakta hai, isliye alag password
    const projectPass = $("aPass").value;
    if (projectPass === adminPass) throw new Error("Use a different password for this restaurant, not your admin login password.");

    const done = old ? old.projects || [old.webConfig.projectId] : [];
    const needOwner = selected.filter(c => !done.includes(c.projectId));
    const pass = $("rPass").value;
    if (old && needOwner.length) {
      step = "owner password";
      if (!pass) throw new Error("Enter the owner's login password to set up the new Firebase project.");
      const check = await side(MAIN_CONFIG, "check-main");
      await signInWithEmailAndPassword(check.a, email, pass); await signOut(check.a);
    }

    // 1. har chune hue project mein admin login, aur naye mein owner account
    const open = {};
    for (const c of selected) {
      step = "Firebase " + c.projectId;
      const r = open[c.projectId] = await side(c, "r-" + c.projectId);
      await signInWithEmailAndPassword(r.a, adminEmail, projectPass);
      if (!done.includes(c.projectId)) {
        const ownerUid = await ensureUser(c, "new-" + c.projectId, email, pass);
        await setDoc(doc(r.db, "team", ownerUid), { role: "owner" });
      }
    }
    // 2. write wale project mein license aur settings
    step = "Firebase " + write.projectId;
    const target = open[write.projectId].db;
    await setDoc(doc(target, "license", "status"), license);
    const oldWrite = old?.write || webConfig;
    const profile = doc(target, "settings", "profile");
    if (!same(oldWrite, write)) { // storage badla: naam, rang, reasons saath le jao
      const prev = (await getDoc(doc((await side(oldWrite, "r-" + oldWrite.projectId)).db, "settings", "profile"))).data();
      await setDoc(profile, { ...DEFAULTS, businessName: record0(), ...prev, placeId });
    } else {
      const exists = (await getDoc(profile)).exists();
      await setDoc(profile, exists ? { placeId } : { ...DEFAULTS, businessName: record0(), placeId }, { merge: true });
    }
    // 3. pehle project mein: Sheet/storage ki jaankari (sirf owner), aur QR page ke liye naya pata
    step = "Firebase " + webConfig.projectId;
    const first = open[webConfig.projectId].db;
    // link aur key sirf owner padh sakta hai (public settings mein nahi)
    await setDoc(doc(first, "settings", "private"), { sheetUrl, sheetKey, since, slug, write, read: reads, stands: picked("stand"), report: $("report").checked, tableQr: $("tableQr").checked });
    // purana setup (sirf ek project) purane rules par bhi save ho jaye
    if (!same(write, webConfig) || old?.write) await setDoc(doc(first, "settings", "routing"), { config: write });
    // Owner PIN (pehle project mein) aur offer ki ijazat (har chune hue project mein)
    const unpublished = [];
    const extraWrite = async (id, run) => { try { await run(); } catch (x) { if (x.code !== "permission-denied") throw x; unpublished.push(id); } };
    if (pin) await extraWrite(webConfig.projectId, async () => setDoc(doc(first, "settings", "pin"), await newPin(pin)));
    for (const c of selected) await extraWrite(c.projectId, () => setDoc(doc(open[c.projectId].db, "settings", "offerAccess"), { types: picked("offer") }));
    // 4. baaki projects mein naya feedback band
    const skipped = [];
    const closing = uniq([webConfig, ...(old?.history || []), ...reads]).filter(c => !same(c, write));
    for (const c of closing) {
      try {
        const r = open[c.projectId] || await side(c, "r-" + c.projectId);
        if (!open[c.projectId]) await signInWithEmailAndPassword(r.a, adminEmail, projectPass);
        await setDoc(doc(r.db, "license", "status"), { ...license, qrOn: false });
        await signOut(r.a);
      } catch (x) {
        if (selected.some(s => same(s, c))) throw x;
        console.warn(x); skipped.push(c.projectId);
      }
    }
    await Promise.all(Object.values(open).map(r => signOut(r.a)));

    let id = editing;
    if (!id) { step = "main login account"; id = await ensureUser(MAIN_CONFIG, "new-main", email, pass); }
    step = "main record";
    const record = { name: record0(), owner: $("owner").value.trim(), phone: $("phone").value.trim(), email, webConfig,
      sheetId: $("sheetId").value.trim(), placeId, sheetUrl: formUrl, sheetKey: formKey, startDate: stamp($("startDate").value, false), ...license,
      stands: picked("stand"), report: $("report").checked, tableQr: $("tableQr").checked, offers: picked("offer"), slug, readIds, writeId, sheetSel, write, sheet: sheetUrl, since,
      history: uniq([webConfig, ...(old?.history || []), ...reads]), projects: [...new Set([...done, ...selected.map(c => c.projectId)])] };
    const batch = writeBatch(db);
    batch.set(doc(db, "restaurants", id), record);
    batch.set(doc(collection(db, "audit_logs")), { action, restaurantId: id, restaurant: record.name, admin: adminEmail, time: serverTimestamp() });
    await batch.commit();
    if (skipped.length) alert(`Saved. Could not close old project(s): ${skipped.join(", ")}. Turn their form off in Firebase if they are still in use.`);
    if (unpublished.length) alert(`Saved, but the Owner PIN / offer ticks were NOT saved in: ${[...new Set(unpublished)].join(", ")}. Publish the new Firestore rules there, then open this restaurant and press Save again (type the PIN again).`);
    list[id] = record; drawList(); view(false);
    if (slug) showStub(record);
  } catch (x) { console.error(x); $("msg").textContent = `Could not save (${step}): ${x.message} Press Save again after fixing it.`; }
  document.querySelectorAll("#edit button").forEach(b => b.disabled = false);
}
const record0 = () => $("name").value.trim();
$("edit").onsubmit = e => { e.preventDefault(); save(editing ? "edit" : "add"); };
function renew(months) {
  const current = $("expiryDate").value, today = istDay(Date.now());
  const d = new Date((current > today ? current : today) + "T00:00:00Z"), day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() !== day) d.setUTCDate(0); // 31 Jan + 1 month = 28/29 Feb
  $("expiryDate").value = d.toISOString().slice(0, 10); $("active").checked = true; $("testMode").checked = false;
  if ($("edit").reportValidity()) save(`renew ${months} month(s)`);
}
$("renew1").onclick = () => renew(1);
$("renew12").onclick = () => renew(12);

/* ---------- storage list: extra Firebase projects aur Google Sheets ---------- */
const SHEET_LINK = /^https:\/\/script\.google\.com\/.+\/exec$/;
function drawStores() {
  $("storeRows").innerHTML = Object.entries(stores).map(([id, s]) => `<tr><td>${esc(s.label)}</td><td>${s.type === "sheet" ? "Sheet" : "Firebase"}</td>
    <td><span class="badge ${s.active ? "Resolved" : "prog"}">${s.active ? "Active" : "Off"}</span></td>
    <td>${esc(usedBy(id).map(r => r.name).join(", ") || "–")}</td><td><button type="button" class="alt" data-id="${esc(id)}">Edit</button></td></tr>`).join("")
    || `<tr><td colspan="5">Nothing added yet.</td></tr>`;
}
function openStore(id) {
  editingStore = id; const s = id ? stores[id] : null, used = id ? usedBy(id).length > 0 : false;
  $("storeForm").reset(); $("stMsg").textContent = "";
  $("storeTitle").textContent = id ? "Edit storage" : "Add storage";
  $("stType").value = s?.type || "firebase"; $("stType").disabled = !!id;
  $("stLabel").value = s?.label || ""; $("stActive").checked = s ? s.active : true;
  $("stConfig").value = s?.webConfig ? JSON.stringify(s.webConfig, null, 2) : ""; $("stConfig").readOnly = used;
  $("stUrl").value = s?.url || ""; $("stKey").value = s?.key || "";
  $("stDel").classList.toggle("hide", !id);
  storeFields();
}
function storeFields() {
  const sheet = $("stType").value === "sheet";
  $("stFb").classList.toggle("hide", sheet); $("stSheet").classList.toggle("hide", !sheet);
}
$("stType").onchange = storeFields;
$("stNew").onclick = () => openStore(null);
$("navStore").onclick = () => { view("store"); drawStores(); openStore(null); };
$("storeRows").onclick = e => { const id = e.target.dataset.id; if (id) openStore(id); };
const log = (action, id, label) => setDoc(doc(collection(db, "audit_logs")), { action, restaurantId: id, restaurant: label, admin: adminEmail, time: serverTimestamp() });
$("storeForm").onsubmit = async e => {
  e.preventDefault(); $("stMsg").textContent = "Saving...";
  try {
    const type = $("stType").value, id = editingStore || doc(collection(db, "storage")).id;
    const item = { type, label: $("stLabel").value.trim(), active: $("stActive").checked };
    const used = editingStore ? usedBy(id) : [];
    const rest = Object.entries(stores).filter(([k]) => k !== id).map(([, s]) => s);
    if (!item.active && used.length) throw new Error("This storage is in use. Remove it from the restaurant first.");
    if (type === "firebase") {
      item.webConfig = parseConfig($("stConfig").value);
      const pid = item.webConfig.projectId;
      if (rest.some(s => s.webConfig?.projectId === pid) || Object.values(list).some(r => r.webConfig.projectId === pid)) throw new Error("This Firebase project is already added.");
    } else {
      item.url = $("stUrl").value.trim(); item.key = $("stKey").value.trim();
      if (!SHEET_LINK.test(item.url) || !item.key) throw new Error("Enter the web app link ending in /exec and its secret key.");
      if (rest.some(s => s.url === item.url)) throw new Error("This Sheet link is already added.");
    }
    const changed = type === "sheet" && used.length && (stores[id].url !== item.url || stores[id].key !== item.key);
    await setDoc(doc(db, "storage", id), item);
    await log(editingStore ? "storage edit" : "storage add", id, item.label);
    stores[id] = item; drawStores(); openStore(id);
    $("stMsg").textContent = changed ? "Saved. Now open the restaurant that uses it and press Save." : "Saved.";
  } catch (x) { $("stMsg").textContent = "Could not save: " + x.message; }
};
$("stDel").onclick = async () => {
  const id = editingStore, item = stores[id];
  if (usedBy(id).length) return $("stMsg").textContent = "This storage is in use, so it cannot be deleted.";
  // jis project mein kabhi feedback gaya ho, wo history mein rehta hai
  if (!confirm("Remove this entry from the list? Data inside it is not deleted.")) return;
  try { await deleteDoc(doc(db, "storage", id)); await log("storage delete", id, item.label); delete stores[id]; drawStores(); openStore(null); }
  catch (x) { $("stMsg").textContent = "Could not delete: " + x.message; }
};
