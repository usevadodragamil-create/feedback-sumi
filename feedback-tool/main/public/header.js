// Account box: kis email se login hai, aur Log out
const $ = id => document.getElementById(id);
const show = open => { $("accMenu").classList.toggle("hide", !open); $("accBtn").setAttribute("aria-expanded", open); };
$("accBtn").onclick = e => { e.stopPropagation(); show($("accMenu").classList.contains("hide")); };
document.addEventListener("click", e => { if (!e.target.closest("#acc")) show(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape") show(false); });
export function account(name, email) {
  $("accName").textContent = name; $("accEmail").textContent = email; $("acc").classList.remove("hide");
}
