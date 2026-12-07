# LLM Browser

**Il browser come strumento (tool) per un LLM qualsiasi.** Funziona come l'estensione
browser di Claude, ma è più aperto: espone il browser via **MCP** e via **API HTTP**, così
puoi collegarci non solo Claude, ma qualunque client o agente — Claude Desktop, Claude Code,
Cursor, altri IDE compatibili MCP, oppure uno script custom o `curl`.

L'estensione non ragiona: fornisce azioni (naviga, leggi la pagina, clicca, scrivi,
screenshot…). È l'LLM a decidere cosa fare e a usarla come tool.

> ⚠️ **Dà a un LLM il controllo di un browser reale e loggato.** Leggi gli
> [Avvisi di sicurezza](#avvisi-di-sicurezza) prima di usarlo.

```
LLM / client            Bridge locale (Node)            Estensione Chrome        Pagina
──────────────        ────────────────────────        ──────────────────       ──────
Claude Desktop/Code ─┐
Cursor / IDE MCP     ├─ MCP (stdio)  → mcp.mjs ─┐
agente custom / curl ┘  HTTP  →  :8799  ────────┼─ bridge.js ── WebSocket :8787 ── background ── content → DOM
                                                 └─ (stessa coda di comandi)
```

- L'estensione fa da **client WebSocket** verso il bridge (non può fare da server).
- Il **bridge** (`bridge/bridge.js`) tiene due porte: WebSocket `:8787` per l'estensione, HTTP `:8799` per gli agenti.
- Il **server MCP** (`bridge/mcp.mjs`) espone i tool ai client MCP e li inoltra all'HTTP del bridge.
- **Più browser** possono connettersi allo stesso bridge: vedi [Più browser sullo stesso bridge](#più-browser-sullo-stesso-bridge).

## Requisiti

- **Google Chrome** (o un browser Chromium con il supporto estensioni MV3), versione ≥ 116.
- **Node.js** ≥ 18 (per il bridge e il server MCP).

## Installazione

L'estensione e il bridge sono due pezzi separati: l'estensione **non** si installa da
terminale, va caricata a mano in Chrome.

### 1) Caricare l'estensione in Chrome

Il Manifest V3 non si installa via riga di comando: va caricato **non pacchettizzato**
(in futuro, eventualmente, dal Chrome Web Store).

1. Scarica/clona questo repository.
2. Apri `chrome://extensions`.
3. Attiva la **Modalità sviluppatore** (interruttore in alto a destra).
4. **Carica estensione non pacchettizzata** → seleziona la cartella del progetto (quella che contiene `manifest.json`).
5. Apri il pannello (icona dell'estensione) e, in ⚙ **Opzioni**, imposta la **porta** (default 8787), il **nome** di questo browser e il **livello di conferma**.

### 2) Avviare il bridge

```powershell
cd <percorso>/llm-browser/bridge
npm install
node bridge.js
```

Nel pannello dell'estensione il pallino diventa **verde** (Connesso). Porte personalizzabili
con le variabili d'ambiente `WS_PORT` e `HTTP_PORT`.

### 3a) Collegarlo a un client MCP

**Claude Code** — un comando:

```powershell
claude mcp add llm-browser -- node <percorso>/llm-browser/bridge/mcp.mjs
```

**Claude Desktop** — in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "llm-browser": {
      "command": "node",
      "args": ["<percorso>/llm-browser/bridge/mcp.mjs"],
      "env": { "BRIDGE_URL": "http://127.0.0.1:8799" }
    }
  }
}
```

**Cursor / altri IDE MCP**: aggiungi un server con `command: node`, `args: [<percorso>/bridge/mcp.mjs]`.

Dopo il riavvio del client vedrai i tool `browser_*`. Il bridge e l'estensione devono essere
in esecuzione.

### 3b) Usarlo da codice / curl (API HTTP)

```powershell
# stato connessione
curl http://127.0.0.1:8799/status

# elenco tool
curl http://127.0.0.1:8799/tools

# leggere la pagina attiva
curl -X POST http://127.0.0.1:8799/call -H "Content-Type: application/json" -d '{"tool":"browser_snapshot"}'

# navigare
curl -X POST http://127.0.0.1:8799/call -H "Content-Type: application/json" -d '{"tool":"browser_navigate","args":{"url":"https://example.com"}}'

# cliccare l'elemento 3 (dagli indici dello snapshot)
curl -X POST http://127.0.0.1:8799/call -H "Content-Type: application/json" -d '{"tool":"browser_click","args":{"index":3}}'
```

Risposta: `{"ok":true,"result":...}` oppure `{"ok":false,"error":"..."}`.

## Tool disponibili

| Tool | Argomenti | Cosa fa |
|------|-----------|---------|
| `browser_snapshot` | — | titolo, URL, elementi interattivi numerati |
| `browser_screenshot` | — | come sopra + PNG con riquadri numerati |
| `browser_navigate` | `url` | apre un URL |
| `browser_click` | `index` | clicca l'elemento numerato |
| `browser_type` | `index`, `text`, `submit?` | scrive (ed eventualmente invia) |
| `browser_scroll` | `direction`, `amount?` | scorre la pagina |
| `browser_go_back` | — | indietro |
| `browser_get_text` | `goal?` | testo visibile della pagina |
| `browser_eval` | `code` | esegue JS nella pagina (via protocollo debugger) |
| `browser_wait` | `seconds` | attende (max 10s) |
| `browser_list` | — | elenca i browser connessi (id, nome, scheda) |
| `browser_use` | `browser` | sceglie il browser di default per i comandi (nome o id) |

**Flusso tipico per l'LLM:** `browser_snapshot` (o `browser_screenshot`) → ragiona →
`browser_click` / `browser_type` con l'indice → di nuovo snapshot per verificare.

## Conferme a tre livelli

Dalle Opzioni dell'estensione si sceglie quanto l'LLM può agire senza chiedere:

- **Tutte** — ogni azione (click, scrittura, navigazione) chiede conferma nel pannello.
- **Solo rischiose** (default) — passano senza conferma navigazione/click/scroll normali;
  chiedono OK per acquisti, login, invii/submit e campi password — anche quando è l'LLM a comandare.
- **Nessuna** — nessuna conferma (usalo solo se sai cosa stai facendo).

Le conferme compaiono nel pannello laterale: tienilo aperto quando lavori con le conferme attive.

## Scheda dedicata

L'agente apre e usa una **scheda propria** e non tocca quelle già aperte. La scheda è raccolta
in un **gruppo giallo** con etichetta e ha un **bordo giallo** sulla pagina, così è sempre
evidente quando è l'agente a pilotare il browser.

## Più browser sullo stesso bridge

Il bridge gestisce la **multiutenza**: più browser/profili Chrome possono connettersi allo
stesso bridge locale contemporaneamente.

- Ogni browser ha un **nome parlante** (Opzioni → *Identità browser*).
- Con `browser_list` vedi quelli connessi; con `browser_use` scegli quale pilotare (per nome o id),
  oppure passi `"browser":"Nome"` nel corpo della chiamata HTTP.
- Utile quando ogni Chrome è loggato con un profilo o un account diverso.
- Più macchine: ognuna esegue il proprio bridge (localhost); il nome distingue i browser
  sullo **stesso** bridge.

## Avvisi di sicurezza

Leggi questa sezione prima di usare LLM Browser.

- **Pieno controllo di un browser reale e loggato.** L'LLM può navigare, cliccare, scrivere nei
  form ed **eseguire JavaScript** nella pagina (`browser_eval`, via protocollo debugger). In
  pratica può fare tutto ciò che potresti fare tu nelle schede a cui ha accesso.
- **Attenzione agli account sensibili.** Non usarlo su profili loggati su servizi critici
  (banca, email principale, account di pagamento) a meno di averne davvero bisogno e di
  supervisionare le azioni.
- **Le conferme sono il tuo paracadute.** Tieni il livello su *Solo rischiose* (o *Tutte*) e
  tieni aperto il pannello: acquisti, login e invii passano solo se dai l'OK.
- **Gira solo in locale.** Bridge e API ascoltano esclusivamente su `127.0.0.1`: non sono
  esposti in rete. Non reindirizzarli verso l'esterno.
- **Tienilo spento quando non lo usi.** Chiudi il bridge (la finestra Node) quando hai finito,
  così nessun client può pilotare il browser.

## Note e limiti

- Niente pagine `chrome://` / Web Store. La prima azione su una scheda nuova dev'essere `browser_navigate`.
- Gli **indici** valgono finché la pagina non cambia: dopo una navigazione, rifai lo snapshot.

## Struttura

```
manifest.json
src/
  background.js   client WebSocket del bridge; esegue i tool + conferme
  content.js      DOM, riquadri numerati, esecuzione azioni nella pagina
  tools.js        regole di conferma (azioni rischiose)
  sidepanel.*     pannello stato connessione + conferme
  options.*       porta bridge + nome browser + livello conferme
bridge/
  bridge.js       WebSocket (estensione) + API HTTP (agenti)
  mcp.mjs         server MCP (stdio) → HTTP del bridge
  tools-schema.js schema condiviso dei tool
  package.json
icons/
```

## Licenza

[MIT](LICENSE).

---

## English (short version)

**LLM Browser** turns a real Chrome browser into a tool any LLM can drive. It works like
Claude's built-in browser extension, but it's more open: the browser is exposed over **MCP**
and a plain **HTTP API**, so you can connect it to Claude Desktop, Claude Code, Cursor, any
MCP-compatible IDE, or your own agent/script — not just Claude.

- A Chrome MV3 extension acts as a **WebSocket client** to a local **bridge** (`bridge/bridge.js`).
- The bridge exposes a **WebSocket** port (`:8787`) for the extension and an **HTTP API** (`:8799`) for agents.
- `bridge/mcp.mjs` is an **MCP stdio server** that forwards tool calls to the bridge's HTTP API.
- The bridge is **multi-browser**: several Chrome profiles can connect at once, each with a
  friendly name; pick one with `browser_list` / `browser_use`.
- Risky actions (purchases, logins, submits, password fields) ask for confirmation in the panel —
  **three levels**: All / Risky only (default) / None.

**Quick start:** load the extension unpacked from `chrome://extensions` (Developer mode →
*Load unpacked* → the project folder), then `cd bridge && npm install && node bridge.js`, and
add the MCP server to your client, e.g.:

```bash
claude mcp add llm-browser -- node <path>/llm-browser/bridge/mcp.mjs
```

> ⚠️ **Security:** this gives an LLM full control of a logged-in browser (DOM actions and JS
> `eval` via the debugger protocol). It listens only on `127.0.0.1`. Keep the bridge off when
> you're not using it, avoid sensitive accounts, and keep confirmations on — they're your safety net.

---
Sviluppato da Giovanni Di Palma con l'ausilio di coding agent.
