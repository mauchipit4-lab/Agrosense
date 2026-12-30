import { t, getLang, setLang } from "./i18n.js";
import { getStore } from "./store.js";
import { API_URL } from "./config.js";
import { getForecast, cachedWeather } from "./weather.js";
import { mountChat, unmountChat, openChat, refreshChat } from "./chat.js";
import { mountFarm } from "./farm3d.js";
import { mountMap, shadeOf } from "./map3d.js";
import { loadRadar, mapData } from "./radar.js";
import { openAI, aiReady, eraseAI, closeAI, unsentQuestions } from "./ai.js";
import { askView, drawAnswers, askNow, aiHomeCard, privacyNote } from "./ask.js";
import { reminders, economics, weatherAdvice, dayAdvice, HATES_WATER, harvestEstimate, fmtDate, isoToday, parseDate } from "./agents.js";

const $ = (id) => document.getElementById(id);
let S, user, profile, REF;

/* ---------- tiny DOM helper (text is always set as text, never HTML) ---------- */
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}
const fmtMoney = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (n) => fmtMoney.format(Number(n) || 0);
const ICONS = {
  ask: '<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.7-4.4A7.5 7.5 0 1 1 20 11.5z"/><path d="M9.5 14.5c0-4 2-6 6-6 0 4-2 6-6 6z"/><path d="M9 15l3.5-3.5"/>',
  chat: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  farm: '<path d="M12 21V11"/><path d="M12 13C7 13 4 10 4 5c5 0 8 3 8 8z"/><path d="M12 11c0-5 3-8 8-8 0 5-3 8-8 8z"/><path d="M3 21h18"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
  weather: '<path d="M7 18a4 4 0 1 1 .5-8A6 6 0 0 1 19 11a3.5 3.5 0 0 1-.5 7z"/><path d="M9 21l1-2M13 21l1-2"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  scale: '<path d="M12 3v18M5 7h14M7 7l-3 7h6zM17 7l-3 7h6z"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  sprout: '<path d="M12 20v-8"/><path d="M12 12C8 12 6 9 6 6c4 0 6 3 6 6z"/><path d="M12 10c0-3 2-6 6-6 0 3-2 6-6 6z"/>',
  basket: '<path d="M4 9h16l-2 11H6z"/><path d="M9 9l3-5 3 5"/>'
};
function icon(name, size = 22) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.8");
  s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name] || "";
  return s;
}
const empty = (text, ic = "sprout") => h("div", { class: "empty" }, icon(ic, 32), h("p", null, text));
const cropOf = (id) => {
  const c = REF.crops.find((x) => x.id === id) || { id, tet: id, en: id, loron: null };
  return { ...c, label: getLang() === "en" ? c.en : c.tet };
};
const catLabel = (id) => { const c = REF.expenseCategories.find((x) => x.id === id); return c ? (getLang() === "en" ? c.en : c.tet) : id; };
const munName = (id) => (REF.municipalities.find((m) => m.id === id) || { naran: id || "?" }).naran;
const options = (list, label, sel) => list.map((x) => h("option", { value: x.id, selected: x.id === sel }, label(x)));

/* ---------- shell ---------- */
function chrome() {
  $("tagline").textContent = t("tagline");
  document.querySelectorAll("#lang button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === getLang())));
  $("btnChat").setAttribute("aria-label", t("quick")); $("btnChat").title = t("quick");
  $("btnAccount").setAttribute("aria-label", t("account")); $("btnAccount").title = t("account");
  document.documentElement.lang = getLang() === "en" ? "en" : "tet";
  $("exampleBadge").hidden = !(profile && profile.example);
  $("exampleBadge").textContent = t("example_badge");
  const msgs = [];
  const waiting = S && profile ? S.unsent() : 0;
  if (!navigator.onLine) msgs.push(t(profile ? "offline" : "e_signal"));
  if (waiting && !navigator.onLine) msgs.push(t("unsent", { n: waiting }));
  $("banner").textContent = msgs.join(" ");
  $("banner").hidden = !msgs.length;
}
function setView(...kids) { $("view").replaceChildren(...kids.flat().filter((k) => k != null && k !== false)); window.scrollTo(0, 0); }
function loading() { $("view").replaceChildren(h("p", { class: "muted center pad" }, t("loading"))); }

function nav() {
  const items = [["home", "nav_home"], ["farm", "nav_farm"], ["ask", "nav_ask"], ["money", "nav_money"], ["weather", "nav_weather"]];
  let cur = (location.hash || "#home").slice(1);
  if (cur === "radar") cur = "weather";
  if (cur !== "account" && !items.some(([id]) => id === cur)) cur = "home";
  $("nav").replaceChildren(...items.map(([id, k]) => h("a", { href: "#" + id, class: id === cur ? "on" : null, "aria-current": id === cur ? "page" : null }, icon(id), h("span", null, t(k)))));
  $("nav").hidden = false;
}

/* ---------- dialog forms ---------- */
function openForm(title, fields, onSave) {
  const f = $("dlgForm");
  const err = h("p", { class: "err", hidden: true });
  f.replaceChildren(
    h("h3", null, title), ...fields, err,
    h("div", { class: "row" },
      h("button", { class: "primary", type: "submit" }, t("save")),
      h("button", { class: "ghost", type: "button", onclick: () => $("dlg").close() }, t("cancel")))
  );
  f.onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f).entries());
    try { await onSave(data); $("dlg").close(); route(); }
    catch { err.textContent = t("save_err"); err.hidden = false; }
  };
  $("dlg").showModal();
}
const field = (label, input) => h("label", null, label, input);

