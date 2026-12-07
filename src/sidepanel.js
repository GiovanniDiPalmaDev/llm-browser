const log = document.getElementById("log");
const dot = document.getElementById("dot");
const connText = document.getElementById("connText");
const tabText = document.getElementById("tabText");
const promptEl = document.getElementById("prompt");

document.getElementById("settingsBtn").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.getElementById("reconnectBtn").addEventListener("click", () =>
  chrome.runtime.sendMessage({ channel: "control", type: "reconnect" })
);

function esc(s) {
  return (s || "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}
function clearEmpty() {
  const e = log.querySelector(".empty");
  if (e) e.remove();
}
function add(kind, html) {
  clearEmpty();
  const d = document.createElement("div");
  d.className = "msg " + kind;
  d.innerHTML = html;
  log.appendChild(d);
  while (log.children.length > 60) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}
function setConn(connected) {
  dot.classList.toggle("off", !connected);
  connText.textContent = connected ? "Connesso al bridge" : "In attesa del bridge…";
}

chrome.runtime.sendMessage({ channel: "control", type: "getStatus" }).then((r) => {
  setConn(!!r?.connected);
  if (r?.name) connText.textContent += " · " + r.name;
}).catch(() => {});

function showConfirm(id, detail) {
  promptEl.innerHTML = "";
  promptEl.classList.remove("hidden");
  const q = document.createElement("div");
  q.className = "q";
  q.innerHTML = `⚠️ Confermi questa azione?<br><span style="font-weight:400">${esc(detail)}</span>`;
  const actions = document.createElement("div");
  actions.className = "actions";
  const yes = document.createElement("button");
  yes.className = "btn approve"; yes.textContent = "Conferma";
  const no = document.createElement("button");
  no.className = "btn deny"; no.textContent = "Rifiuta";
  const done = (v) => {
    chrome.runtime.sendMessage({ channel: "control", type: "respond", id, value: v });
    promptEl.classList.add("hidden");
  };
  yes.onclick = () => done(true);
  no.onclick = () => done(false);
  actions.append(yes, no);
  promptEl.append(q, actions);
}

chrome.runtime.onMessage.addListener((m) => {
  if (m.channel !== "panel") return;
  switch (m.type) {
    case "status": setConn(!!m.connected); break;
    case "tab":
      tabText.textContent = m.title ? `${m.title} — ${m.url || ""}` : (m.url || "");
      break;
    case "log": add("log", esc(m.text)); break;
    case "error": add("err", esc(m.text)); break;
    case "confirm": showConfirm(m.id, m.detail); break;
  }
});
