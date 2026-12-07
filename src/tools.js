// Regole di conferma delle azioni (lato estensione).
// L'LLM comanda via bridge; qui decidiamo quali azioni richiedono l'OK umano.

export const RISKY_KEYWORDS = [
  "pay", "payment", "checkout", "buy", "order", "purchase", "subscribe",
  "delete", "remove", "confirm", "submit", "send", "transfer", "withdraw",
  "paga", "pagamento", "acquista", "ordina", "compra", "abbonati",
  "elimina", "cancella", "conferma", "invia", "bonifico", "acquisto",
  "password", "login", "sign in", "accedi", "logout",
];

/**
 * Decide se un'azione richiede conferma.
 * @param {string} name  nome azione normalizzato (navigate|click|type_text|go_back)
 * @param {object} args  argomenti del tool
 * @param {object} el    elemento target (se disponibile): {text,name,type,ariaLabel,placeholder}
 * @param {string} mode  'confirm' = conferma ogni azione; altrimenti solo le rischiose
 */
export function needsConfirmation(name, args, el, mode) {
  if (mode === "confirm") {
    return ["click", "type_text", "navigate", "go_back"].includes(name);
  }
  const hay = [args?.text, args?.url, el?.text, el?.name, el?.type, el?.ariaLabel, el?.placeholder]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (name === "type_text" && args?.submit) return true;
  if (el?.type === "password") return true;
  return (
    RISKY_KEYWORDS.some((k) => hay.includes(k)) &&
    ["click", "type_text", "navigate"].includes(name)
  );
}