/* ---------- screens ---------- */
function greeting() {
  const hr = new Date().getHours();
  const g = hr < 12 ? t("g_morning") : hr < 18 ? t("g_afternoon") : t("g_evening");
  const first = String((profile && (profile.example ? t("friend") : profile.naran)) || "").trim().split(/\s+/)[0];
  return `${g}, ${first || t("friend")}!`;
}
function moneyCards(eco, hasRecords) {
  if (!hasRecords) return h("div", { class: "card" }, empty(t("no_money"), "money"));
  return h("div", { class: "stats three" },
    stat(money(Math.abs(eco.profit)), eco.profit >= 0 ? t("profit") : t("loss"), eco.profit >= 0 ? "pos" : "neg"),
    stat(money(eco.earned), t("earned")), stat(money(eco.spent), t("spent")));
}
function moneyTile(eco, hasRecords) {
  const top = Math.max(eco.earned, eco.spent, 1);
  const line = (label, v, cls) => [h("span", { class: "muted" }, label), h("div", { class: "meter " + cls }, h("i", { style: `width:${v / top * 100}%` })), h("b", null, money(v))];
  return h("a", { href: "#money", class: "card link w3" }, h("h3", null, t("money_summary")),
    ...(hasRecords ? [h("p", { class: "sum " + (eco.profit >= 0 ? "pos" : "neg") }, (eco.profit < 0 ? "−" : "") + money(Math.abs(eco.profit))),
      h("p", { class: "muted" }, eco.profit >= 0 ? t("profit") : t("loss")),
      h("div", { class: "flow" }, line(t("earned"), eco.earned, ""), line(t("spent"), eco.spent, "out"))]
      : [h("p", { class: "muted" }, t("no_money"))]));
}
/* Growing crops with their age, share of the way to harvest, and days left */
function growing(plantings) {
  const now = parseDate(isoToday()).getTime();
  return plantings.filter((p) => p.status !== "done").map((p) => {
    const c = cropOf(p.crop), age = Math.max(0, Math.round((now - parseDate(p.dataKuda).getTime()) / 86400000));
    return { id: p.crop, label: c.label, age, total: c.loron, left: c.loron ? c.loron - age : null, share: c.loron ? Math.min(1, age / c.loron) : Math.min(1, .3 + age / 900) };
  }).sort((a, b) => (a.left ?? 1e9) - (b.left ?? 1e9));
}
const leftText = (c) => (c.left == null ? t("day_n", { age: c.age }) : c.left > 0 ? t("days_left", { n: c.left }) : t("ready"));
function cropsTile(crops) {
  return h("section", { class: "card w6" }, h("div", { class: "card-head" }, h("h3", null, t("growing_now")), h("a", { class: "more", href: "#farm" }, t("nav_farm"))),
    crops.length ? h("div", { class: "crops" }, crops.slice(0, 6).map((c) => h("div", { class: "crop" + (c.left != null && c.left <= 0 ? " ready" : "") },
      h("b", null, c.left == null ? c.age : Math.max(0, c.left)), h("strong", null, c.label),
      h("span", null, c.left == null ? t("day_n", { age: "" }).trim() : c.left > 0 ? t("days_left", { n: "" }).trim() : t("ready")),
      c.total ? h("div", { class: "meter", role: "img", "aria-label": t("day_of", { age: c.age, total: c.total }) }, h("i", { style: `width:${c.share * 100}%` })) : null)))
      : empty(t("r_first")));
}
/* Opens Ask AI and sends the question at once */
function goAsk(text) { askNow(text); if (location.hash === "#ask") route(); else location.hash = "#ask"; }
/* Tapping a crop in the 3D garden: the camera moves closer and its facts open */
function openCrop(box, crops, i) {
  const old = box.querySelector(".sheet"), c = crops[i];
  if (old) old.remove();
  box.classList.toggle("near", !!c);
  if (box.scene) box.scene.focus(c ? i : null);
  if (!c) return;
  const close = () => { openCrop(box, crops, -1); if (c.pin.isConnected) c.pin.focus({ preventScroll: true }); };
  const x = h("button", { class: "round", type: "button", "aria-label": t("close"), onclick: close }, "✕");
  box.append(h("section", { class: "sheet", "aria-label": c.label, onkeydown: (e) => { if (e.key === "Escape") close(); } },
    h("div", { class: "card-head" }, h("h3", null, c.label), x),
    h("p", null, leftText(c), c.total ? h("span", { class: "muted" }, " · " + t("day_of", { age: c.age, total: c.total })) : null),
    c.total ? h("div", { class: "meter", "aria-hidden": "true" }, h("i", { style: `width:${c.share * 100}%` })) : null,
    h("div", { class: "acts" }, h("button", { class: "primary", type: "button", onclick: () => goAsk(t("s_care", { crop: c.label })) }, t("ask_about", { crop: c.label })))));
  x.focus({ preventScroll: true });
}
function hero(cls, copy, beds, rain, onTap, dry = 0) {
  const hr = new Date().getHours(), box = h("section", { class: "hero " + cls, "aria-label": t("farm3d") }, h("div", { class: "hero-copy" }, copy), beds.map((b) => b.label));
  let ok = false;
  try { ok = box.scene = mountFarm(box, { beds, rain, dry, onTap, night: hr < 6 || hr >= 19 }); } catch (e) { console.error(e); box.querySelectorAll("canvas").forEach((c) => c.remove()); }
  if (!ok) box.classList.add("flat"); // old phones without 3D still get the text and crops
  return box;
}
function weekTile(w) {
  const card = h("a", { href: "#weather", class: "card link w3" }, h("div", { class: "card-head" }, h("h3", null, t("weather_preview")), h("span", { class: "more" }, t("see_weather"))));
  if (!w) { card.append(h("p", { class: "muted" }, t("no_weather"))); return card; }
  const d = w.daily, top = Math.max(20, ...d.precipitation_sum.map((x) => x || 0));
  card.append(h("div", { class: "week" }, d.time.map((day, i) => h("div", { class: day === isoToday() ? "now" : null },
    h("b", null, Math.round(d.precipitation_sum[i] || 0)), h("div", { class: "col", "aria-hidden": "true" }, h("i", { style: `height:${(d.precipitation_sum[i] || 0) / top * 100}%` })),
    h("span", null, dayName(day)), h("span", null, `${Math.round(d.temperature_2m_max[i])}°`)))), h("p", { class: "small muted" }, `${t("rain")} (mm) · ${t("temp")} (°C)`));
  return card;
}
function dayName(iso) { const [y, m, dd] = iso.split("-").map(Number); return t("days_short").split(",")[new Date(y, m - 1, dd).getDay()]; }
function recentActivity(plantings, recs) {
  const items = [];
  for (const p of plantings) {
    items.push({ d: p.dataKuda, text: t("act_planted", { crop: cropOf(p.crop).label }), ic: "sprout" });
    if (p.status === "done" && p.dataKoiler) items.push({ d: p.dataKoiler, text: t("act_harvest", { crop: cropOf(p.crop).label }) + (p.kg ? ` · ${p.kg} kg` : ""), ic: "basket" });
  }
  for (const m of recs) items.push({ d: m.data, text: m.tipu === "gastu" ? t("act_spent", { cat: catLabel(m.kategoria) }) : t("act_sold", { crop: cropOf(m.crop).label }), amt: m, ic: "money" });
  items.sort((a, b) => String(b.d).localeCompare(String(a.d)));
  const box = h("section", { class: "card w6" }, h("h3", null, t("recent")));
  if (!items.length) { box.append(empty(t("no_recent"))); return box; }
  box.append(h("ul", { class: "list" }, items.slice(0, 5).map((x) => h("li", { class: "item" },
    h("span", { class: "ic" }, icon(x.ic, 20)),
    h("div", { class: "grow" }, h("div", null, x.text), h("div", { class: "small muted" }, fmtDate(x.d))),
    x.amt ? h("strong", { class: x.amt.tipu === "gastu" ? "neg" : "pos" }, (x.amt.tipu === "gastu" ? "−" : "+") + money(x.amt.montante)) : null))));
  return box;
}
async function home() {
  loading();
  const [plantings, recs] = await Promise.all([S.list(user.uid, "plantings"), S.list(user.uid, "money")]);
  const rem = reminders(plantings, cropOf), eco = economics(recs), crops = growing(plantings);
  // never wait long for the weather: after 1.5 seconds the saved forecast is good enough
  const saved = cachedWeather();
  const w = await Promise.race([getForecast(munOf()), new Promise((done) => setTimeout(() => done(saved && saved.mun === munOf().id && saved.daily ? saved : null), 1500))]);
  if (!["", "#", "#home"].includes(location.hash)) return; // the farmer already moved on
  const at = w ? w.daily.time.indexOf(isoToday()) : -1, rain = at >= 0 ? w.daily.precipitation_sum[at] || 0 : 0;
  const adv = w && weatherAdvice(w.daily), [title, ...rest] = adv ? t(adv.key).split(". ") : [greeting()];
  const radarSaved = await Promise.race([loadRadar(REF), new Promise((done) => setTimeout(done, 300))]); // from this phone at once; otherwise next time
  const place = [profile.suku, munName(profile.munisipiu)].filter(Boolean).join(", ");
  let garden = null;
  const beds = crops.slice(0, 6).map((c, i) => {
    c.pin = h("button", { class: "pin3d", type: "button", onclick: () => openCrop(garden, crops, i) }, h("b", null, c.label), h("span", null, leftText(c)));
    return { crop: c.id, growth: c.share, label: c.pin };
  });
  garden = hero("", [
      h("p", { class: "who" }, adv ? `${greeting().replace(/!$/, "")} · ${place}` : place),
      h("h2", null, title), h("p", { class: "say" }, adv ? rest.join(". ") : t("ask_lead")),
      h("div", { class: "acts" }, crops.length ? h("button", { class: "primary", type: "button", onclick: () => goAsk(t("plan_q")) }, t("plan_btn")) : h("a", { class: "btn primary", href: "#farm" }, t("add_farm")))
  ], beds, rain, (i) => { if (i === "farmer") location.hash = "#ask"; else openCrop(garden, crops, i); }, radarSaved ? dryness(radarSaved.places[munOf().id]) : 0);
  if (w && at >= 0) garden.append(weekAhead(garden, w.daily, at, crops));
  setView(garden,
    profile.example ? h("div", { class: "note warn example-bar" }, h("p", null, t("example_note")), h("button", { class: "primary", type: "button", onclick: leaveExample }, t("make_account"))) : null,
    h("div", { class: "bento" },
      cropsTile(crops), radarTile(), weekTile(w), moneyTile(eco, recs.length > 0),
      h("section", { class: "card w3" }, h("h3", null, t("reminders")),
        rem.length ? h("ul", { class: "list" }, rem.slice(0, 5).map((x) => h("li", { class: "rem" }, h("span", { class: "dot " + x.level }), h("span", null, t(x.key, x.vars))))) : h("p", { class: "muted" }, t("no_reminders"))),
      aiHomeCard(h), recentActivity(plantings, recs))
  );
}
const stat = (v, l, cls, ic) => h("div", { class: "stat " + (cls || "") }, ic ? h("span", { class: "stat-ic" }, icon(ic, 20)) : null, h("b", null, String(v)), h("span", null, l));

