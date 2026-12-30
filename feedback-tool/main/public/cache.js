// Browser mein data rakhna, taaki Firebase se sirf naya aaye.
// "Keep me logged in" ho to localStorage, warna sessionStorage (tab band = data gayab).
import { Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
let box = sessionStorage, prefix = "rfc:none:";
export function openCache(keep, id) { box = keep ? localStorage : sessionStorage; prefix = `rfc:${id}:`; }
export function load(name) {
  try { return JSON.parse(box.getItem(prefix + name), (k, v) => v && v.$t ? new Timestamp(v.$t[0], v.$t[1]) : v); } catch { return null; }
}
export function save(name, value) {
  try { box.setItem(prefix + name, JSON.stringify(value, function (k, v) {
    const o = this[k]; return o && typeof o.toMillis === "function" ? { $t: [o.seconds, o.nanoseconds] } : v; })); }
  catch { try { box.removeItem(prefix + name); } catch {} } // jagah bhar gayi: purana data na rahe
}
export function clearCache() {
  try { for (const s of [localStorage, sessionStorage]) Object.keys(s).filter(k => k.startsWith("rfc:")).forEach(k => s.removeItem(k)); } catch {}
}
