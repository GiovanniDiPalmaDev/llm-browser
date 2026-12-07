#!/usr/bin/env node
// Server MCP (stdio) di LLM Browser.
// Espone i tool del browser a un client MCP (Claude Desktop, Claude Code, Cursor...)
// e li inoltra all'API HTTP del bridge, che parla con l'estensione Chrome.
//
// Richiede che il bridge (bridge.js) sia in esecuzione e che l'estensione sia connessa.
// Config client:  comando "node", args ["<percorso>/bridge/mcp.mjs"],
//                 env opzionale BRIDGE_URL (default http://127.0.0.1:8799).

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import schema from "./tools-schema.js";

const { TOOLS } = schema;
const BRIDGE_URL = (process.env.BRIDGE_URL || "http://127.0.0.1:8799").replace(/\/+$/, "");

async function callBridge(tool, args) {
  let res;
  try {
    res = await fetch(`${BRIDGE_URL}/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool, args }),
    });
  } catch (e) {
    throw new Error(
      `Bridge non raggiungibile su ${BRIDGE_URL}. Avvia 'node bridge.js'. (${e.message})`
    );
  }
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "errore bridge");
  return data.result;
}

function elementsToText(result) {
  if (!result || !Array.isArray(result.elements)) return "";
  const lines = result.elements.map((it) => {
    const extra = [
      it.type && `type=${it.type}`,
      it.placeholder && `placeholder="${it.placeholder}"`,
      it.ariaLabel && `aria="${it.ariaLabel}"`,
      it.href && `href=${String(it.href).slice(0, 60)}`,
    ]
      .filter(Boolean)
      .join(" ");
    return `[${it.index}] <${it.tag}> ${it.text}${extra ? "  (" + extra + ")" : ""}`;
  });
  return (
    `PAGINA: ${result.title || ""}\nURL: ${result.url || ""}\n\nELEMENTI INTERATTIVI:\n` +
    (lines.join("\n") || "(nessuno)")
  );
}

function toContent(name, result) {
  // Screenshot: testo elementi + immagine PNG.
  if (name === "browser_screenshot" && result && result.image) {
    const b64 = String(result.image).replace(/^data:image\/\w+;base64,/, "");
    return [
      { type: "text", text: elementsToText(result) },
      { type: "image", data: b64, mimeType: "image/png" },
    ];
  }
  if (name === "browser_snapshot") {
    return [{ type: "text", text: elementsToText(result) }];
  }
  if (name === "browser_list") {
    const bs = (result && result.browsers) || [];
    if (!bs.length) return [{ type: "text", text: "Nessun browser connesso." }];
    const lines = bs.map(
      (b) => `${b.selected ? "➤ " : "  "}${b.name}  [${b.id.slice(0, 8)}]  ${b.tabTitle || ""} ${b.tabUrl || ""}`.trim()
    );
    return [{ type: "text", text: "Browser connessi:\n" + lines.join("\n") }];
  }
  if (name === "browser_get_text") {
    const r = result || {};
    return [{ type: "text", text: `PAGINA: ${r.title || ""}\nURL: ${r.url || ""}\n\n${r.text || ""}` }];
  }
  if (typeof result === "string") return [{ type: "text", text: result }];
  return [{ type: "text", text: JSON.stringify(result ?? "ok") }];
}

const server = new Server(
  { name: "llm-browser", version: "0.2.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  try {
    const result = await callBridge(name, args || {});
    return { content: toContent(name, result) };
  } catch (e) {
    return { content: [{ type: "text", text: "Errore: " + e.message }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("llm-browser MCP pronto (bridge:", BRIDGE_URL + ")");
