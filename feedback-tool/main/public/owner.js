import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, setPersistence, inMemoryPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, getDocs, setDoc, writeBatch, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { MAIN_CONFIG } from "./main-config.js";
import { DEFAULTS, esc, istDay, istStart, istEnd, licenseEnd, cleanPlace } from "./common.js";

const $ = id => document.getElementById(id);
const main = initializeApp(MAIN_CONFIG), auth = getAuth(main), db = getFirestore(main);
// password sirf memory mein: restaurant projects mein admin login ke liye
let adminEmail = "", adminPass = "", list = {}, editing = null;
const persisted = setPersistence(auth, inMemoryPersistence);

$("login").onsubmit = async e => {
  e.preventDefault(); $("loginErr").textContent = "";
  try {
    await persisted;
    const { user } = await signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value);
    if (!(await getDoc(doc(db, "admins", user.uid))).exists()) { await signOut(auth); return $("loginErr").textContent = "Not an admin. Add this ID under admins: " + user.uid; }
    adminEmail = user.email; adminPass = $("pass").value;
    $("login").classList.add("hide"); $("app").classList.remove("hide"); await refresh();
  } catch (x) { console.warn(x); $("loginErr").textContent = "Could not log in: " + x.message; }
};
$("out").onclick = () => location.reload();

const dayOf = t => t ? istDay(t.toMillis()) : "";
async function refresh() {
  const s = await getDocs(collection(db, "restaurants"));
  list = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
  $("rows").innerHTML = s.docs.map(d => { const r = d.data(), end = licenseEnd(r), live = r.active && end && end.toMillis() > Date.now();
    return `<tr><td>${esc(r.name)}</td><td>${esc(r.owner)}</td><td>${esc(r.phone)}</td>
      <td><span class="badge ${live ? "Resolved" : "prog"}">${!r.active ? "Off" : !live ? "Expired" : r.testMode ? "Test" : "Active"}</span></td>
      <td>${esc(dayOf(end))}</td><td>${r.qrOn ? "On" : "Off"}</td><td><button class="alt" data-id="${esc(d.id)}">Edit</button></td></tr>`; }).join("")
    || `<tr><td colspan="7">No restaurants yet.</td></tr>`;
}
function view(form) { $("edit").classList.toggle("hide", !form); $("listView").classList.toggle("hide", form);
  $("navList").classList.toggle("on", !form); $("add").classList.toggle("on", form); }
function open(id) {
  editing = id; const r = id ? list[id] : null;
  $("edit").reset(); $("msg").textContent = "";
  $("formTitle").textContent = id ? "Edit restaurant" : "Add restaurant";
  ["name","owner","phone","sheetId","placeId"].forEach(k => $(k).value = r?.[k] || "");
  $("rEmail").value = r?.email || ""; $("rEmail").readOnly = !!id;
  $("passBox").classList.toggle("hide", !!id); $("rPass").required = !id;
  $("webConfig").value = r ? JSON.stringify(r.webConfig, null, 2) : ""; $("webConfig").readOnly = !!id;
  $("startDate").value = r ? dayOf(r.startDate) : istDay(Date.now());
  $("expiryDate").value = r ? dayOf(r.expiryDate) : istDay(Date.now() + 365 * 86400000);
  $("testEndDate").value = r ? dayOf(r.testEndDate) : "";
  $("active").checked = r ? r.active : true; $("testMode").checked = !!r?.testMode; $("qrOn").checked = r ? r.qrOn : true;
  $("renew1").classList.toggle("hide", !id); $("renew12").classList.toggle("hide", !id);
  view(true);
}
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

async function save(action) {
  $("msg").textContent = "Saving..."; document.querySelectorAll("#edit button").forEach(b => b.disabled = true);
  let step = "details";
  try {
    const webConfig = parseConfig($("webConfig").value), email = $("rEmail").value.trim().toLowerCase();
    if ($("testMode").checked && !$("testEndDate").value) throw new Error("Choose when the test period ends.");
    const license = { active: $("active").checked, expiryDate: stamp($("expiryDate").value), testMode: $("testMode").checked,
      testEndDate: stamp($("testEndDate").value), qrOn: $("qrOn").checked };
    const placeId = cleanPlace($("placeId").value);
    const record = { name: $("name").value.trim(), owner: $("owner").value.trim(), phone: $("phone").value.trim(), email, webConfig,
      sheetId: $("sheetId").value.trim(), placeId, startDate: stamp($("startDate").value, false), ...license };

    if (!editing && Object.values(list).some(x => x.email === email)) throw new Error("This email is already used by another restaurant.");
    step = "restaurant Firebase";
    const r = await side(webConfig, "r-" + webConfig.projectId);
    await signInWithEmailAndPassword(r.a, adminEmail, adminPass);
    let id = editing;
    if (!id) {
      const pass = $("rPass").value;
      const ownerUid = await ensureUser(webConfig, "new-" + webConfig.projectId, email, pass);
      await setDoc(doc(r.db, "team", ownerUid), { role: "owner" });
    }
    await setDoc(doc(r.db, "license", "status"), license);
    const profile = doc(r.db, "settings", "profile");
    const exists = (await getDoc(profile)).exists();
    await setDoc(profile, exists ? { placeId } : { ...DEFAULTS, businessName: record.name, placeId }, { merge: true });
    await signOut(r.a);

    if (!id) { step = "main login account"; id = await ensureUser(MAIN_CONFIG, "new-main", email, $("rPass").value); }
    step = "main record";
    const batch = writeBatch(db);
    batch.set(doc(db, "restaurants", id), record);
    batch.set(doc(collection(db, "audit_logs")), { action, restaurantId: id, restaurant: record.name, admin: adminEmail, time: serverTimestamp() });
    await batch.commit();
    await refresh(); view(false);
  } catch (x) { console.error(x); $("msg").textContent = `Could not save (${step}): ${x.message} Press Save again after fixing it.`; }
  document.querySelectorAll("#edit button").forEach(b => b.disabled = false);
}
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
