// "Ask AI" screen: a conversation. Answers appear while the AI writes; steps can be ticked off;
// suggested questions come from the farmer's own crops, the weather and the last answer.
import { t, getLang } from "./i18n.js";
import { getForecast } from "./weather.js";
import { parseDate, isoToday } from "./agents.js";
import { aiState, aiReady, joinAI, askAI, rateAnswer, tickStep, eraseAI, sync, shrinkPhoto, findGuides, hear } from "./ai.js";
import { loadRadar } from "./radar.js";
import { canRecord, record } from "./voice.js";

let photo = null, draft = "", waitingText = "", ctx = null, facts = null;
let talk = null, thread = null, starters = null, after = null, send = null;
const pictures = new Map(); // photos sent since the app was opened, only to show them in the conversation
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* Ask this as soon as the screen opens (from the garden, the plan button or the quick assistant) */
export const askNow = (text) => { waitingText = String(text || "").slice(0, 2000); };

/* What the AI is told about this farm: growing crops and the forecast from today on. No name, no phone number. */
async function farmFacts() {
  const [plantings, w, radar] = await Promise.all([ctx.list("plantings"), getForecast(ctx.municipality()),
    Promise.race([loadRadar(ctx.ref), new Promise((done) => setTimeout(done, 1500))])]);
  const p = radar && radar.places[ctx.municipality().id];
  const now = parseDate(isoToday()).getTime();
  const find = (id) => ctx.ref.crops.find((x) => x.id === id) || { en: id, tet: id };
  const growing = plantings.filter((p) => p.status !== "done" && p.crop !== "seluk").slice(0, 12).map((p) => ({ ...find(p.crop),
    days: Math.max(0, Math.round((now - parseDate(p.dataKuda).getTime()) / 86400000)), area: Number(p.area) || 0 }));
  const forecast = !w ? [] : w.daily.time.map((day, i) => ({
    day, rain: w.daily.precipitation_sum[i], low: w.daily.temperature_2m_min[i], high: w.daily.temperature_2m_max[i]
  })).filter((d) => d.day >= isoToday() && [d.rain, d.low, d.high].every((n) => typeof n === "number"));
  return { growing, forecast, // both crop names, so the AI uses the right Tetun word
    send: { crops: growing.map((c) => ({ crop: `${c.en} (${c.tet})`, days: c.days, area: c.area })), forecast,
      season: p && p.normal ? { rain: p.rain, normal: p.normal, until: p.until } : null } };
}
const cropName = (c) => (getLang() === "en" ? c.en : c.tet);

export function askView(context) {
  ctx = context;
  const { h } = ctx;
  facts = farmFacts(); // loaded now, so nothing has to load when the farmer presses send
  facts.catch(() => {});
  const sees = h("p", { class: "sees", hidden: true });
  thread = h("div"); after = h("div", { class: "after" });
  talk = h("section", { class: "talk" }, thread, aiReady() ? composer() : consentCard());
  ctx.setView(h("h2", null, t("ask_title")), aiReady() ? sees : h("p", { class: "muted lead" }, t("ask_lead")), talk, after);
  facts.then((f) => {
    const rain = f.forecast[0] && f.forecast[0].day === isoToday() ? t("rain_today", { n: Math.round(f.forecast[0].rain) }) : null;
    const items = [...f.growing.slice(0, 4).map((c) => `${cropName(c)} · ${t("day_n", { age: c.days })}`), rain].filter(Boolean);
    sees.replaceChildren(t("ai_sees"), ...items.map((x) => h("b", null, x)));
    sees.hidden = !items.length;
    drawStarters(f);
  }).catch(() => {});
  drawAnswers();
  sync();
  if (waitingText && aiReady()) { const text = waitingText; waitingText = ""; send(text, null); }
}

/* What is saved, why, who sees it and how to delete it. Also shown when making an account and in "My account". */
export const privacyNote = (h) => h("details", { class: "guide privacy" }, h("summary", null, t("privacy")),
  h("ul", { class: "plain" }, ["priv_1", "priv_2", "priv_3", "priv_4", "priv_5"].map((k) => h("li", null, t(k)))));