async function farm() {
  loading();
  const [farms, plantings] = await Promise.all([S.list(user.uid, "farms"), S.list(user.uid, "plantings")]);
  for (const f of farms) if (profile.example && f.id === "example") f.naran = t("example_farm");
  const farmName = (id) => (farms.find((f) => f.id === id) || { naran: "?" }).naran;
  const addFarm = () => openForm(t("add_farm"), [
    field(t("farm_name"), h("input", { name: "naran", required: true, maxlength: 60 })),
    field(t("size"), h("input", { name: "luan", type: "number", step: "0.01", min: "0", inputmode: "decimal" })),
    field(t("municipality"), h("select", { name: "munisipiu" }, options(REF.municipalities, (m) => m.naran, profile.munisipiu)))
  ], (d) => S.add(user.uid, "farms", { naran: d.naran.trim(), luan: Number(d.luan) || 0, munisipiu: d.munisipiu }));
  const addPlanting = () => {
    if (!farms.length) return addFarm();
    openForm(t("add_planting"), [
      field(t("crop"), h("select", { name: "crop" }, options(REF.crops, (c) => cropOf(c.id).label))),
      field(t("farm"), h("select", { name: "farmId" }, options(farms, (f) => f.naran))),
      field(t("planted"), h("input", { name: "dataKuda", type: "date", required: true, max: isoToday(), value: isoToday() })),
      field(t("area"), h("input", { name: "area", type: "number", step: "0.01", min: "0", inputmode: "decimal" }))
    ], (d) => S.add(user.uid, "plantings", { crop: d.crop, farmId: d.farmId, dataKuda: d.dataKuda, area: Number(d.area) || 0, status: "growing" }));
  };
  const markDone = (p) => openForm(t("mark_harvested"), [
    field(t("date"), h("input", { name: "dataKoiler", type: "date", required: true, min: p.dataKuda, max: isoToday(), value: isoToday() })),
    field(t("harvest_qty"), h("input", { name: "kg", type: "number", step: "0.1", min: "0", inputmode: "decimal" }))
  ], (d) => S.update(user.uid, "plantings", p.id, { status: "done", dataKoiler: d.dataKoiler, kg: Number(d.kg) || 0 }));
  const del = async (c, id) => {
    const inside = c === "farms" ? plantings.filter((p) => p.farmId === id) : [];
    if (!confirm(inside.length ? t("confirm_del_farm", { n: inside.length }) : t("confirm_del"))) return;
    for (const p of inside) await S.remove(user.uid, "plantings", p.id); // no plantings left without a farm
    await S.remove(user.uid, c, id);
    route();
  };

  const sorted = [...plantings].sort((a, b) => (a.status === "done") - (b.status === "done") || String(b.dataKuda).localeCompare(a.dataKuda));
  setView(
    h("div", { class: "card" }, h("div", { class: "row", style: "justify-content:space-between" }, h("h3", null, t("farms")), h("button", { class: "ghost", type: "button", onclick: addFarm }, "+ " + t("add_farm"))),
      farms.length ? farms.map((f) => h("div", { class: "item" },
        h("div", { class: "grow" }, h("strong", null, f.naran), h("div", { class: "small muted" }, `${f.luan || 0} ha · ${munName(f.munisipiu)}`)),
        h("button", { class: "danger", type: "button", onclick: () => del("farms", f.id) }, t("del"))))
        : empty(t("no_farms"), "farm")),
    h("div", { class: "card" }, h("div", { class: "row", style: "justify-content:space-between" }, h("h3", null, t("plantings")), h("button", { class: "primary", type: "button", onclick: addPlanting }, "+ " + t("add_planting"))),
      sorted.length ? sorted.map((p) => {
        const c = cropOf(p.crop), est = harvestEstimate(p, c);
        return h("div", { class: "item" },
          h("div", { class: "grow" },
            h("strong", null, c.label), " ", h("span", { class: "tag " + (p.status === "done" ? "done" : "") }, p.status === "done" ? t("status_done") : t("status_growing")),
            h("div", { class: "small muted" }, `${farmName(p.farmId)} · ${t("planted")}: ${fmtDate(p.dataKuda)}`),
            p.status === "done"
              ? h("div", { class: "small muted" }, `${t("harvested")}: ${fmtDate(p.dataKoiler)}${p.kg ? " · " + p.kg + " kg" : ""}`)
              : est ? h("div", { class: "small muted" }, `${t("harvest_est")}: ${fmtDate(est)}`) : null),
          p.status === "done" ? h("button", { class: "danger", type: "button", onclick: () => del("plantings", p.id) }, t("del"))
            : h("button", { class: "ghost", type: "button", onclick: () => markDone(p) }, t("mark_harvested")));
      }) : empty(t("no_plantings")),
      h("p", { class: "small muted" }, t("draft_note")))
  );
}

