// AgroSense Agricultural Assistant — chat panel (UI only; all logic is in assistant.js).
import { createAssistant } from "./assistant.js";

const UI = {
  tet: { title: "Asistente AgroSense", open: "Loke asistente", close: "Taka", clear: "Hamoos konversa", placeholder: "Hakerek pergunta...", send: "Haruka", typing: "Hakerek hela...", err: "Iha problema. Koko fali.", confirm_clear: "Hamoos konversa hotu?", you: "Ita", bot: "Asistente" },
  en: { title: "AgroSense Assistant", open: "Open assistant", close: "Close", clear: "Clear conversation", placeholder: "Type a question...", send: "Send", typing: "Typing...", err: "Something went wrong. Please try again.", confirm_clear: "Clear the whole conversation?", you: "You", bot: "Assistant" }
};
const MAX_HISTORY = 60;
let root = null, state = null;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const svg = (paths, size = 22) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "2");
  s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
  s.innerHTML = paths; return s;
};
const ICON_CHAT = '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>';
const ICON_X = '<path d="M6 6l12 12M18 6L6 18"/>';
const ICON_SEND = '<path d="M4 12l16-8-6 16-2-7z"/>';
const ICON_TRASH = '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>';
const time = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

export function mountChat(ctx) {
  if (root && state && state.uid === ctx.uid) { refreshLabels(); return; }
  unmountChat();
  const key = "as-chat-" + ctx.uid; // history belongs to this user only
  const bot = createAssistant({
    appLang: () => ctx.appLang(), ref: ctx.ref, profile: ctx.profile,
    list: ctx.list, add: ctx.add, forecast: ctx.forecast, onChange: ctx.onChange
  });
  state = { uid: ctx.uid, key, bot, ctx, busy: false, lastLang: null, history: load(key) };

  root = el("div", "chat-root");
  const fab = el("button", "chat-fab"); fab.type = "button"; fab.append(svg(ICON_CHAT, 26));
  const panel = el("section", "chat-panel"); panel.hidden = true;
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "false");

  const head = el("header", "chat-head");
  const title = el("h2", "chat-title");
  const btnClear = el("button", "chat-icon"); btnClear.type = "button"; btnClear.append(svg(ICON_TRASH, 20));
  const btnClose = el("button", "chat-icon"); btnClose.type = "button"; btnClose.append(svg(ICON_X, 22));
  const tools = el("div", "chat-tools"); tools.append(btnClear, btnClose);
  head.append(title, tools);

  const log = el("div", "chat-log"); log.setAttribute("role", "log"); log.setAttribute("aria-live", "polite");
  const form = el("form", "chat-form");
  const input = el("input"); input.type = "text"; input.maxLength = 300; input.autocomplete = "off"; input.id = "chatInput";
  const lbl = el("label", "sr-only"); lbl.htmlFor = "chatInput";
  const send = el("button", "chat-send"); send.type = "submit"; send.append(svg(ICON_SEND, 20));
  form.append(lbl, input, send);
  panel.append(head, log, form);
  root.append(panel, fab);
  document.body.append(root);
  Object.assign(state, { fab, panel, title, btnClear, btnClose, log, input, lbl, send });
  refreshLabels();

  fab.addEventListener("click", () => toggle(true));
  btnClose.addEventListener("click", () => toggle(false));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });
  btnClear.addEventListener("click", () => {
    if (!confirm(L().confirm_clear)) return;
    state.history = []; save(); bot.reset(); renderAll(true);
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); const v = input.value.trim(); if (v) { input.value = ""; ask(v, v); } else input.focus(); });
}

export const openChat = () => { if (state) toggle(true); };
export const refreshChat = () => { if (state) { refreshLabels(); state.lastLang = null; } };
export function unmountChat() { document.body.classList.remove("chat-open"); if (root) root.remove(); root = null; state = null; }