function consentCard() {
  const { h } = ctx;
  const err = h("p", { class: "err", role: "alert", hidden: true });
  const form = h("form", { class: "card" },
    h("h3", null, t("ai_start")),
    h("ul", { class: "plain" }, ["ai_c1", "ai_c2", "ai_c3"].map((k) => h("li", null, t(k)))),
    h("p", { class: "note warn" }, t("ai_warn")), privacyNote(h),
    h("label", { class: "check" }, h("input", { type: "checkbox", required: true }), t("ai_consent")),
    err, h("button", { class: "primary full", type: "submit" }, t("ai_go")));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await joinAI(ctx.aiProfile()); askView(ctx); }
    catch { err.textContent = t("full"); err.hidden = false; }
  });
  return form;
}

function composer() {
  const { h, icon } = ctx;
  const err = h("p", { class: "err", role: "alert", hidden: true });
  const fail = (k) => { err.textContent = t(k); err.hidden = false; };
  const box = h("textarea", { rows: "1", maxlength: "2000", placeholder: t("chat_ph"), "aria-label": t("ask_label") });
  box.value = draft;
  box.addEventListener("input", () => { draft = box.value; err.hidden = true; });
  const preview = h("div", { class: "preview" });
  const drawPhoto = () => preview.replaceChildren(...(photo ? [h("img", { src: photo, alt: t("photo") }),
    h("button", { class: "ghost", type: "button", onclick: () => { photo = null; drawPhoto(); } }, t("photo_remove"))] : []));
  const file = h("input", { type: "file", accept: "image/*", class: "sr-only", id: "askPhoto" });
  file.addEventListener("change", async () => {
    err.hidden = true;
    if (!file.files[0]) return;
    try { photo = await shrinkPhoto(file.files[0]); } catch { photo = null; fail("bad_photo"); }
    file.value = ""; drawPhoto(); box.focus();
  });
  let busy = false;
  send = async (text, pic) => {
    if (busy) return false;
    busy = true;
    try {
      const f = await facts.catch(() => null);
      const id = await askAI(text, pic, { ...(f ? f.send : { crops: [], forecast: [] }), lang: getLang() });
      if (pic) { pictures.set(id, pic); drawAnswers(); }
      showQuestion();
      return true;
    } catch { fail("full"); return false; } finally { busy = false; }
  };
  let taking = null, wait = false; // voice: tap to start, tap to stop, then check the words and send
  const mic = h("button", { type: "button", class: "mic", "aria-label": t("voice"), title: t("voice"), hidden: !canRecord() }, icon("mic", 24));
  const micLook = (on) => { mic.classList.toggle("on", on); mic.replaceChildren(icon(on ? "stop" : "mic", 24)); mic.setAttribute("aria-label", t(on ? "voice_stop" : "voice")); box.placeholder = t(on ? "voice_on" : "chat_ph"); };
  const finish = async () => {
    if (!taking || wait) return;
    const now = taking; taking = null; wait = true; mic.disabled = true; micLook(false); box.placeholder = t("voice_wait");
    try {
      const words = await hear(await now.stop());
      box.value = draft = [box.value.trim(), words].filter(Boolean).join(" ").slice(0, 2000); box.focus();
    } catch (e) { fail(e.code === "many" ? "ai_limit" : e.code === "signal" ? "voice_signal" : "voice_none"); }
    finally { wait = false; mic.disabled = false; box.placeholder = t("chat_ph"); }
  };
  mic.addEventListener("click", async () => {
    err.hidden = true;
    if (taking) return finish();
    if (wait) return;
    wait = true;
    try { taking = await record(finish); micLook(true); } catch { fail("voice_mic"); } finally { wait = false; }
    const leave = () => { if (taking && !mic.isConnected) { taking.cancel(); taking = null; } if (!mic.isConnected) removeEventListener("hashchange", late); };
    const late = () => setTimeout(leave, 300); // the farmer opened another screen: stop the microphone
    addEventListener("hashchange", late);
  });
  const form = h("form", { class: "bar" }, file,
    h("label", { class: "btn", for: "askPhoto", title: t("photo") }, icon("camera", 24), h("span", { class: "sr-only" }, t("photo"))), mic, box,
    h("button", { class: "primary", type: "submit", "aria-label": t("ask_send"), title: t("ask_send") }, icon("up", 24)));
  box.addEventListener("keydown", (e) => { // Enter sends on a computer; on a phone it makes a new line
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    const text = box.value.trim(), pic = photo;
    if (!text && !pic) return fail("ask_empty");
    if (await send(text, pic)) { photo = null; box.value = draft = ""; drawPhoto(); }
  });
  drawPhoto();
  starters = h("div", { class: "starters" });
  return h("div", { class: "composer" }, starters, err, preview, form, h("p", { class: "ai-warn" }, t("ai_warn")));
}