async function moneyView() {
  loading();
  const recs = await S.list(user.uid, "money");
  const eco = economics(recs);
  const add = () => {
    const cat = field(t("category"), h("select", { name: "kategoria" }, options(REF.expenseCategories, (c) => catLabel(c.id))));
    openForm(t("add_money"), [
    field(t("type"), h("select", { name: "tipu", onchange: (e) => { cat.hidden = e.target.value !== "gastu"; } }, h("option", { value: "gastu" }, t("expense")), h("option", { value: "rendimentu" }, t("income")))),
    cat,
    field(t("crop"), h("select", { name: "crop" }, options(REF.crops, (c) => cropOf(c.id).label))),
    field(t("amount"), h("input", { name: "montante", type: "number", step: "0.01", min: "0.01", max: "999999", required: true, inputmode: "decimal" })),
    field(t("date"), h("input", { name: "data", type: "date", required: true, max: isoToday(), value: isoToday() })),
    field(t("note"), h("input", { name: "nota", maxlength: 120 }))
  ], (d) => S.add(user.uid, "money", { tipu: d.tipu, kategoria: d.tipu === "gastu" ? d.kategoria : "faan", crop: d.crop, montante: Math.round(Number(d.montante) * 100) / 100, data: d.data, nota: (d.nota || "").trim() }));
  };
  const rows = [...recs].sort((a, b) => String(b.data).localeCompare(a.data));
  const crops = Object.entries(eco.byCrop);
  setView(
    h("div", { class: "row", style: "justify-content:space-between" }, h("h2", null, t("money_summary")), h("button", { class: "primary", type: "button", onclick: add }, "+ " + t("add_money"))),
    moneyCards(eco, recs.length > 0),
    crops.length ? h("div", { class: "card" }, h("h3", null, t("by_crop")),
      h("ul", { class: "list" }, crops.map(([k, v]) => h("li", { class: "item" },
        h("span", { class: "ic" }, icon("sprout", 20)),
        h("div", { class: "grow" }, h("div", null, h("strong", null, cropOf(k).label)),
          h("div", { class: "small muted" }, `${t("spent")} ${money(v.spent)} · ${t("earned")} ${money(v.earned)}`)),
        h("strong", { class: v.earned - v.spent >= 0 ? "pos" : "neg" }, money(v.earned - v.spent)))))) : null,
    h("div", { class: "card" }, h("h3", null, t("records")),
      rows.length ? rows.map((m) => h("div", { class: "item" },
        h("div", { class: "grow" }, h("strong", null, m.tipu === "gastu" ? catLabel(m.kategoria) : t("income")),
          h("div", { class: "small muted" }, `${fmtDate(m.data)} · ${cropOf(m.crop).label}${m.nota ? " · " + m.nota : ""}`)),
        h("strong", { class: m.tipu === "gastu" ? "neg" : "pos" }, (m.tipu === "gastu" ? "−" : "+") + money(m.montante)),
        h("button", { class: "danger", type: "button", "aria-label": t("del"), onclick: async () => { if (confirm(t("confirm_del"))) { await S.remove(user.uid, "money", m.id); route(); } } }, "×")))
        : empty(t("no_money"), "money"))
  );
}

