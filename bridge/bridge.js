#!/usr/bin/env node
// Bridge locale di LLM Browser (multi-browser).
// - WebSocket server: ci si connettono le ESTENSIONI Chrome (una per browser/profilo),
//   ognuna con un id stabile e un nome parlante.
// - HTTP API: la chiamano gli agenti/LLM (o curl) per usare il browser come tool.
//
// Più browser possono essere connessi insieme: si sceglie il target con il campo
// "browser" (nome o id) nella chiamata, oppure con browser_use (default persistente).
//
// Uso:  node bridge.js            (WS_PORT=8787  HTTP_PORT=8799)

const http = require("http");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const { TOOLS } = require("./tools-schema");

const WS_PORT = parseInt(process.env.WS_PORT || "8787", 10);
const HTTP_PORT = parseInt(process.env.HTTP_PORT || "8799", 10);
const CALL_TIMEOUT = parseInt(process.env.CALL_TIMEOUT || "120000", 10);

const browsers = new Map(); // id -> { ws, name, tabUrl, tabTitle }
let selectedId = null;
const pending = new Map(); // callId -> { resolve, reject, timer }

function log(...a) { console.error(new Date().toISOString(), ...a); }

function list() {
  return [...browsers.entries()].map(([id, b]) => ({
    id, name: b.name || "(senza nome)", tabUrl: b.tabUrl || null, tabTitle: b.tabTitle || null,
    selected: id === selectedId,
  }));
}

function resolveTarget(browser) {
  if (browser) {
    const q = String(browser).toLowerCase();
    for (const [id, b] of browsers) {
      if (id === browser || (b.name && b.name.toLowerCase() === q)) return id;
    }
    throw new Error(`Browser "${browser}" non connesso. Connessi: ${list().map((b) => b.name).join(", ") || "nessuno"}`);
  }
  if (selectedId && browsers.has(selectedId)) return selectedId;
  if (browsers.size === 1) return [...browsers.keys()][0];
  if (browsers.size === 0) throw new Error("Nessun browser connesso. Apri Chrome con l'estensione LLM Browser.");
  throw new Error(`Più browser connessi (${list().map((b) => b.name).join(", ")}). Specifica 'browser' o usa browser_use.`);
}

// ---- WebSocket: lato estensioni --------------------------------------------
const wss = new WebSocketServer({ port: WS_PORT, host: "127.0.0.1" });
wss.on("listening", () => log(`WS su ws://127.0.0.1:${WS_PORT} (estensioni)`));
wss.on("connection", (ws) => {
  let myId = null;
  ws.on("message", (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch (_) { return; }
    if (msg.type === "hello") {
      myId = msg.id || crypto.randomUUID();
      browsers.set(myId, { ws, name: msg.name || "(senza nome)", tabUrl: null, tabTitle: null });
      if (!selectedId) selectedId = myId;
      log(`Browser connesso: ${msg.name} (${myId.slice(0, 8)})`);
      return;
    }
    if (msg.type === "status") {
      if (!myId) return;
      const b = browsers.get(myId);
      if (b) { if (msg.name) b.name = msg.name; b.tabUrl = msg.tabUrl || null; b.tabTitle = msg.tabTitle || null; }
      return;
    }
    if (msg.type === "result" && msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      clearTimeout(p.timer); pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error || "errore sconosciuto"));
    }
  });
  ws.on("close", () => {
    if (myId && browsers.get(myId)?.ws === ws) {
      browsers.delete(myId);
      if (selectedId === myId) selectedId = [...browsers.keys()][0] || null;
      log(`Browser disconnesso (${myId.slice(0, 8)})`);
    }
  });
  ws.on("error", () => {});
});
wss.on("error", (e) => { log("WS server error:", e.message); process.exit(1); });

// Heartbeat: tiene vivi i service worker (MV3) e mantiene i WebSocket aperti.
setInterval(() => {
  for (const b of browsers.values()) {
    if (b.ws.readyState === b.ws.OPEN) { try { b.ws.send(JSON.stringify({ type: "ping" })); } catch (_) {} }
  }
}, 20000);

function forward(targetId, tool, args) {
  return new Promise((resolve, reject) => {
    const b = browsers.get(targetId);
    if (!b || b.ws.readyState !== b.ws.OPEN) return reject(new Error("Browser non più connesso."));
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("Timeout: nessuna risposta dall'estensione.")); }, CALL_TIMEOUT);
    pending.set(id, { resolve, reject, timer });
    b.ws.send(JSON.stringify({ type: "call", id, tool, args: args || {} }));
  });
}

async function callTool(tool, args, browser) {
  if (tool === "browser_list") return { browsers: list() };
  if (tool === "browser_use") {
    const id = resolveTarget(args && args.browser);
    selectedId = id;
    return { selected: browsers.get(id)?.name, id };
  }
  if (!TOOLS.find((t) => t.name === tool)) throw new Error(`Tool sconosciuto: ${tool}`);
  const id = resolveTarget(browser);
  return forward(id, tool, args);
}

// ---- HTTP API: lato LLM/agenti ---------------------------------------------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  const url = new URL(req.url, `http://127.0.0.1:${HTTP_PORT}`);

  if (req.method === "GET" && url.pathname === "/status") {
    return sendJson(res, 200, { ok: true, connected: browsers.size > 0, browsers: list() });
  }
  if (req.method === "GET" && url.pathname === "/tools") {
    return sendJson(res, 200, { ok: true, tools: TOOLS });
  }
  if (req.method === "POST" && url.pathname === "/call") {
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 2_000_000) req.destroy(); });
    req.on("end", async () => {
      let payload;
      try { payload = JSON.parse(body || "{}"); } catch (e) { return sendJson(res, 400, { ok: false, error: "JSON non valido" }); }
      if (!payload.tool) return sendJson(res, 400, { ok: false, error: "campo 'tool' mancante" });
      try {
        const result = await callTool(payload.tool, payload.args, payload.browser);
        return sendJson(res, 200, { ok: true, result });
      } catch (e) {
        return sendJson(res, 200, { ok: false, error: e.message });
      }
    });
    return;
  }
  sendJson(res, 404, { ok: false, error: "endpoint non trovato" });
});
server.listen(HTTP_PORT, "127.0.0.1", () =>
  log(`HTTP API su http://127.0.0.1:${HTTP_PORT} (GET /status, GET /tools, POST /call)`)
);
server.on("error", (e) => { log("HTTP server error:", e.message); process.exit(1); });

process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
