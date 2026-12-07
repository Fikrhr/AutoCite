import { FORMATS } from "./lib/formats.js";
import { PAYWALL, isPremium } from "./lib/plan.js";
const $ = (id) => document.getElementById(id);
// Format selain APA hanya bisa dipilih bila Premium (atau PAYWALL dimatikan).
function buildFormats(premium, selected) {
  const sel = $("format");
  sel.innerHTML = Object.entries(FORMATS).map(([k, v]) => {
    const locked = PAYWALL && !premium && k !== "apa";
    return `<option value="${k}"${locked ? " disabled" : ""}>${v}${locked ? " (Premium)" : ""}</option>`;
  }).join("");
  sel.value = !PAYWALL || premium || selected === "apa" ? (selected || "apa") : "apa";
  $("format-note").hidden = !PAYWALL || premium;
}

Promise.all([chrome.storage.local.get("prefs"), isPremium()]).then(([{ prefs }, premium]) => {
  $("count").value = String(prefs?.count || 5);
  buildFormats(premium, prefs?.format || "apa");
});

$("save").onclick = async () => {
  const fmt = !PAYWALL || (await isPremium()) ? $("format").value : "apa"; // akun Free selalu APA
  const { prefs: old } = await chrome.storage.local.get("prefs");
  await chrome.storage.local.set({ prefs: { ...(old || {}), format: fmt, count: Number($("count").value) } });
  $("msg").textContent = "Tersimpan.";
};