/* ---------- week ahead: tap a day and the 3D field shows its weather ---------- */
function weekAhead(garden, d, start, crops) {
  const title = garden.querySelector("h2"), say = garden.querySelector(".say"), today = [title.textContent, say.textContent];
  const bar = h("div", { class: "daybar", role: "group", "aria-label": t("week_ahead") });
  const show = (i) => {
    const mm = d.precipitation_sum[i] || 0, hr = new Date().getHours(), heavy = mm >= 30;
    [...bar.children].forEach((b, k) => b.setAttribute("aria-pressed", String(k === i - start)));
    const [head, ...rest] = t(dayAdvice(mm, d.temperature_2m_max[i])).split(". ");
    title.textContent = i === start ? today[0] : `${dayName(d.time[i])}: ${head}`;
    say.textContent = i === start ? today[1] : rest.join(". ");
    for (const c of crops) if (c.pin) {
      const risk = heavy && HATES_WATER.includes(c.id);
      c.pin.classList.toggle("risk", risk);
      c.pin.lastChild.textContent = risk ? t("at_risk") : leftText(c);
    }
    if (garden.scene) garden.scene.sky(mm, i === start && (hr < 6 || hr >= 19));
  };
  d.time.slice(start).forEach((day, k) => {
    const mm = Math.round(d.precipitation_sum[start + k] || 0);
    bar.append(h("button", { type: "button", class: mm >= 30 ? "heavy" : null, "aria-pressed": String(k === 0), onclick: () => show(start + k) },
      h("span", null, k ? dayName(day) : t("today")), h("b", null, mm), h("small", null, "mm")));
  });
  return bar;
}

/* ---------- rain radar: Timor-Leste in 3D ---------- */
const dryness = (p) => (p && p.normal >= 60 ? Math.max(0, Math.min(1, (90 - p.pct) / 60)) : 0); // 0 = green, 1 = straw
const VS_NORMAL = [[25, "#c2410c"], [55, "#e98a2b"], [80, "#efd27a"], [100, "#8fcf7a"], [130, "#45b5a6"], [180, "#2f7fc4"]];
const NEXT_WEEK = [[0, "#d9c79a"], [40, "#9fd3d8"], [100, "#3f93d1"], [200, "#2747a6"]];
const RADAR = {
  past: { value: (p) => p.pct, label: (p) => `${p.pct}%`, height: (p) => .3 + p.rain / 260, stops: VS_NORMAL, legend: [["#e98a2b", "l_dry"], ["#8fcf7a", "l_normal"], ["#2f7fc4", "l_wet"]] },
  next: { value: (p) => p.week, label: (p) => (p.week == null ? "?" : `${p.week} mm`), height: (p) => .3 + (p.week || 0) / 110, stops: NEXT_WEEK, legend: [["#d9c79a", "l_none"], ["#9fd3d8", "l_some"], ["#2747a6", "l_much"]] }
};
function radarTile() {
  const box = h("a", { href: "#radar", class: "card link w6 radar-tile", hidden: true });
  loadRadar(REF).then((d) => {
    const p = d && d.places[munOf().id];
    if (!p) return;
    box.append(h("b", { class: "big" }, p.pct + "%"), h("div", { class: "grow" }, h("h3", null, t("rain_vs", { place: munOf().naran })), h("p", { class: "muted" }, t("rv_" + p.level))), h("span", { class: "more" }, t("open_radar")));
    box.hidden = false;
  });
  return box;
}
async function radarView() {
  $("nav").hidden = !profile;
  const box = h("section", { class: "island", "aria-label": t("radar") }), sheet = h("div", { class: "card place", "aria-live": "polite" }), side = h("div", { class: "ranks" }), legend = h("p", { class: "legend" });
  const status = h("p", { class: "muted" }, t("loading")), foot = h("p", { class: "small muted" });
  const tabs = h("div", { class: "lang seg", role: "group", "aria-label": t("radar") }, ["past", "next"].map((k) => h("button", { type: "button", onclick: () => draw(k) }, t("tab_" + k))));
  setView(h("div", { class: "radar" },
    profile ? null : h("button", { class: "ghost", type: "button", onclick: () => { location.hash = "#home"; } }, "← " + t("make_account")),
    h("h2", null, t("radar")), h("p", { class: "muted lead" }, t("radar_text")), tabs, box, legend, status, h("div", { class: "radar-cols" }, sheet, side), foot));
  const [d, map, seen] = await Promise.all([loadRadar(REF), mapData().catch(() => null),
    fetch(API_URL + "/api/radar").then((x) => (x.ok ? x.json() : {})).catch(() => ({}))]);
  if (!box.isConnected) return;
  if (!d || !map) { status.textContent = t("radar_err"); box.remove(); tabs.remove(); sheet.remove(); return; }
  status.remove();
  const M = REF.municipalities, home = munOf().id, pins = {};
  let mode = "past", chosen = home, scene = false;
  const pick = (id) => { chosen = id; if (scene) scene.focus(id); draw(mode); };
  const places = Object.fromEntries(M.map((m) => { pins[m.id] = h("button", { class: "pin3d mini", type: "button", "data-home": m.id === home ? "1" : "0", onclick: () => pick(m.id) }); return [m.id, { shapes: map.shapes[m.id], label: pins[m.id] }]; }));
  function draw(next) {
    mode = next;
    const V = RADAR[mode];
    [...tabs.children].forEach((b, i) => b.setAttribute("aria-pressed", String((i ? "next" : "past") === mode)));
    legend.replaceChildren(...V.legend.map(([c, k]) => h("span", null, h("i", { style: `background:${c}` }), t(k))), h("span", null, t("l_height_" + mode)));
    for (const m of M) { const p = d.places[m.id]; pins[m.id].replaceChildren(h("b", null, p ? V.label(p) : "?"), h("span", null, m.naran)); pins[m.id].classList.toggle("on", m.id === chosen); }
    if (scene) scene.set(Object.fromEntries(M.filter((m) => d.places[m.id]).map((m) => { const p = d.places[m.id]; return [m.id, { h: V.height(p), col: shadeOf(V.stops, V.value(p) ?? 0) }]; })));
    const p = d.places[chosen], reports = seen[chosen];
    sheet.replaceChildren(h("h3", null, munName(chosen)), ...(p ? [
      h("div", { class: "row pair" }, h("div", null, h("b", { class: "big" }, p.pct + "%"), h("p", { class: "muted small" }, t("of_normal", { rain: p.rain, normal: p.normal }))),
        p.week == null ? null : h("div", null, h("b", { class: "big blue" }, p.week), h("p", { class: "muted small" }, t("mm_next")))),
      h("p", null, h("strong", null, t("rv_" + p.level))), h("ul", { class: "plain" }, t("tips_" + (p.level === "verydry" ? "dry" : p.level === "season" ? "dry" : p.level)).split("|").map((x) => h("li", null, x))),
      h("p", { class: "small muted" }, t("tips_note"))] : [h("p", null, t("radar_err"))]),
      ...(reports ? [h("p", { class: "note warn" }, t("reports", { n: reports.farmers, crop: reports.crop }))] : []),
      ...(profile ? [h("button", { class: "primary", type: "button", onclick: () => goAsk(t("rain_q")) }, t("rain_ask"))] : []));
    const list = M.filter((m) => d.places[m.id]).sort((a, b) => (mode === "past" ? 1 : -1) * ((V.value(d.places[a.id]) ?? 0) - (V.value(d.places[b.id]) ?? 0)));
    side.replaceChildren(h("h3", null, t(mode === "past" ? "driest" : "wettest")), h("ol", null, list.map((m) => h("li", null, h("button", { type: "button", "aria-pressed": String(m.id === chosen), onclick: () => { pick(m.id); box.scrollIntoView({ block: "nearest", behavior: "smooth" }); } },
      h("i", { style: `background:rgb(${shadeOf(V.stops, V.value(d.places[m.id]) ?? 0).map((x) => Math.round(x * 255))})` }), h("span", null, m.naran), h("b", null, V.label(d.places[m.id])))))));
  }
  box.append(...M.map((m) => pins[m.id]));
  try { scene = mountMap(box, places, pick); } catch (e) { console.error(e); }
  if (!scene) { box.remove(); legend.remove(); } // old phones: the list has the same numbers
  foot.textContent = `${t("radar_until", { d: fmtDate(d.until) })} ${map.source.replace(/ normal =.*/, "")}`;
  pick(home);
}

