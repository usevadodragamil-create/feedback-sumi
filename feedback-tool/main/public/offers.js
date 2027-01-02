// Offers: restaurant banata hai, har customer ko apna link aur code
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, istDay } from "./common.js";
import { loadBig, saveBig } from "./cache.js";
import { askPin } from "./pin.js";
import * as extra from "./extra.js";

const $ = id => document.getElementById(id);
export const TYPES = { birthday: "Birthday", anniversary: "Anniversary", special: "Special occasion", custom: "Custom" };
let ctx, list = [], types = [], ready = null, editing = null, checked = null;
export const occasion = type => type === "birthday" || type === "anniversary";
const addDays = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
// birthday / anniversary: customer ki tareekh se pehle aur baad ke din
export const window_ = (o, on) => [addDays(on, -(o.before ?? 7)), addDays(on, o.after ?? 0)];
const live = o => !o.deleted && types.includes(o.type) && (occasion(o.type) || o.expiry >= istDay(Date.now()));
export const allowed = type => types.includes(type);
export const marketing = () => list.filter(o => !occasion(o.type) && live(o));
export const forOccasion = type => list.find(o => o.id === ctx.cfg()[type === "birthday" ? "bdayOffer" : "annivOffer"] && o.type === type && live(o)) || null;

export const whenReady = () => ready;
export function init(context) {
  ctx = context; list = []; types = []; editing = null;
  wire();
  ready = open().catch(x => console.warn(x));
}
async function open() {
  types = (await getDoc(doc(ctx.db(), "settings", "offerAccess"))).data()?.types || [];
  document.querySelector("[data-t=offerTab]").classList.toggle("hide", !types.length);
  document.querySelector("[data-t=surpriseTab]").classList.toggle("hide", !types.some(occasion));
  document.querySelector("[data-t=mktTab]").classList.toggle("hide", !types.some(t => !occasion(t)));
  if (!types.length) return;
  list = await loadBig("offers");
  if (!list) await refresh();
}
async function refresh() {
  const map = new Map();
  for (const [i, s] of ctx.src().entries()) (await getDocs(collection(s.db, "offers")).catch(x => { if (!i) throw x; return { docs: [] }; }))
    .docs.forEach(d => { if (!map.has(d.id)) map.set(d.id, { ...d.data(), id: d.id, _s: i }); });
  list = [...map.values()]; saveBig("offers", list);
}
// bina 0/O, 1/I wale akshar
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
export async function link(offer, customer, name, on) {
  const config = ctx.config(), key = `${name}@${config.projectId}`; // har project ka apna code
  let code = customer.codes?.[key];
  if (!code) {
    code = newCode();
    // purane storage wala offer naye project mein bhi rakho, taaki link chale
    if (offer._s) { const { id, _s, ...data } = offer; await setDoc(doc(ctx.db(), "offers", id), data); }
    await setDoc(doc(ctx.db(), "coupons", code), { offer: offer.id, name: customer.name || "", used: false, ...(on && { on }) });
  }
  return { url: await offerUrl(config, code), code, key };
}
// folder wala restaurant: chhota link (sirf tab, jab folder file sach mein bani ho)
let folder = null;
async function offerUrl(config, code) {
  const slug = ctx.sheet()?.slug;
  if (slug && folder?.slug !== slug) {
    const url = new URL(`../../../${slug}/`, location.href);
    const ok = await fetch(url, { cache: "no-store" }).then(r => r.ok, () => false);
    folder = ok ? { slug, url } : null;
  }
  if (slug && folder?.slug === slug) return folder.url.href + "?c=" + code;
  const url = new URL("../../restaurant/public/offer.html", location.href);
  url.search = new URLSearchParams({ p: config.projectId, k: config.apiKey, c: code });
  return url.href;
}
/* ---------- Special / Custom offer ka WhatsApp message ---------- */
const MESSAGE = "Dear {name},\nGreetings from {restaurant}!\n{offer}\nValid Till: {valid date}\nFor more details, click the link below:\n{offer link}";
export function message(offer, name, restaurant, url) {
  const till = offer.expiry ? new Date(offer.expiry + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
  const values = { name: name || "Guest", restaurant, offer: offer.title, "valid date": till, "offer link": url };
  const text = offer.msg || MESSAGE, out = text.replace(/\{(name|restaurant|offer|valid date|offer link)\}/g, (_, k) => values[k]);
  return text.includes("{offer link}") ? out : out + "\n" + url; // link kabhi na chhute
}
/* ---------- Offers tab ---------- */
export async function show() {
  await ready;
  const rows = list.filter(o => !o.deleted);
  $("offerRows").innerHTML = rows.map(o => `<tr><td>${esc(o.title)}</td><td>${TYPES[o.type]}</td><td>${occasion(o.type) ? `${o.before ?? 7} days before to ${o.after ?? 0} after` : esc(o.expiry)}</td>
    <td>${live(o) ? `<span class="badge Resolved">Active</span>` : `<span class="badge">Ended</span>`}</td>
    <td style="white-space:nowrap"><button type="button" class="alt" data-edit="${esc(o.id)}">Edit</button> <button type="button" class="danger" data-del="${esc(o.id)}">Delete</button></td></tr>`).join("") || `<tr><td colspan="5">No offers yet.</td></tr>`;
  for (const [box, type, field] of [["bdayOfferSel", "birthday", "bdayOffer"], ["annivOfferSel", "anniversary", "annivOffer"]]) {
    $(box).closest("label").classList.toggle("hide", !types.includes(type));
    $(box).innerHTML = `<option value="">Greeting only, no offer</option>` + rows.filter(o => o.type === type && live(o)).map(o => `<option value="${esc(o.id)}">${esc(o.title)}</option>`).join("");
    $(box).value = rows.some(o => o.id === ctx.cfg()[field] && live(o)) ? ctx.cfg()[field] : "";
  }
  $("occasionBox").classList.toggle("hide", !types.includes("birthday") && !types.includes("anniversary"));
}
function form(o) {
  editing = o || null;
  $("offerForm").reset(); $("offerForm").classList.remove("hide"); $("offerMsg").textContent = "";
  $("oType").innerHTML = types.map(t => `<option value="${t}">${TYPES[t]}</option>`).join("");
  $("oMsg").value = o?.msg || MESSAGE;
  if (!o) return showFields();
  $("oType").value = o.type; $("oTitle").value = o.title; $("oDetails").value = o.details; $("oTerms").value = o.terms; $("oExpiry").value = o.expiry; $("oBefore").value = o.before ?? 7; $("oAfter").value = o.after ?? 0;
  showFields();
}
function showFields() {
  const days = occasion($("oType").value);
  $("daysBox").classList.toggle("hide", !days); $("msgBox").classList.toggle("hide", days); // birthday ka message Settings mein $("expiryBox").classList.toggle("hide", days);
  $("oExpiry").required = !days;
}
const days = (id, fallback) => { const n = parseInt($(id).value, 10); return Number.isNaN(n) ? fallback : Math.min(30, Math.max(0, n)); };
// photo chhoti karke (max 800px), Firestore mein hi
async function photo(file) {
  const img = await createImageBitmap(file);
  for (let size = 800, q = .75; ; size *= .8, q -= .05) {
    const k = Math.min(1, size / Math.max(img.width, img.height)), c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL("image/jpeg", q);
    if (out.length < 250000 || size < 300) return out;
  }
}
function wire() {
  $("offerAdd").onclick = () => form();
  $("oType").onchange = showFields;
  $("offerCancel").onclick = () => $("offerForm").classList.add("hide");
  $("offerForm").onsubmit = async e => {
    e.preventDefault();
    if (!await askPin(editing ? "Save this offer" : "Create this offer")) return;
    try {
      const file = $("oPhoto").files[0], cfg = ctx.cfg();
      const id = editing?.id || "of" + newCode().toLowerCase();
      const data = { type: $("oType").value, title: $("oTitle").value.trim(), details: $("oDetails").value.trim(), terms: $("oTerms").value.trim(),
        // purane bheje hue link ki tareekh na bigde
        expiry: occasion($("oType").value) ? editing?.expiry || "" : $("oExpiry").value,
        msg: occasion($("oType").value) ? "" : $("oMsg").value.trim(),
        before: days("oBefore", 7), after: days("oAfter", 0),
        photo: file ? await photo(file) : $("oNoPhoto").checked ? "" : editing?.photo || "", shop: cfg.businessName, color: cfg.color,
        logo: cfg.logo || "", deleted: false, updated: Date.now() };
      await setDoc(doc(ctx.db(), "offers", id), data);
      list = [{ ...data, id, _s: 0 }, ...list.filter(o => o.id !== id)]; saveBig("offers", list);
      $("offerForm").classList.add("hide"); await show();
    } catch (x) { $("offerMsg").textContent = x.code === "permission-denied" ? "Not allowed. This offer type may be switched off, or the new rules are not published." : "Could not save: " + x.message; }
  };
  $("offerRows").onclick = async e => {
    const { edit, del } = e.target.dataset, o = list.find(x => x.id === (edit || del));
    if (!o) return;
    if (edit) return form(o);
    if (!await askPin(`Delete the offer "${o.title}". Its links will show that the offer has ended.`)) return;
    try {
      const { id, _s, ...data } = o;
      await setDoc(doc(ctx.src()[_s].db, "offers", id), { ...data, deleted: true, updated: Date.now() });
      o.deleted = true; saveBig("offers", list); await show();
    } catch (x) { alert("Could not delete: " + x.message); }
  };
  $("occasionSave").onclick = async () => {
    if (!await askPin("Change the birthday and anniversary offers")) return;
    try {
      const data = { bdayOffer: $("bdayOfferSel").value, annivOffer: $("annivOfferSel").value };
      await setDoc(doc(ctx.db(), "settings", "profile"), data, { merge: true });
      Object.assign(ctx.cfg(), data); $("occasionMsg").textContent = "Saved.";
    } catch (x) { $("occasionMsg").textContent = "Could not save: " + x.message; }
  };
  $("offerRefresh").onclick = async () => { await refresh(); await show(); };
  // counter par code check
  $("codeForm").onsubmit = async e => {
    e.preventDefault(); checked = null; $("codeUse").classList.add("hide");
    const code = $("codeInput").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!code) return;
    try {
      for (const s of ctx.src()) {
        const ref = doc(s.db, "coupons", code), c = (await getDoc(ref)).data();
        if (!c) continue;
        const o = list.find(o => o.id === c.offer);
        const [from, till] = o && c.on ? window_(o, c.on) : ["", ""], today = istDay(Date.now());
        const state = c.used ? "Already used" : !o || !live(o) || (till && today > till) ? "Offer has ended" : from && today < from ? `Not started yet (from ${from})` : "Valid";
        $("codeResult").textContent = `${state}: ${o?.title || "offer"}${c.name ? " for " + c.name : ""}`;
        if (state === "Valid") { checked = ref; $("codeUse").classList.remove("hide"); }
        return;
      }
      $("codeResult").textContent = "No offer found for this code.";
    } catch (x) { $("codeResult").textContent = "Could not check: " + x.message; }
  };
  $("codeUse").onclick = async () => {
    if (!checked || !await askPin("Mark this code as used")) return;
    try { await updateDoc(checked, { used: true, usedAt: serverTimestamp() }); $("codeResult").textContent = "Marked as used."; $("codeUse").classList.add("hide"); checked = null; }
    catch (x) { $("codeResult").textContent = "Could not mark: " + x.message; }
  };
}
