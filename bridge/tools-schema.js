// Schema canonico dei tool esposti all'LLM.
// Condiviso tra l'API HTTP (bridge.js) e il server MCP (mcp.js).
// Ogni tool viene inoltrato all'estensione, che lo esegue sulla scheda attiva.

const TOOLS = [
  {
    name: "browser_list",
    description:
      "Elenca i browser connessi al bridge (id, nome parlante, scheda attuale) e quale è selezionato. Usalo quando ci sono più browser per sapere a quale indirizzare i comandi.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "browser_use",
    description:
      "Seleziona il browser di default per i comandi successivi, per nome (es. 'Wheels KDP') o id. Serve quando sono connessi più browser.",
    inputSchema: {
      type: "object",
      properties: { browser: { type: "string", description: "Nome o id del browser" } },
      required: ["browser"],
      additionalProperties: false,
    },
  },
  {
    name: "browser_snapshot",
    description:
      "Restituisce lo stato della scheda attiva: titolo, URL e la lista degli elementi interattivi NUMERATI (indice) con tag/testo/attributi. Usa gli indici per click/type. Chiama questo (o browser_screenshot) prima di agire.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "browser_screenshot",
    description:
      "Come browser_snapshot ma restituisce anche uno SCREENSHOT PNG della porzione visibile, con i riquadri numerati sovrimpressi (set-of-marks). Usalo quando il layout conta.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "browser_navigate",
    description: "Apre un URL completo (https://...) nella scheda attiva.",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", description: "URL completo" } },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "browser_click",
    description: "Clicca l'elemento con l'indice indicato (dall'ultimo snapshot/screenshot).",
    inputSchema: {
      type: "object",
      properties: { index: { type: "integer", description: "Indice elemento" } },
      required: ["index"],
      additionalProperties: false,
    },
  },
  {
    name: "browser_type",
    description:
      "Scrive testo nel campo con l'indice indicato. Se submit=true invia (Invio) dopo aver scritto.",
    inputSchema: {
      type: "object",
      properties: {
        index: { type: "integer" },
        text: { type: "string" },
        submit: { type: "boolean", description: "Invio dopo la scrittura (default false)" },
      },
      required: ["index", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "browser_scroll",
    description: "Scorre la pagina. direction: down|up|top|bottom. amount in pixel (default 600).",
    inputSchema: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["down", "up", "top", "bottom"] },
        amount: { type: "integer" },
      },
      required: ["direction"],
      additionalProperties: false,
    },
  },
  {
    name: "browser_go_back",
    description: "Torna alla pagina precedente nella cronologia della scheda.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "browser_get_text",
    description: "Restituisce il testo visibile della pagina (per leggere/riassumere).",
    inputSchema: {
      type: "object",
      properties: { goal: { type: "string", description: "Cosa cerchi (facoltativo)" } },
      additionalProperties: false,
    },
  },
  {
    name: "browser_eval",
    description:
      "Esegue codice JavaScript nel contesto della pagina attiva (come la console DevTools, via protocollo debugger: bypassa la CSP). Restituisce il valore dell'ultima espressione, attendendo le Promise. Potente: usare con cautela, solo su richiesta.",
    inputSchema: {
      type: "object",
      properties: { code: { type: "string", description: "Codice JS da eseguire" } },
      required: ["code"],
      additionalProperties: false,
    },
  },
  {
    name: "browser_wait",
    description: "Attende alcuni secondi (per contenuti dinamici). Max 10.",
    inputSchema: {
      type: "object",
      properties: { seconds: { type: "number" } },
      required: ["seconds"],
      additionalProperties: false,
    },
  },
];

module.exports = { TOOLS };
