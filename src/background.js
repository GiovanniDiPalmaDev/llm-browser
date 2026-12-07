// Service worker: CLIENT del bridge locale.
// L'estensione NON ragiona: riceve chiamate di tool dal bridge (WebSocket),
// le esegue su una SCHEDA DEDICATA (aperta dall'agente, marcata in giallo),
// e restituisce il risultato. Le azioni rischiose chiedono conferma nel pannello.

import { needsConfirmation } from "./tools.js";

const DEFAULTS = {
  bridgePort: 8787,
  confirmMode: "risky", // "all" | "risky" | "none"
  browserName: "",
  browserId: "",
};

let socket = null;
let reconnectTimer = null;
const pendingConfirm = new Map();
let agentTabId = null;
let agentGroupId = null;

function getConfig() {
  return new Promise((resolve) =>
    chrome.storage.local.get("config", (r) => resolve({ ...DEFAULTS, ...(r.config || {}) }))
  );
}
function setConfig(patch) {
  return new Promise((resolve) =>
    chrome.storage.local.get("config", (r) => {
      const cfg = { ...DEFAULTS, ...(r.config || {}), ...patch };
      chrome.storage.local.set({ config: cfg }, () => resolve(cfg));
    })
  );
}
async function ensureIdentity() {
  const cfg = await getConfig();
  if (!cfg.browserId) return setConfig({ browserId: crypto.randomUUID() });
  return cfg;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function toPanel(event) { chrome.runtime.sendMessage({ channel: "panel", ...event }).catch(() => {}); }
function setBadge(on) {
  chrome.action.setBadgeText({ text: on ? "●" : "" }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color: on ? "#059669" : "#999" }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  connect();
});
chrome.runtime.onStartup.addListener(() => connect());

chrome.alarms.create("keepalive", { periodInMinutes: 0.4 });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name !== "keepalive") return;
  if (!socket || socket.readyState !== WebSocket.OPEN) connect();
  else send({ type: "ping" });
});

// --- connessione al bridge ---------------------------------------------------
async function connect() {
  const cfg = await ensureIdentity();
  try {
    socket = new WebSocket(`ws://127.0.0.1:${cfg.bridgePort}`);
  } catch (e) {
    scheduleReconnect();
    return;
  }
  socket.onopen = async () => {
    setBadge(true);
    send({ type: "hello", id: cfg.browserId, name: cfg.browserName || defaultName() });
    toPanel({ type: "status", connected: true });
    pushStatus();
  };
  socket.onclose = () => {
    setBadge(false);
    toPanel({ type: "status", connected: false });
    scheduleReconnect();
  };
  socket.onerror = () => { try { socket.close(); } catch (_) {} };
  socket.onmessage = async (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (_) { return; }
    if (msg.type === "ping") { send({ type: "pong" }); return; }
    if (msg.type === "call") {
      const out = await handleCall(msg.tool, msg.args || {});
      send({ type: "result", id: msg.id, ...out });
    }
  };
}
function defaultName() { return "Chrome " + (Math.random().toString(36).slice(2, 6)); }
function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 3000);
}
function send(obj) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(obj));
}

async function pushStatus() {
  try {
    const cfg = await getConfig();
    let tabUrl, tabTitle;
    if (agentTabId) {
      const t = await chrome.tabs.get(agentTabId).catch(() => null);
      if (t) { tabUrl = t.url; tabTitle = t.title; }
    }
    send({ type: "status", name: cfg.browserName || defaultName(), tabUrl, tabTitle });
    toPanel({ type: "tab", url: tabUrl, title: tabTitle });
  } catch (_) {}
}

// --- scheda dedicata dell'agente --------------------------------------------
async function ensureAgentTab() {
  if (agentTabId) {
    const t = await chrome.tabs.get(agentTabId).catch(() => null);
    if (t) return t;
    agentTabId = null;
  }
  const tab = await chrome.tabs.create({ url: "about:blank", active: true });
  agentTabId = tab.id;
  await markAgentTab();
  return tab;
}

