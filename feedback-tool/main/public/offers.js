// Offers: restaurant banata hai, har customer ko apna link aur code
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc, istDay } from "./common.js";
import { load, save } from "./cache.js";
import { askPin } from "./pin.js";
import * as extra from "./extra.js";

const $ = id => document.getElementById(id);
export const TYPES = { birthday: "Birthday", anniversary: "Anniversary", special: "Special occasion", custom: "Custom" };
let ctx, list = [], types = [], ready = null, editing = null, checked = null;
const live = o => !o.deleted && o.expiry >= istDay(Date.now()) && types.includes(o.type);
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
  $("custOfferBox").classList.toggle("hide", !types.length);
  if (!types.length) return;
  list = load("offers");
  if (!list) await refresh();
}
async function refresh() {
  const map = new Map();
  for (const [i, s] of ctx.src().entries()) (await getDocs(collection(s.db, "offers")).catch(x => { if (!i) throw x; return { docs: [] }; }))
    .docs.forEach(d => { if (!map.has(d.id)) map.set(d.id, { ...d.data(), id: d.id, _s: i }); });
  list = [...map.values()]; save("offers", list);
}
// bina 0/O, 1/I wale akshar
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
export async function link(offer, customer, name) {
  const config = ctx.config(), key = `${name}@${config.projectId}`; // har project ka apna code
  let code = customer.codes?.[key];
  if (!code) {
    code = newCode();
    // purane storage wala offer naye project mein bhi rakho, taaki link chale
    if (offer._s) { const { id, _s, ...data } = offer; await setDoc(doc(ctx.db(), "offers", id), data); }
    await setDoc(doc(ctx.db(), "coupons", code), { offer: offer.id, name: customer.name || "", used: false });
  }
  const url = new URL("../../restaurant/public/offer.html", location.href);
  url.search = new URLSearchParams({ p: config.projectId, k: config.apiKey, c: code });
  return { url: url.href, code, key };
}
export function fillPicker(select) {
  const now = select.value;
  select.innerHTML = `<option value="">No offer (greeting only)</option>` + list.filter(live).map(o => `<option value="${esc(o.id)}">${esc(o.title)}</option>`).join("");
  select.value = list.some(o => o.id === now && live(o)) ? now : "";
}
export async function sendTo(c, id) {
  const offer = list.find(o => o.id === id && live(o)), cfg = ctx.cfg(), win = window.open("");
  try {
    let text = `Hi ${c.name || "there"}, greetings from ${cfg.businessName}!`;
    if (offer) {
      const who = await extra.customer(c.mobile) || c, out = await link(offer, who, offer.id);
      text = `Hi ${c.name || "there"}, ${cfg.businessName} has a special offer for you: ${offer.title}\n${out.url}`;
      if (who.codes?.[out.key] !== out.code) await extra.saveCustomer({ ...who, codes: { ...who.codes, [out.key]: out.code } });
    }
    extra.send(win, extra.waLink(c.mobile, text));
  } catch (x) { win?.close(); alert("Could not make the link: " + x.message); }
}

/* ---------- Offers tab ---------- */
export async function show() {
  await ready;
  const rows = list.filter(o => !o.deleted);
  $("offerRows").innerHTML = rows.map(o => `<tr><td>${esc(o.title)}</td><td>${TYPES[o.type]}</td><td>${esc(o.expiry)}</td>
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
  if (!o) return;
  $("oType").value = o.type; $("oTitle").value = o.title; $("oDetails").value = o.details; $("oTerms").value = o.terms; $("oExpiry").value = o.expiry;
}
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
  $("offerCancel").onclick = () => $("offerForm").classList.add("hide");
  $("offerForm").onsubmit = async e => {
    e.preventDefault();
    if (!await askPin(editing ? "Save this offer" : "Create this offer")) return;
    try {
      const file = $("oPhoto").files[0], cfg = ctx.cfg();
      const id = editing?.id || "of" + newCode().toLowerCase();
      const data = { type: $("oType").value, title: $("oTitle").value.trim(), details: $("oDetails").value.trim(), terms: $("oTerms").value.trim(), expiry: $("oExpiry").value,
        photo: file ? await photo(file) : $("oNoPhoto").checked ? "" : editing?.photo || "", shop: cfg.businessName, color: cfg.color,
        logo: cfg.logo || "", deleted: false, updated: Date.now() };
      await setDoc(doc(ctx.db(), "offers", id), data);
      list = [{ ...data, id, _s: 0 }, ...list.filter(o => o.id !== id)]; save("offers", list);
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
      o.deleted = true; save("offers", list); await show();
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
        const state = c.used ? "Already used" : !o || !live(o) ? "Offer has ended" : "Valid";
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