/* Weather: Open-Meteo (free, no key). Last result cached for offline use. */
async function weather() {
  const mun = REF.municipalities.find((m) => m.id === profile.munisipiu) || REF.municipalities.find((m) => m.id === "dili");
  const box = h("div", null, h("p", { class: "muted" }, t("loading")));
  setView(h("h2", null, `${t("weather_for")} ${mun.naran}`), radarTile(), box);
  const w = await getForecast(mun);
  const fresh = !!(w && w.fresh);
  if (!w) { box.replaceChildren(h("p", { class: "err" }, t("weather_err"))); return; }
  const d = w.daily, adv = weatherAdvice(d);
  box.replaceChildren(...[
    adv ? h("div", { class: "card alert " + adv.level }, t(adv.key)) : null,
    h("div", { class: "stats three" },
      stat(`${Math.round(d.precipitation_sum.reduce((a, b) => a + (b || 0), 0))} mm`, t("total_rain"), "", "weather"),
      stat(`${Math.round(Math.max(...d.temperature_2m_max))}°C`, t("hottest"), "", "up"),
      stat(d.precipitation_sum.filter((x) => (x || 0) >= 1).length, t("rain_days"), "", "weather")),
    h("div", { class: "days" }, d.time.map((day, i) => {
      const mm = Math.round(d.precipitation_sum[i] || 0);
      return h("div", { class: i === 0 ? "today" : null },
        h("span", { class: "dn" }, i === 0 ? t("today") : dayName(day)), h("span", { class: "small muted" }, fmtDate(day).slice(0, 5)),
        h("div", { class: "rainbar", "aria-hidden": "true" }, h("i", { style: `height:${mm > 0 ? Math.max(8, Math.min(100, mm * 4)) : 0}%` })),
        h("b", null, `${mm} mm`), h("span", { class: "small" }, `${Math.round(d.temperature_2m_min[i])}–${Math.round(d.temperature_2m_max[i])}°`));
    })),
    h("p", { class: "small muted" }, `${t("rain")} (mm) · ${t("temp")} (°C) · Open-Meteo`),
    fresh ? null : h("p", { class: "small muted" }, `${t("cached")} ${new Date(w.at).toLocaleString()}`)
  ].filter(Boolean));
}

/* ---------- account ---------- */
const explain = (e) => t({ signal: "e_signal", server: "e_server", phone: "e_phone", phone_used: "e_phone_used", wrong: "e_wrong", many: "e_many" }[e && e.code] || "save_err");
const munSelect = (value) => h("select", { name: "munisipiu", required: true }, h("option", { value: "" }, t("choose")), options(REF.municipalities, (m) => m.naran, value));
const choice = (name, prefix, ids, value) => h("select", { name }, ids.map((v) => h("option", { value: v, selected: v === value }, t(prefix + v))));
const personFields = (p) => [
  field(t("name"), h("input", { name: "naran", required: true, maxlength: 80, autocomplete: "name", value: p.naran || "" })),
  field(t("municipality"), munSelect(p.munisipiu)),
  field(t("post"), h("input", { name: "postu", required: true, maxlength: 60, value: p.postu || "" })),
  field(t("suco"), h("input", { name: "suku", required: true, maxlength: 60, value: p.suku || "" })),
  field(t("aldeia"), h("input", { name: "aldeia", maxlength: 60, value: p.aldeia || "" })),
  field(t("gender"), choice("jeneru", "g_", ["unsaid", "woman", "man"], p.jeneru)),
  field(t("age"), choice("idade", "a_", ["unsaid", "under35", "35plus"], p.idade))];