async function markAgentTab() {
  const cfg = await getConfig();
  try {
    agentGroupId = await chrome.tabs.group({ tabIds: [agentTabId] });
    await chrome.tabGroups.update(agentGroupId, {
      color: "yellow",
      title: cfg.browserName || "LLM Browser",
    });
  } catch (_) {}
}

async function drawBorder(tabId) {
  const cfg = await getConfig();
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: "setBorder",
      on: true,
      label: cfg.browserName || "LLM Browser",
    });
  } catch (_) {}
}

async function ensureContentScript(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: "ping" });
    if (r && r.ok) return;
  } catch (_) {}
  await chrome.scripting.executeScript({ target: { tabId }, files: ["src/content.js"] });
  await sleep(200);
}
async function msg(tabId, m) { return chrome.tabs.sendMessage(tabId, m); }

// Mantieni bordo e identità quando la scheda dell'agente cambia pagina.
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (tabId === agentTabId && info.status === "complete") {
    if (!isSystemPage((await chrome.tabs.get(tabId).catch(() => ({})))?.url)) {
      await ensureContentScript(tabId).catch(() => {});
      drawBorder(tabId);
    }
    pushStatus();
  }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === agentTabId) { agentTabId = null; agentGroupId = null; }
});

// Esegue codice JS nel contesto della pagina via protocollo debugger (bypassa la CSP).
async function evalInPage(tabId, code) {
  const target = { tabId };
  await chrome.debugger.attach(target, "1.3");
  try {
    const res = await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
      expression: code, awaitPromise: true, returnByValue: true, timeout: 60000,
    });
    if (res.exceptionDetails) {
      const ex = res.exceptionDetails;
      throw new Error(ex.exception?.description || ex.text || "errore eval");
    }
    return res.result?.value;
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

function confirmAction(detail) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    pendingConfirm.set(id, resolve);
    toPanel({ type: "confirm", id, detail });
  });
}

const PAGE_TOOLS = [
  "browser_snapshot", "browser_screenshot", "browser_click",
  "browser_type", "browser_scroll", "browser_get_text",
];
function isSystemPage(url) {
  return /^chrome:\/\/|^edge:\/\/|^about:|chrome\.google\.com\/webstore|chromewebstore\.google\.com/.test(url || "");
}

