export const validPin = p => /^\d{4,8}$/.test(p);
export async function hashPin(salt, pin) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pin));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
export async function newPin(pin) {
  const salt = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, "0")).join("");
  return { salt, hash: await hashPin(salt, pin) };
}