/* Suggested questions: first what the AI proposed after the last answer, then ideas from the crops and the weather. */
function drawStarters(f) {
  if (!starters || !starters.isConnected) return;
  const { h } = ctx, s = aiState(), last = s.questions[0];
  const list = [...((last && s.next[last.id]) || [])];
  if (!list.length && f) {
    if (f.forecast.some((d) => d.rain >= 20)) list.push(t("s_rain"));
    f.growing.slice(0, 2).forEach((c, i) => list.push(t(i ? "s_harvest" : "s_care", { crop: cropName(c) })));
    list.push(t("s_compost"));
  }
  const chip = (label, text, cls) => h("button", { type: "button", class: cls, onclick: () => send(text, null) }, label);
  starters.replaceChildren(chip(t("plan_title"), t("plan_q"), "plan"), ...list.map((q) => chip(q, q, null)));
}

function guideCard(g) {
  const { h } = ctx;
  return h("details", { class: "guide" }, h("summary", null, g.title), h("p", { class: "answer" }, g.body),
    g.checked_by ? h("p", { class: "note good" }, `✓ ${t("checked_by")} ${g.checked_by}`) : h("p", { class: "note warn" }, t("guide_draft")));
}

/* ---------- live writing: text comes in lumps, this shows it at a calm, even speed ---------- */
let typing = null; // { id, shown, timer, place }
// The new question goes to the top of the screen, so the answer can be read from its first word
const showQuestion = () => { const x = thread.querySelector(".turn.new"); if (x) x.scrollIntoView({ block: "start", behavior: calm.matches ? "instant" : "smooth" }); };
const textOf = (q) => q.answer || q.live || "";
function type() {
  const q = typing && aiState().questions.find((x) => x.id === typing.id);
  if (!q) { if (typing) clearInterval(typing.timer); typing = null; return; }
  const full = textOf(q);
  typing.shown = calm.matches ? full.length : Math.min(full.length, typing.shown + Math.max(2, Math.ceil((full.length - typing.shown) / 14)));
  if (q.answer && typing.shown >= full.length) { clearInterval(typing.timer); typing = null; drawAnswers(); }
  else if (typing.place) typing.place.replaceChildren(...answerParts(q, full.slice(0, typing.shown)));
}

/* Lines that start with a number become steps the farmer can tick off. Officers' answers work the same way. */
function answerParts(q, text) {
  const { h } = ctx, parts = [], done = new Set(aiState().ticks[q.id]);
  let list = null, n = 0;
  for (const line of text.split("\n").map((x) => x.trim()).filter(Boolean)) {
    const step = line.match(/^\d+[.)]\s+(.*)/);
    if (step) {
      const i = n++;
      if (!list) parts.push(list = h("ul", { class: "steps" }));
      list.append(h("li", null, h("label", null,
        h("input", { type: "checkbox", checked: done.has(i), onchange: (e) => tickStep(q.id, i, e.target.checked) }), h("span", null, step[1]))));
    } else { list = null; parts.push(h("p", { class: "answer" }, line)); }
  }
  return parts;
}