// --- esecuzione dei tool -----------------------------------------------------
async function handleCall(tool, args) {
  try {
    const cfg = await getConfig();
    const tab = await ensureAgentTab();
    const needsPage = PAGE_TOOLS.includes(tool);
    if ((needsPage || tool === "browser_eval") && isSystemPage(tab.url)) {
      throw new Error("La scheda dell'agente è su una pagina vuota/di sistema. Usa prima browser_navigate.");
    }
    if (needsPage) { await ensureContentScript(tab.id); drawBorder(tab.id); }

    const level = cfg.confirmMode || "risky";
    if (level !== "none" && ["browser_click", "browser_type", "browser_navigate", "browser_go_back"].includes(tool)) {
      let target = null;
      if (needsPage && typeof args.index === "number") {
        const c = await msg(tab.id, { type: "collect", draw: false });
        if (c && c.ok) target = c.items[args.index] || null;
      }
      const mode = level === "all" ? "confirm" : "autonomous";
      if (needsConfirmation(mapName(tool), args, target, mode)) {
        toPanel({ type: "log", text: "In attesa di conferma…" });
        const approved = await confirmAction(describe(tool, args, target));
        if (!approved) return { ok: false, error: "Azione rifiutata dall'utente." };
      }
    }

    toPanel({ type: "log", text: "▶ " + describe(tool, args, null) });
    const result = await exec(tab, tool, args);
    pushStatus();
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function mapName(tool) {
  return {
    browser_click: "click", browser_type: "type_text",
    browser_navigate: "navigate", browser_go_back: "go_back",
  }[tool] || tool;
}

async function exec(tab, tool, args) {
  switch (tool) {
    case "browser_navigate":
      await chrome.tabs.update(tab.id, { url: args.url });
      await sleep(1500);
      return { ok: true, url: args.url };
    case "browser_go_back":
      await chrome.tabs.goBack(tab.id).catch(() => {});
      await sleep(1000);
      return { ok: true };
    case "browser_snapshot": {
      const c = await msg(tab.id, { type: "collect", draw: false });
      if (!c.ok) throw new Error(c.error || "collect fallito");
      return { url: c.url, title: c.title, elements: c.items };
    }
    case "browser_screenshot": {
      await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
      const c = await msg(tab.id, { type: "collect", draw: true });
      const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }).catch(() => null);
      await msg(tab.id, { type: "clearOverlay" }).catch(() => {});
      if (!c.ok) throw new Error(c.error || "collect fallito");
      return { url: c.url, title: c.title, elements: c.items, image };
    }
    case "browser_click": {
      const r = await msg(tab.id, { type: "click", index: args.index });
      await sleep(800);
      if (!r.ok) throw new Error(r.error);
      return { ok: true, ...r.result };
    }
    case "browser_type": {
      const r = await msg(tab.id, { type: "type", index: args.index, text: args.text, submit: !!args.submit });
      await sleep(args.submit ? 1500 : 400);
      if (!r.ok) throw new Error(r.error);
      return { ok: true };
    }
    case "browser_scroll": {
      const r = await msg(tab.id, { type: "scroll", direction: args.direction, amount: args.amount });
      await sleep(400);
      if (!r.ok) throw new Error(r.error);
      return { ok: true, ...r.result };
    }
    case "browser_get_text": {
      const r = await msg(tab.id, { type: "extract", goal: args.goal });
      if (!r.ok) throw new Error(r.error);
      return r.result;
    }
    case "browser_eval": {
      const value = await evalInPage(tab.id, args.code);
      return { value };
    }
    case "browser_wait": {
      const s = Math.min(10, Math.max(0, args.seconds || 1));
      await sleep(s * 1000);
      return { ok: true, waited: s };
    }
    default:
      throw new Error("Tool sconosciuto: " + tool);
  }
}

function describe(tool, args, target) {
  const t = target ? ` [${args.index}] "${target.text}"` : typeof args.index === "number" ? ` [${args.index}]` : "";
  switch (tool) {
    case "browser_navigate": return `Aprire ${args.url}`;
    case "browser_click": return `Cliccare${t}`;
    case "browser_type": return `Scrivere "${args.text}"${t}${args.submit ? " e inviare" : ""}`;
    case "browser_scroll": return `Scorrere ${args.direction}`;
    case "browser_go_back": return "Tornare indietro";
    case "browser_snapshot": return "Leggere la pagina";
    case "browser_screenshot": return "Screenshot della pagina";
    case "browser_get_text": return "Estrarre il testo";
    case "browser_eval": return "Eseguire codice nella pagina";
    case "browser_wait": return `Attendere ${args.seconds}s`;
    default: return tool;
  }
}

// --- messaggi dal pannello ---------------------------------------------------
chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  if (m.channel !== "control") return;
  if (m.type === "respond" && pendingConfirm.has(m.id)) {
    pendingConfirm.get(m.id)(m.value);
    pendingConfirm.delete(m.id);
    sendResponse({ ok: true });
  } else if (m.type === "getStatus") {
    getConfig().then((cfg) =>
      sendResponse({
        ok: true,
        connected: !!(socket && socket.readyState === WebSocket.OPEN),
        name: cfg.browserName || "",
      })
    );
    return true;
  } else if (m.type === "reconnect") {
    try { socket && socket.close(); } catch (_) {}
    connect();
    sendResponse({ ok: true });
  } else {
    sendResponse({ ok: false });
  }
  return true;
});

connect();
