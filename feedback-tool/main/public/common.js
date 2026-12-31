export const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
export const DEFAULTS = {
  businessName: "Feedback", color: "#5b3df5", logo: "", placeId: "",
  reasons: ["Food", "Service", "Ambience", "Staff", "Price", "Other"],
  askStaff: true, askSource: true,
  sources: ["Friends & Family", "Walking by", "Google", "Instagram", "Other"],
  useStorage: false, qrUrl: "",
  shortName: "", needName: false, needPhone: false, ratingStyle: "stars", ownHappy: [], ownSad: [], ownOnly: false, birthdayMsg: "", anniversaryMsg: "", tables: 0
};
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// din hamesha India time (IST) ke hisaab se
export const istDay = ms => new Date(ms + 19800000).toISOString().slice(0, 10);
export const istStart = d => new Date(d + "T00:00:00.000+05:30");
export const istEnd = d => new Date(d + "T23:59:59.999+05:30");
export const licenseEnd = l => l.testMode ? l.testEndDate : l.expiryDate;
export const isOpen = l => !!(l && l.active && l.qrOn && licenseEnd(l) && licenseEnd(l).toMillis() > Date.now());
// bare Place ID ya poora review link, dono chalte hain
export const cleanPlace = v => (String(v).match(/placeid=([^&\s"']+)/i)?.[1] || String(v)).trim();
// rules mein in characters wali keys se bachne ke liye
export const cleanList = (text, max) => [...new Set(text.split("\n").map(s => s.replace(/[.#$\[\]\/]/g, " ").trim().slice(0, 30)).filter(Boolean))].slice(0, max);
// search keys: naam ke shuru ke akshar + 10 digit mobile
export function searchKeys(name, mobile) {
  const keys = new Set(), n = name.toLowerCase().trim();
  [n, ...n.split(/\s+/)].forEach(w => { for (let i = 1; i <= Math.min(w.length, 20); i++) keys.add(w.slice(0, i)); });
  const d = mobile.replace(/\D/g, "").slice(-10);
  const list = [...keys].slice(0, 59);
  if (d) list.push(d);
  return list;
}
export const searchTerm = q => /^[\d\s+\-()]+$/.test(q) ? q.replace(/\D/g, "").slice(-10) : q.toLowerCase().trim().slice(0, 20);