const phoneField = (value) => field(t("phone"), h("input", { name: "telefone", type: "tel", required: true, maxlength: 20, autocomplete: "tel", placeholder: "7712 3456", value: value || "" }));
const pinField = (name, label, isNew) => field(label, h("input", { name, class: "pin", type: isNew ? "text" : "password", inputmode: "numeric", required: true, minlength: 6, maxlength: 6, pattern: "[0-9]{6}", title: t("pin_rule"), autocomplete: isNew ? "off" : "current-password" }));
/* A form that shows its own errors and cannot be sent twice */
function sendForm(cls, kids, button, work) {
  const err = h("p", { class: "err", role: "alert", hidden: true }), b = h("button", { class: "primary full", type: "submit" }, button);
  const form = h("form", { class: cls }, ...kids, err, b);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, v.trim()]));
    b.disabled = true; b.textContent = t("wait"); err.hidden = true;
    const slow = setTimeout(() => { b.textContent = t("waking"); }, 5000); // the online server sleeps when nobody uses it
    try { await work(d); }
    catch (x) { if (!x.code) console.error(x); err.textContent = explain(x); err.hidden = false; err.scrollIntoView({ block: "center" }); }
    finally { clearTimeout(slow); b.disabled = false; b.textContent = button; }
  });
  return form;
}
async function accountView() {
  if (profile.example) { leaveExample(); return; }
  const line = (k, v) => (v ? h("div", { class: "item" }, h("span", { class: "muted grow" }, t(k)), h("strong", null, v)) : null);
  const waiting = S.unsent();
  const dialog = (title, kids, work) => {
    const f = $("dlgForm");
    const form = sendForm("", kids, t("save"), async (d) => { await work(d); $("dlg").close(); route(); });
    const box = h("div", { class: "dlg-body" }, h("h3", null, title), form, h("button", { class: "ghost full", type: "button", onclick: () => $("dlg").close() }, t("cancel")));
    f.hidden = true; $("dlg").append(box);
    $("dlg").addEventListener("close", () => { box.remove(); f.hidden = false; }, { once: true });
    $("dlg").showModal();
  };
  const out = async () => {
    try {
      if (await unsentQuestions()) throw { code: "signal" };
      await S.signOut();
    } catch (e) { alert(t(e.code === "signal" ? "out_wait" : "e_server")); return; }
    leave();
  };
  const remove = async () => {
    if (!confirm(t("delete_q"))) return;
    try { await S.deleteAccount(); } catch (e) { alert(explain(e)); return; }
    leave();
  };
  setView(h("div", { class: "narrow" },
    h("h2", null, t("account")),
    h("p", { class: "note " + (waiting ? "warn" : "good"), role: "status" }, waiting ? t("unsent", { n: waiting }) : t("all_saved")),
    h("div", { class: "card" }, line("name", profile.naran), line("phone", profile.telefone), line("municipality", munName(profile.munisipiu)),
      line("post", profile.postu), line("suco", profile.suku), line("aldeia", profile.aldeia), line("farmer_id", profile.farmerId),
      h("div", { class: "row", style: "margin-top:16px" },
        h("button", { class: "primary", type: "button", onclick: () => dialog(t("edit"), personFields(profile), async (d) => { await S.saveProfile(d); profile = S.getProfile(user.uid); }) }, t("edit")),
        h("button", { class: "ghost", type: "button", onclick: () => dialog(t("change_pin"), [pinField("old", t("old_pin")), pinField("pin", t("new_pin"), true), h("p", { class: "small" }, t("pin_note"))], (d) => S.changePin(d.old, d.pin)) }, t("change_pin")),
        h("button", { class: "ghost", type: "button", onclick: out }, t("logout")))),
    h("p", { class: "muted small" }, t("account_note")),
    h("div", { class: "card paper" }, privacyNote(h)),
    h("button", { class: "danger", type: "button", onclick: remove }, t("delete_account"))));
}
function leave() { closeAI(); drop("as-chat-" + user.uid); location.hash = "#home"; S.enter(); }
const drop = (k) => localStorage.removeItem(k);

