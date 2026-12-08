<div align="center">

<img src="icons/icon128.png" alt="LLM Browser logo" width="120" height="120" />

# LLM Browser

**Turn a real browser into a tool any LLM can drive.**

Like Claude's built-in browser extension — but open: the browser is exposed over **MCP** *and* a plain **HTTP API**, so you can connect it to Claude Desktop, Claude Code, Cursor, any MCP-compatible IDE, or your own agent or script.

[![License: MIT](https://img.shields.io/badge/License-MIT-FFC700.svg)](LICENSE)
![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-FF6A00.svg)
![Node.js ≥ 18](https://img.shields.io/badge/Node.js-%E2%89%A518-339933.svg)
![MCP](https://img.shields.io/badge/MCP-stdio%20%2B%20HTTP-1a1a1a.svg)

</div>

---

The extension does not reason: it provides actions (navigate, read the page, click, type,
screenshot…). The LLM decides what to do and uses it as a tool.

> ⚠️ **It gives an LLM control of a real, logged-in browser.** Read the
> [Security warnings](#security-warnings) before using it.

```
LLM / client            Local bridge (Node)             Chrome extension          Page
──────────────        ────────────────────────        ──────────────────       ──────
Claude Desktop/Code ─┐
Cursor / MCP IDE     ├─ MCP (stdio)  → mcp.mjs ─┐
custom agent / curl  ┘  HTTP  →  :8799  ────────┼─ bridge.js ── WebSocket :8787 ── background ── content → DOM
                                                 └─ (same command queue)
```

- The extension acts as a **WebSocket client** to the bridge (it cannot be a server).
- The **bridge** (`bridge/bridge.js`) holds two ports: WebSocket `:8787` for the extension, HTTP `:8799` for agents.
- The **MCP server** (`bridge/mcp.mjs`) exposes the tools to MCP clients and forwards them to the bridge's HTTP API.
- **Multiple browsers** can connect to the same bridge: see [Multiple browsers on one bridge](#multiple-browsers-on-one-bridge).

## Requirements

- **Google Chrome** (or a Chromium browser with MV3 extension support), version ≥ 116.
- **Node.js** ≥ 18 (for the bridge and the MCP server).

## Installation

The extension and the bridge are two separate pieces: the extension is **not** installed
from a terminal — you load it into Chrome by hand.

### 1) Load the extension into Chrome

Manifest V3 is not installed via the command line: load it **unpacked** (later, possibly,
from the Chrome Web Store).

1. Download/clone this repository.
2. Open `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. **Load unpacked** → select the project folder (the one containing `manifest.json`).
5. Open the panel (extension icon) and, in ⚙ **Options**, set the **port** (default 8787), this browser's **name**, and the **confirmation level**.

### 2) Start the bridge

```powershell
cd <path>/llm-browser/bridge
npm install
node bridge.js
```

The dot in the extension panel turns **green** (Connected). Ports are configurable via the
`WS_PORT` and `HTTP_PORT` environment variables.

### 3a) Connect it to an MCP client

**Claude Code** — one command:

```powershell
claude mcp add llm-browser -- node <path>/llm-browser/bridge/mcp.mjs
```

**Claude Desktop** — in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "llm-browser": {
      "command": "node",
      "args": ["<path>/llm-browser/bridge/mcp.mjs"],
      "env": { "BRIDGE_URL": "http://127.0.0.1:8799" }
    }
  }
}
```

**Cursor / other MCP IDEs**: add a server with `command: node`, `args: [<path>/bridge/mcp.mjs]`.

After restarting the client you'll see the `browser_*` tools. The bridge and the extension
must be running.

### 3b) Use it from code / curl (HTTP API)

```powershell
# connection status
curl http://127.0.0.1:8799/status

# list tools
curl http://127.0.0.1:8799/tools

# read the active page
curl -X POST http://127.0.0.1:8799/call -H "Content-Type: application/json" -d '{"tool":"browser_snapshot"}'

# navigate
curl -X POST http://127.0.0.1:8799/call -H "Content-Type: application/json" -d '{"tool":"browser_navigate","args":{"url":"https://example.com"}}'

# click element 3 (from the snapshot indices)
curl -X POST http://127.0.0.1:8799/call -H "Content-Type: application/json" -d '{"tool":"browser_click","args":{"index":3}}'
```

Response: `{"ok":true,"result":...}` or `{"ok":false,"error":"..."}`.

## Available tools

| Tool | Arguments | What it does |
|------|-----------|--------------|
| `browser_snapshot` | — | title, URL, numbered interactive elements |
| `browser_screenshot` | — | the above + a PNG with numbered boxes |
| `browser_navigate` | `url` | opens a URL |
| `browser_click` | `index` | clicks the numbered element |
| `browser_type` | `index`, `text`, `submit?` | types (and optionally submits) |
| `browser_scroll` | `direction`, `amount?` | scrolls the page |
| `browser_go_back` | — | goes back |
| `browser_get_text` | `goal?` | visible text of the page |
| `browser_eval` | `code` | runs JS in the page (via the debugger protocol) |
| `browser_wait` | `seconds` | waits (max 10s) |
| `browser_list` | — | lists connected browsers (id, name, tab) |
| `browser_use` | `browser` | picks the default browser for commands (name or id) |

**Typical loop for the LLM:** `browser_snapshot` (or `browser_screenshot`) → reason →
`browser_click` / `browser_type` with the index → snapshot again to verify.

## Three-level confirmations

From the extension's Options you choose how much the LLM can do without asking:

- **All** — every action (click, type, navigation) asks for confirmation in the panel.
- **Risky only** (default) — normal navigation/click/scroll pass without asking; purchases,
  logins, submits and password fields ask for an OK — even when the LLM is driving.
- **None** — no confirmation (use only if you know what you're doing).

Confirmations appear in the side panel: keep it open when working with confirmations enabled.

## Dedicated tab

The agent opens and uses its **own tab** and never touches the ones you already have open.
That tab is collected into a **yellow tab group** with a label and shows a **yellow border**
on the page, so it's always obvious when the agent is driving the browser.

## Multiple browsers on one bridge

The bridge handles **multi-tenancy**: several Chrome profiles/browsers can connect to the
same local bridge at once.

- Each browser has a **friendly name** (Options → *Browser identity*).
- `browser_list` shows the connected ones; `browser_use` picks which to drive (by name or id),
  or pass `"browser":"Name"` in the HTTP call body.
- Useful when each Chrome is logged into a different profile or account.
- Multiple machines: each runs its own bridge (localhost); the name distinguishes browsers on
  the **same** bridge.

## Security warnings

Read this before using LLM Browser.

- **Full control of a real, logged-in browser.** The LLM can navigate, click, fill forms and
  **run JavaScript** in the page (`browser_eval`, via the debugger protocol). In practice it
  can do anything you could do in the tabs it has access to.
- **Mind sensitive accounts.** Don't use it on profiles logged into critical services (bank,
  primary email, payment accounts) unless you really need to and you supervise the actions.
- **Confirmations are your safety net.** Keep the level on *Risky only* (or *All*) and keep
  the panel open: purchases, logins and submits pass only if you approve them.
- **Local only.** The bridge and API listen exclusively on `127.0.0.1`: they are not exposed
  to the network. Don't forward them outward.
- **Turn it off when you're not using it.** Close the bridge (the Node window) when you're
  done, so no client can drive the browser.

## Notes and limits

- No `chrome://` / Web Store pages. The first action on a new tab must be `browser_navigate`.
- **Indices** are valid until the page changes: after a navigation, take a fresh snapshot.

## Project structure

```
manifest.json
src/
  background.js   WebSocket client of the bridge; runs the tools + confirmations
  content.js      DOM, numbered boxes, running actions in the page
  tools.js        confirmation rules (risky actions)
  sidepanel.*     connection-status panel + confirmations
  options.*       bridge port + browser name + confirmation level
bridge/
  bridge.js       WebSocket (extension) + HTTP API (agents)
  mcp.mjs         MCP server (stdio) → bridge HTTP
  tools-schema.js shared tool schema
  package.json
icons/
```

## License

[MIT](LICENSE).

---

## Italiano (versione breve)

**LLM Browser** trasforma un browser reale in uno strumento (tool) che qualunque LLM può
pilotare. Funziona come l'estensione browser di Claude, ma è più aperto: espone il browser via
**MCP** e via **API HTTP**, così puoi collegarci Claude Desktop, Claude Code, Cursor, qualsiasi
IDE compatibile MCP o un tuo agente/script — non solo Claude.

- Un'estensione Chrome MV3 fa da **client WebSocket** verso un **bridge** locale (`bridge/bridge.js`).
- Il bridge espone una porta **WebSocket** (`:8787`) per l'estensione e un'**API HTTP** (`:8799`) per gli agenti.
- `bridge/mcp.mjs` è un **server MCP stdio** che inoltra le chiamate all'API HTTP del bridge.
- Il bridge è **multi-browser**: più Chrome/profili si connettono insieme, ognuno con un nome parlante; scegli quale pilotare con `browser_list` / `browser_use`.
- Le azioni rischiose (acquisti, login, invii, campi password) chiedono conferma nel pannello —
  **tre livelli**: Tutte / Solo rischiose (default) / Nessuna.

**Avvio rapido:** carica l'estensione non pacchettizzata da `chrome://extensions` (Modalità
sviluppatore → *Carica estensione non pacchettizzata* → la cartella del progetto), poi
`cd bridge && npm install && node bridge.js`, e aggiungi il server MCP al client, es.:

```bash
claude mcp add llm-browser -- node <percorso>/llm-browser/bridge/mcp.mjs
```

**Avvio automatico (Windows, senza finestra, con riavvio):** `bridge/bridge-watchdog.vbs` avvia
il bridge in finestra nascosta e lo **riavvia da solo** se Node si chiude o crasha (ciclo con
pausa di 3s). Per farlo partire a ogni login, copialo nella cartella *Esecuzione automatica*:

```
shell:startup  →  C:\Users\<utente>\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup
```

(già fatto il 2026-12-08: copia `LLM Browser Bridge.vbs`). Per disattivarlo, elimina quel file
dalla cartella Startup e chiudi `wscript.exe` + `node.exe`.

> **Nota:** su questa macchina si lavora via RDP (sessione non-console). Un'**Attività
> pianificata** classica fallisce l'avvio dei processi con `0xC0000142` (quirk del Task
> Scheduler in sessione RDP), perciò si usa la cartella *Esecuzione automatica*, che gira nella
> sessione di login corretta. Il watchdog copre anche il riavvio in caso di crash.

Altri avvii: `avvia-bridge.bat` (manuale, finestra visibile con i log) e
`avvia-bridge-nascosto.vbs` (manuale, nascosto, singola esecuzione, log in `bridge/bridge.log`).

> ⚠️ **Sicurezza:** dà a un LLM il pieno controllo di un browser loggato (azioni sul DOM ed
> `eval` JS via protocollo debugger). Ascolta solo su `127.0.0.1`. Tienilo spento quando non lo
> usi, evita gli account sensibili e lascia attive le conferme — sono il tuo paracadute.

---
Sviluppato da Giovanni Di Palma con l'ausilio di coding agent.
