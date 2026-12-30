// Owner PIN: screen ka taala. Manager dashboard chala sakta hai, par ye kaam nahi.
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { hashPin, newPin } from "./pinhash.js";

const $ = id => document.getElementById(id);
let home, wrong = 0, lockedUntil = 0, waiting = null;
export const initPin = db => home = db;
export const changePin = async pin => setDoc(doc(home, "settings", "pin"), await newPin(pin));

function close(result) {
  $("pinBox").classList.add("hide"); $("pinInput").value = "";
  const w = waiting; waiting = null; w?.(result);
}
// openWindow: WhatsApp ki khidki OK dabate hi kholni padti hai, warna browser rok deta hai
export function askPin(what, openWindow) {
  close(false);
  $("pinWhat").textContent = what; $("pinErr").textContent = ""; $("pinBox").classList.remove("hide"); $("pinInput").focus();
  return new Promise(done => {
    waiting = done;
    $("pinForm").onsubmit = async e => {
      e.preventDefault();
      if (Date.now() < lockedUntil) return $("pinErr").textContent = "Too many wrong tries. Wait one minute.";
      const pin = $("pinInput").value, w = openWindow ? window.open("") : null;
      try {
        const saved = (await getDoc(doc(home, "settings", "pin"))).data();
        if (!saved) { w?.close(); return $("pinErr").textContent = "Owner PIN is not set. Please ask your provider to set it."; }
        if (await hashPin(saved.salt, pin) !== saved.hash) {
          w?.close();
          if (++wrong >= 5) { wrong = 0; lockedUntil = Date.now() + 60000; }
          $("pinInput").value = ""; return $("pinErr").textContent = "Wrong PIN.";
        }
        wrong = 0; close(openWindow ? { win: w } : true);
      } catch (x) { w?.close(); $("pinErr").textContent = "Could not check the PIN. Publish the new Firestore rules (see SETUP.md)."; console.warn(x); }
    };
    $("pinCancel").onclick = () => close(false);
  });
}
