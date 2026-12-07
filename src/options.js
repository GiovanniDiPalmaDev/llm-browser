const DEFAULTS = { bridgePort: 8787, confirmMode: "risky", browserName: "" };
const $ = (id) => document.getElementById(id);

chrome.storage.local.get("config", ({ config }) => {
  const c = { ...DEFAULTS, ...(config || {}) };
  $("bridgePort").value = c.bridgePort;
  $("browserName").value = c.browserName || "";
  // Migrazione dal vecchio confirmEnabled (booleano).
  let mode = c.confirmMode;
  if (!mode && typeof c.confirmEnabled === "boolean") mode = c.confirmEnabled ? "all" : "none";
  $("confirmMode").value = mode || "risky";
});

$("save").addEventListener("click", () => {
  chrome.storage.local.get("config", ({ config }) => {
    const merged = {
      ...(config || {}),
      bridgePort: parseInt($("bridgePort").value, 10) || DEFAULTS.bridgePort,
      confirmMode: $("confirmMode").value,
      browserName: $("browserName").value.trim(),
    };
    chrome.storage.local.set({ config: merged }, () => {
      $("status").textContent = "Salvato ✓ (riconnetti dal pannello se cambi la porta)";
      setTimeout(() => ($("status").textContent = ""), 2500);
      chrome.runtime.sendMessage({ channel: "control", type: "reconnect" }).catch(() => {});
    });
  });
});