function turn(q, isNew) {
  const { h, icon } = ctx;
  const pic = pictures.get(q.id);
  const said = h("div", { class: "said" }, pic ? h("img", { src: pic, alt: t("photo") }) : q.has_photo ? icon("camera", 20) : null, q.text || (pic ? null : " " + t("photo")));
  const card = h("article", { class: "card" });
  if (!typing && q.live && !q.answer) typing = { id: q.id, shown: 0, timer: setInterval(type, 32) };
  if (typing && typing.id === q.id) {
    const place = typing.place = h("div", { class: "writing" }, answerParts(q, textOf(q).slice(0, typing.shown)));
    card.append(place);
  } else if (q.answer) {
    card.append(...answerParts(q, q.answer));
    if (q.status === "checked") card.append(h("p", { class: "note good" }, `✓ ${t(q.corrected ? "corrected_by" : "checked_by")} ${q.reviewer}`));
    else card.append(h("p", { class: "note warn" }, t(q.certainty === "low" ? "ai_unsure" : "ai_unchecked")));
    card.append(q.helped == null
      ? h("div", { class: "row rate" }, h("span", null, t("helped_q")),
        h("button", { class: "ghost", type: "button", onclick: () => rateAnswer(q, true) }, t("helped_yes")),
        h("button", { class: "ghost", type: "button", onclick: () => rateAnswer(q, false) }, t("helped_no")))
      : h("p", { class: "small muted" }, t("thanks")));
  } else if (q.status === "failed") card.append(h("p", { class: "note bad" }, t("ask_failed")));
  else {
    const online = ["ready", "no-ai", "unknown"].includes(aiState().server);
    if (q.status !== "waiting" && online) card.append(h("p", { class: "reading", role: "status" }, h("span", { class: "dots", "aria-hidden": "true" }), t("ai_reading")));
    else card.append(h("p", { class: "note" }, t(q.status === "waiting" ? "wait_officer" : "wait_signal")), ...findGuides(q.text).map(guideCard));
  }
  return h("div", { class: "turn" + (isNew ? " new" : "") }, said, card);
}

/* Redraws only the conversation and the guides, so a half-written question is never lost. */
export function drawAnswers() {
  if (!thread || !thread.isConnected) return;
  const { h } = ctx, s = aiState();
  const opened = new Set([...document.querySelectorAll("#view details[open] > summary")].map((x) => x.dataset.key || x.textContent));
  const erase = async () => {
    if (!confirm(t("ai_erase_q"))) return;
    try { await eraseAI(); pictures.clear(); askView(ctx); } catch { alert(t("ai_erase_err")); }
  };
  const [newest, ...older] = aiReady() ? s.questions : [];
  thread.replaceChildren(...[
    s.server === "none" ? h("p", { class: "note warn", role: "status" }, t("ai_none")) : null,
    s.server === "no-ai" ? h("p", { class: "note warn", role: "status" }, t("ai_off")) : null,
    older.length ? h("details", { class: "older" }, h("summary", { "data-key": "older" }, t("older", { n: older.length })), older.map((q) => turn(q)).reverse()) : null,
    newest ? turn(newest, true) : aiReady() ? h("p", { class: "muted lead" }, t("ask_lead")) : null
  ].filter(Boolean));
  after.replaceChildren(...[
    s.library.length ? h("h3", { class: "section" }, t("guides")) : null,
    s.library.length ? h("div", { class: "card paper" }, s.library.map(guideCard)) : null,
    aiReady() ? h("div", { class: "card paper" }, privacyNote(h)) : null,
    aiReady() ? h("button", { class: "danger", type: "button", onclick: erase }, t("ai_erase")) : null
  ].filter(Boolean));
  document.querySelectorAll("#view details > summary").forEach((x) => { if (opened.has(x.dataset.key || x.textContent)) x.parentElement.open = true; });
  if (facts) facts.then(drawStarters).catch(() => drawStarters(null));
}

/* Home screen card: newest answer, or an invitation to ask. */
export function aiHomeCard(h) {
  const q = aiState().questions.find((x) => x.answer);
  return h("a", { href: "#ask", class: "card link w3 ai-card" },
    h("div", { class: "card-head" }, h("h3", null, t("nav_ask")), h("span", { class: "more" }, t(q ? "ai_open" : "ai_try"))),
    q ? h("p", { class: "clip" }, h("strong", null, q.text || t("photo")), " ", q.answer) : h("p", null, t("ask_lead")));
}
