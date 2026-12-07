// Content script: vive nella pagina.
// - Trova gli elementi interattivi visibili e li numera (set-of-marks)
// - Disegna riquadri numerati sopra la pagina (per lo screenshot)
// - Esegue le azioni richieste dall'agente (click, type, scroll, ...)
// Comunica col background via chrome.runtime.onMessage.

(() => {
  if (window.__llmBrowserInjected) return;
  window.__llmBrowserInjected = true;

  const OVERLAY_ID = "__llm_browser_overlay__";
  let indexMap = new Map(); // index -> element

  const INTERACTIVE_SELECTOR = [
    "a[href]",
    "button",
    "input:not([type=hidden])",
    "select",
    "textarea",
    "[role=button]",
    "[role=link]",
    "[role=checkbox]",
    "[role=radio]",
    "[role=tab]",
    "[role=menuitem]",
    "[role=option]",
    "[role=switch]",
    "[contenteditable='']",
    "[contenteditable=true]",
    "summary",
    "[onclick]",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return false;
    if (
      rect.bottom < 0 ||
      rect.right < 0 ||
      rect.top > (window.innerHeight || document.documentElement.clientHeight) ||
      rect.left > (window.innerWidth || document.documentElement.clientWidth)
    )
      return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")
      return false;
    return true;
  }

  function labelFor(el) {
    const tag = el.tagName.toLowerCase();
    let text =
      (el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || "")
        .trim()
        .replace(/\s+/g, " ");
    if (text.length > 80) text = text.slice(0, 80) + "…";
    return { tag, text };
  }

  function collectInteractive() {
    indexMap = new Map();
    const nodes = Array.from(document.querySelectorAll(INTERACTIVE_SELECTOR));
    const seen = new Set();
    const items = [];
    for (const el of nodes) {
      if (seen.has(el)) continue;
      if (!isVisible(el)) continue;
      // Evita di contare un genitore se un figlio interattivo è già incluso
      seen.add(el);
      const rect = el.getBoundingClientRect();
      const { tag, text } = labelFor(el);
      const index = items.length;
      indexMap.set(index, el);
      items.push({
        index,
        tag,
        type: el.getAttribute("type") || "",
        text,
        name: el.getAttribute("name") || "",
        placeholder: el.getAttribute("placeholder") || "",
        ariaLabel: el.getAttribute("aria-label") || "",
        href: tag === "a" ? el.getAttribute("href") || "" : "",
        rect: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        },
      });
    }
    return items;
  }

  function clearOverlay() {
    const old = document.getElementById(OVERLAY_ID);
    if (old) old.remove();
  }

  const BORDER_ID = "__llm_browser_border__";
  function setBorder(on, label) {
    const old = document.getElementById(BORDER_ID);
    if (old) old.remove();
    if (!on) return;
    const wrap = document.createElement("div");
    wrap.id = BORDER_ID;
    Object.assign(wrap.style, {
      position: "fixed",
      inset: "0",
      border: "4px solid #f5c518",
      boxSizing: "border-box",
      pointerEvents: "none",
      zIndex: "2147483646",
    });
    const tag = document.createElement("div");
    tag.textContent = "● " + (label || "LLM Browser");
    Object.assign(tag.style, {
      position: "fixed",
      top: "0",
      left: "50%",
      transform: "translateX(-50%)",
      background: "#f5c518",
      color: "#1a1a1a",
      font: "bold 11px/1.4 system-ui, sans-serif",
      padding: "2px 10px",
      borderRadius: "0 0 6px 6px",
      pointerEvents: "none",
    });
    wrap.appendChild(tag);
    document.documentElement.appendChild(wrap);
  }

  const COLORS = ["#2563eb", "#dc2626", "#059669", "#d97706", "#7c3aed", "#db2777"];

  function drawOverlay(items) {
    clearOverlay();
    const root = document.createElement("div");
    root.id = OVERLAY_ID;
    Object.assign(root.style, {
      position: "fixed",
      inset: "0",
      pointerEvents: "none",
      zIndex: "2147483647",
    });
    for (const it of items) {
      const color = COLORS[it.index % COLORS.length];
      const box = document.createElement("div");
      Object.assign(box.style, {
        position: "fixed",
        left: it.rect.x + "px",
        top: it.rect.y + "px",
        width: it.rect.w + "px",
        height: it.rect.h + "px",
        border: `2px solid ${color}`,
        borderRadius: "2px",
        boxSizing: "border-box",
        pointerEvents: "none",
      });
      const tag = document.createElement("div");
      tag.textContent = it.index;
      Object.assign(tag.style, {
        position: "fixed",
        left: it.rect.x + "px",
        top: Math.max(0, it.rect.y - 16) + "px",
        background: color,
        color: "#fff",
        font: "bold 11px/1 monospace",
        padding: "2px 4px",
        borderRadius: "3px",
        pointerEvents: "none",
      });
      root.appendChild(box);
      root.appendChild(tag);
    }
    document.documentElement.appendChild(root);
  }

  function getPageText(goal) {
    // Testo visibile, compattato.
    const body = document.body ? document.body.innerText : "";
    let text = body.replace(/\n{3,}/g, "\n\n").trim();
    if (text.length > 12000) text = text.slice(0, 12000) + "\n…[troncato]";
    return {
      url: location.href,
      title: document.title,
      goal: goal || "",
      text,
    };
  }

  function setNativeValue(el, value) {
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
  }

  async function performType(index, text, submit) {
    const el = indexMap.get(index);
    if (!el) throw new Error(`Nessun elemento con indice ${index}`);
    el.scrollIntoView({ block: "center", behavior: "instant" });
    el.focus();
    if (el.isContentEditable) {
      el.textContent = text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    } else {
      setNativeValue(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      setNativeValue(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (submit) {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      el.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
      const form = el.form;
      if (form) {
        if (typeof form.requestSubmit === "function") form.requestSubmit();
        else form.submit();
      }
    }
    return { ok: true };
  }

  function performClick(index) {
    const el = indexMap.get(index);
    if (!el) throw new Error(`Nessun elemento con indice ${index}`);
    el.scrollIntoView({ block: "center", behavior: "instant" });
    el.focus?.();
    el.click();
    return { ok: true, href: el.getAttribute && el.getAttribute("href") };
  }

  function performScroll(direction, amount) {
    const px = amount || 600;
    if (direction === "down") window.scrollBy({ top: px, behavior: "instant" });
    else if (direction === "up") window.scrollBy({ top: -px, behavior: "instant" });
    else if (direction === "top") window.scrollTo({ top: 0, behavior: "instant" });
    else if (direction === "bottom")
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" });
    return { ok: true, scrollY: window.scrollY };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    (async () => {
      try {
        switch (msg.type) {
          case "ping":
            sendResponse({ ok: true });
            break;
          case "collect": {
            const items = collectInteractive();
            if (msg.draw) drawOverlay(items);
            sendResponse({ ok: true, items, url: location.href, title: document.title });
            break;
          }
          case "clearOverlay":
            clearOverlay();
            sendResponse({ ok: true });
            break;
          case "setBorder":
            setBorder(msg.on, msg.label);
            sendResponse({ ok: true });
            break;
          case "click":
            sendResponse({ ok: true, result: performClick(msg.index) });
            break;
          case "type":
            sendResponse({ ok: true, result: await performType(msg.index, msg.text, msg.submit) });
            break;
          case "scroll":
            sendResponse({ ok: true, result: performScroll(msg.direction, msg.amount) });
            break;
          case "extract":
            sendResponse({ ok: true, result: getPageText(msg.goal) });
            break;
          default:
            sendResponse({ ok: false, error: "tipo messaggio sconosciuto: " + msg.type });
        }
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true; // risposta asincrona
  });
})();