/* Example farm for people who only want to look around. Clearly labelled, and never counted as a farmer. */
function startExample() {
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoToday(d); };
  S.startExample({ farmerId: "", naran: t("example_name"), munisipiu: "aileu", postu: "", suku: "", aldeia: "", telefone: "", jeneru: "unsaid", idade: "unsaid" }, {
    farms: [{ id: "example", naran: t("example_farm"), luan: 0.4, munisipiu: "aileu" }],
    plantings: [
      { crop: "tomate", farmId: "example", dataKuda: ago(46), area: 0.1, status: "growing" },
      { crop: "repolhu", farmId: "example", dataKuda: ago(70), area: 0.12, status: "growing" },
      { crop: "mostarda", farmId: "example", dataKuda: ago(52), area: 0.05, status: "done", dataKoiler: ago(15), kg: 38 }],
    money: [
      { tipu: "gastu", kategoria: "fini", crop: "tomate", montante: 8.5, data: ago(47), nota: "" },
      { tipu: "gastu", kategoria: "adubu", crop: "repolhu", montante: 12, data: ago(40), nota: "" },
      { tipu: "rendimentu", kategoria: "faan", crop: "mostarda", montante: 45, data: ago(14), nota: "" }]
  });
  S.enter();
}
async function leaveExample() {
  if (aiReady()) { try { await eraseAI(); } catch { alert(t("ai_erase_err")); return; } } // the server copy goes too
  S.leaveExample(); leave();
}
function introCard() {
  const beds = [["batar", .95], ["tomate", .85], ["repolhu", .9], ["beringela", .8], ["mostarda", .7], ["hare", .9]].map(([crop, growth]) => ({ crop, growth }));
  return hero("", [h("h2", null, t("intro_title").replace(/-/g, "\u2011")), h("p", { class: "say" }, t("intro_text")),
    h("div", { class: "acts" }, h("button", { class: "primary", type: "button", onclick: () => showForm("register") }, t("make_account")),
      h("button", { class: "ghost", type: "button", onclick: () => showForm("login") }, t("login_btn"))),
    h("div", { class: "acts" }, h("button", { class: "textlink", type: "button", onclick: startExample }, t("try_example")), h("a", { class: "textlink", href: "#radar" }, t("open_radar")))], beds, 0);
}
const benefits = () => h("div", { class: "bento", style: "margin-bottom:28px" }, ["intro_1", "intro_2", "intro_3"].map((k) => h("p", { class: "card w2" }, t(k))));
let entry = "register";
function showForm(which) { entry = which; const box = drawEntry(); box.scrollIntoView({ behavior: "smooth" }); box.querySelector("input").focus({ preventScroll: true }); }
function drawEntry() {
  const old = S.oldProfile(), done = () => { location.hash = "#home"; S.enter(); };
  const other = (which, key) => h("button", { class: "textlink full", type: "button", onclick: () => showForm(which) }, t(key));
  const box = entry === "login"
    ? h("div", { class: "reg" }, sendForm("card", [h("h2", null, t("login_title")), phoneField(), pinField("pin", t("pin")), h("p", { class: "small" }, t("pin_forgot"))],
      t("login_btn"), async (d) => { await S.login(d.telefone, d.pin); done(); }), other("register", "no_account"))
    : h("div", { class: "reg" }, sendForm("card", [h("h2", null, t("reg_title")), old ? h("p", { class: "note good" }, t("old_records")) : null,
      phoneField(old && old.telefone), pinField("pin", t("pin_new"), true), h("p", { class: "small" }, t("pin_help")), ...personFields(old || {}), privacyNote(h),
      h("label", { class: "check" }, h("input", { type: "checkbox", name: "konsente", required: true }), t("consent"))],
      t("make_account"), async (d) => { await S.register(d, d.pin); done(); }), other("login", "have_account"));
  document.querySelector(".entry").replaceChildren(box);
  return box;
}
function welcomeView() {
  $("nav").hidden = $("btnChat").hidden = $("btnAccount").hidden = true;
  setView(introCard(), benefits(), h("div", { class: "entry" }));
  drawEntry();
}
/* The PIN was changed on another phone. Records on this phone are kept until the farmer logs in again. */
function againView() {
  $("nav").hidden = $("btnChat").hidden = $("btnAccount").hidden = true;
  setView(h("div", { class: "reg" }, sendForm("card", [h("h2", null, t("login_again")), h("p", null, t("login_again_text")), phoneField(profile.telefone), pinField("pin", t("pin"))],
    t("login_btn"), async (d) => { await S.login(d.telefone, d.pin); S.enter(); }),
    h("button", { class: "textlink full", type: "button", onclick: async () => { await S.signOut(); S.enter(); } }, t("other_account"))));
}

/* ---------- router ---------- */
const munOf = () => REF.municipalities.find((m) => m.id === (profile ? profile.munisipiu : "dili")) || REF.municipalities.find((m) => m.id === "dili");
const ask = () => askView({
  h, icon, empty, setView, ref: REF, municipality: munOf, list: (c) => S.list(user.uid, c),
  aiProfile: () => ({ name: profile.naran, municipality: munOf().id, gender: profile.jeneru || "unsaid", age_group: profile.idade || "unsaid", consent: true, demo: true }) // only sent for the example farm; a real account is already on the server
});
const VIEWS = { home, farm, ask, money: moneyView, weather, radar: radarView, account: accountView };
async function route() {
  chrome();
  if (!profile) { // the radar is public; everything else needs an account or the example farm
    if (location.hash === "#radar") await radarView(); else if (document.querySelector(".radar")) welcomeView();
    return;
  }
  if (user.expired) return;
  nav();
  const v = VIEWS[(location.hash || "#home").slice(1)] || home;
  try { await v(); } catch (e) { console.error(e); setView(h("div", { class: "card" }, h("p", { class: "err" }, t("load_err")), h("button", { class: "ghost", type: "button", onclick: route }, t("retry")))); }
}

function onUser(u) {
  user = u;
  profile = u ? S.getProfile(u.uid) : null;
  chrome();
  if (!profile) { unmountChat(); welcomeView(); if (location.hash === "#radar") route(); return; }
  if (u.expired) { unmountChat(); againView(); return; }
  $("btnChat").hidden = $("btnAccount").hidden = false;
  openAI(u, drawAnswers);
  route();
  mountChat({
    uid: u.uid,
    appLang: getLang,
    ref: REF,
    profile: () => profile,
    list: (c) => S.list(user.uid, c),
    add: (c, d) => S.add(user.uid, c, d),
    forecast: () => getForecast(REF.municipalities.find((m) => m.id === profile.munisipiu) || REF.municipalities.find((m) => m.id === "dili")),
    askAI: goAsk,
    onChange: () => route()
  });
}

/* Records arrived from another phone, or were just sent */
function onRecords(changed) {
  chrome();
  const here = (location.hash || "#home").slice(1);
  if (here === "account" ? !$("dlg").open : changed && !$("dlg").open && ["home", "farm", "money"].includes(here)) route();
}

async function boot() {
  REF = await (await fetch("data/crops.json")).json();
  S = getStore();
  chrome();
  document.querySelectorAll("#lang button").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.lang === getLang()) return;
    setLang(b.dataset.lang); chrome(); refreshChat();
    if (profile && !user.expired) route(); else onUser(user);
  }));
  $("btnChat").append(icon("chat"));
  $("btnChat").addEventListener("click", openChat);
  $("btnAccount").append(icon("account"));
  $("btnAccount").addEventListener("click", () => { location.hash = "#account"; });
  window.addEventListener("hashchange", route);
  window.addEventListener("online", chrome);
  window.addEventListener("offline", chrome);
  S.onAuth(onUser, onRecords);
  if ("serviceWorker" in navigator) {
    const updating = !!navigator.serviceWorker.controller; // false on the very first visit
    navigator.serviceWorker.addEventListener("controllerchange", () => { // a new version arrived: show it, unless the farmer is typing
      if (updating && !$("dlg").open && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) location.reload();
    });
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
boot().catch((e) => setView(h("p", { class: "err" }, String(e.message || e))));