const L = () => UI[state && state.ctx.appLang() === "en" ? "en" : "tet"];
function refreshLabels() {
  const l = L();
  state.title.textContent = l.title;
  state.fab.setAttribute("aria-label", l.open); state.fab.title = l.open;
  state.panel.setAttribute("aria-label", l.title);
  state.btnClear.setAttribute("aria-label", l.clear); state.btnClear.title = l.clear;
  state.btnClose.setAttribute("aria-label", l.close); state.btnClose.title = l.close;
  state.input.placeholder = l.placeholder; state.lbl.textContent = l.placeholder;
  state.send.setAttribute("aria-label", l.send);
}

function toggle(open) {
  state.panel.hidden = !open;
  state.fab.hidden = open;
  document.body.classList.toggle("chat-open", open);
  if (open) { renderAll(); state.input.focus(); } else state.fab.focus();
}

function load(key) { try { const a = JSON.parse(localStorage.getItem(key)); return Array.isArray(a) ? a : []; } catch { return []; } }
function save() { try { localStorage.setItem(state.key, JSON.stringify(state.history.slice(-MAX_HISTORY))); } catch {} }

function renderAll(forceWelcome) {
  const { log, history, bot } = state;
  log.replaceChildren();
  if (!history.length || forceWelcome) {
    const lang = state.ctx.appLang();
    log.append(bubble({ who: "bot", text: bot.welcome(lang).text, at: new Date().toISOString() }));
    log.append(chips(bot.welcome(lang).chips));
  }
  history.forEach((m, i) => {
    log.append(bubble(m));
    if (m.who === "bot" && i === history.length - 1 && m.chips && m.chips.length) log.append(chips(m.chips));
  });
  log.scrollTop = log.scrollHeight;
}

function bubble(m) {
  const row = el("div", "msg " + (m.who === "me" ? "me" : "bot"));
  const b = el("div", "bubble");
  b.append(el("span", "sr-only", (m.who === "me" ? L().you : L().bot) + ": "));
  const p = el("p"); p.textContent = m.text; b.append(p); // text only, never HTML
  b.append(el("time", "when", time(m.at)));
  row.append(b);
  return row;
}

function chips(list) {
  const box = el("div", "chips");
  (list || []).forEach((c) => {
    const btn = el("button", "chip" + (c.href || c.askAI ? " go" : ""), c.label); btn.type = "button";
    btn.addEventListener("click", () => {
      if (state.busy) return;
      if (c.askAI) { toggle(false); state.ctx.askAI(c.askAI); return; }
      if (c.href) { location.hash = c.href; if (window.innerWidth < 700) toggle(false); return; }
      box.remove();
      ask(c.payload || c.send, c.label);
    });
    box.append(btn);
  });
  return box;
}

async function ask(input, shownText) {
  if (state.busy) return;
  const mineNow = state;
  state.busy = true; state.send.disabled = true;
  const { log, history, bot } = state;
  log.querySelectorAll(".chips").forEach((c) => c.remove());
  const mine = { who: "me", text: String(shownText).slice(0, 300), at: new Date().toISOString() };
  history.push(mine); log.append(bubble(mine));
  const typing = el("div", "msg bot typing"); const tb = el("div", "bubble");
  tb.append(el("span", "dots"), el("span", "sr-only", L().typing)); typing.append(tb); log.append(typing);
  log.scrollTop = log.scrollHeight;
  let r;
  try {
    [r] = await Promise.all([bot.handle(input, state.lastLang), new Promise((res) => setTimeout(res, 350))]);
  } catch {
    r = { text: L().err, chips: [] };
  }
  if (state !== mineNow) return; // logged out or changed account while waiting
  typing.remove();
  if (r.lang) state.lastLang = r.lang;
  const msg = { who: "bot", text: r.text, chips: (r.chips || []).map((c) => ({ label: c.label, send: c.send, payload: c.payload, href: c.href, askAI: c.askAI })), at: new Date().toISOString() };
  history.push(msg); save();
  log.append(bubble(msg));
  if (msg.chips.length) log.append(chips(msg.chips));
  log.scrollTop = log.scrollHeight;
  state.busy = false; state.send.disabled = false;
  state.input.focus();
}
