import { t, getLang, toggleLang } from "./i18n.js";
import { getStore } from "./store.js";
import { reminders, economics, weatherAdvice, communityStats, harvestEstimate, fmtDate, isoToday } from "./agents.js";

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
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  farm: '<path d="M12 21V11"/><path d="M12 13C7 13 4 10 4 5c5 0 8 3 8 8z"/><path d="M12 11c0-5 3-8 8-8 0 5-3 8-8 8z"/><path d="M3 21h18"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
  weather: '<path d="M7 18a4 4 0 1 1 .5-8A6 6 0 0 1 19 11a3.5 3.5 0 0 1-.5 7z"/><path d="M9 21l1-2M13 21l1-2"/>',
  admin: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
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
  $("btnLang").textContent = t("lang");
  $("btnOut").textContent = t("logout");
  document.documentElement.lang = getLang() === "en" ? "en" : "tet";
  $("demoBadge").hidden = !(S && S.mode === "demo");
  $("demoBadge").textContent = t("demo_badge");
  $("demoBadge").title = t("demo_long");
  const msgs = [];
  if (S && S.mode === "demo") msgs.push(t("demo"));
  if (!navigator.onLine) msgs.push(t("offline"));
  $("banner").textContent = msgs.join(" ");
  $("banner").hidden = !msgs.length;
}
function setView(...kids) { $("view").replaceChildren(...kids.flat().filter((k) => k != null && k !== false)); window.scrollTo(0, 0); }
function loading() { $("view").replaceChildren(h("p", { class: "muted center pad" }, t("loading"))); }

function nav() {
  const items = [["home", "nav_home"], ["farm", "nav_farm"], ["money", "nav_money"], ["weather", "nav_weather"]];
  if (S.isAdmin()) items.push(["admin", "nav_admin"]);
  let cur = (location.hash || "#home").slice(1);
  if (!items.some(([id]) => id === cur)) cur = "home";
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
    catch (x) { err.textContent = String(x.message || x); err.hidden = false; }
  };
  $("dlg").showModal();
}
const field = (label, input) => h("label", null, label, input);

/* ---------- screens ---------- */
function greeting() {
  const hr = new Date().getHours();
  const g = hr < 12 ? t("g_morning") : hr < 18 ? t("g_afternoon") : t("g_evening");
  const first = String((profile && profile.naran) || "").trim().split(/\s+/)[0];
  return `${g}, ${first || t("friend")}!`;
}
function moneyCards(eco, hasRecords) {
  if (!hasRecords) return h("div", { class: "card" }, empty(t("no_money"), "money"));
  return h("div", { class: "stats three" },
    stat(money(eco.spent), t("spent"), "neg", "down"),
    stat(money(eco.earned), t("earned"), "pos", "up"),
    stat(money(Math.abs(eco.profit)), eco.profit >= 0 ? t("profit") : t("loss"), eco.profit >= 0 ? "pos" : "neg", "scale"));
}
function weatherPreview() {
  const w = cachedWeather();
  const mine = w && w.mun === (profile.munisipiu || "dili") && w.daily;
  const card = h("a", { href: "#weather", class: "card link" }, h("div", { class: "card-head" }, h("h3", null, t("weather_preview")), h("span", { class: "more" }, t("see_weather") + " →")));
  if (!mine) { card.append(h("p", { class: "muted" }, t("no_weather"))); return card; }
  const adv = weatherAdvice(w.daily);
  const d = w.daily, n = Math.min(4, d.time.length);
  card.append(
    adv ? h("p", { class: "advice " + adv.level }, t(adv.key)) : null,
    h("div", { class: "mini-days" }, Array.from({ length: n }, (_, i) => h("div", null,
      h("span", null, i === 0 ? t("today") : dayName(d.time[i])),
      h("b", null, `${Math.round(d.precipitation_sum[i] || 0)} mm`),
      h("small", null, `${Math.round(d.temperature_2m_max[i])}°`))))
  );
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
  const box = h("div", { class: "card" }, h("h3", null, t("recent")));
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
  const rem = reminders(plantings, cropOf);
  const eco = economics(recs);
  const place = [profile.suku, munName(profile.munisipiu)].filter(Boolean).join(", ");
  setView(
    h("section", { class: "welcome" },
      h("h2", null, greeting()),
      h("div", { class: "facts" },
        place ? h("span", null, icon("pin", 16), place) : null,
        profile.farmerId ? h("span", null, `${t("farmer_id")}: ${profile.farmerId}`) : null)),
    h("div", { class: "card" }, h("h3", null, t("reminders")),
      plantings.length === 0 ? empty(t("r_first"))
        : rem.length === 0 ? h("p", { class: "muted" }, t("no_reminders"))
        : h("ul", { class: "list" }, rem.slice(0, 5).map((r) => h("li", { class: "rem" }, h("span", { class: "dot " + r.level }), h("span", null, t(r.key, r.vars)))))),
    h("h3", { class: "section" }, t("money_summary")),
    moneyCards(eco, recs.length > 0),
    weatherPreview(),
    recentActivity(plantings, recs),
    S.mode === "demo" ? h("div", { class: "card demo-note" }, h("p", null, t("demo_long")),
      h("button", { class: "danger", type: "button", onclick: () => { if (confirm(t("confirm_reset"))) { S.resetDemo(); location.hash = "#home"; location.reload(); } } }, t("reset_demo"))) : null
  );
}
const stat = (v, l, cls, ic) => h("div", { class: "stat " + (cls || "") }, ic ? h("span", { class: "stat-ic" }, icon(ic, 20)) : null, h("b", null, String(v)), h("span", null, l));

async function farm() {
  loading();
  const [farms, plantings] = await Promise.all([S.list(user.uid, "farms"), S.list(user.uid, "plantings")]);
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
      field(t("planted"), h("input", { name: "dataKuda", type: "date", required: true, value: isoToday() })),
      field(t("area"), h("input", { name: "area", type: "number", step: "0.01", min: "0", inputmode: "decimal" }))
    ], (d) => S.add(user.uid, "plantings", { crop: d.crop, farmId: d.farmId, dataKuda: d.dataKuda, area: Number(d.area) || 0, status: "growing" }));
  };
  const markDone = (p) => openForm(t("mark_harvested"), [
    field(t("date"), h("input", { name: "dataKoiler", type: "date", required: true, value: isoToday() })),
    field(t("harvest_qty"), h("input", { name: "kg", type: "number", step: "0.1", min: "0", inputmode: "decimal" }))
  ], (d) => S.update(user.uid, "plantings", p.id, { status: "done", dataKoiler: d.dataKoiler, kg: Number(d.kg) || 0 }));
  const del = async (c, id) => { if (confirm(t("confirm_del"))) { await S.remove(user.uid, c, id); route(); } };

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
  const add = () => openForm(t("add_money"), [
    field(t("type"), h("select", { name: "tipu" }, h("option", { value: "gastu" }, t("expense")), h("option", { value: "rendimentu" }, t("income")))),
    field(t("category"), h("select", { name: "kategoria" }, options(REF.expenseCategories, (c) => catLabel(c.id)))),
    field(t("crop"), h("select", { name: "crop" }, options(REF.crops, (c) => cropOf(c.id).label))),
    field(t("amount"), h("input", { name: "montante", type: "number", step: "0.01", min: "0", required: true, inputmode: "decimal" })),
    field(t("date"), h("input", { name: "data", type: "date", required: true, value: isoToday() })),
    field(t("note"), h("input", { name: "nota", maxlength: 120 }))
  ], (d) => S.add(user.uid, "money", { tipu: d.tipu, kategoria: d.tipu === "gastu" ? d.kategoria : "faan", crop: d.crop, montante: Math.round(Number(d.montante) * 100) / 100, data: d.data, nota: (d.nota || "").trim() }));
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

/* Weather: Open-Meteo (free, no key). Last result cached for offline use. */
function cachedWeather() { try { return JSON.parse(localStorage.getItem("as-weather")); } catch { return null; } }
async function weather() {
  const mun = REF.municipalities.find((m) => m.id === profile.munisipiu) || REF.municipalities.find((m) => m.id === "dili");
  const box = h("div", null, h("p", { class: "muted" }, t("loading")));
  setView(h("h2", null, `${t("weather_for")} ${mun.naran}`), box);
  let w = cachedWeather(), fresh = false;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${mun.lat}&longitude=${mun.lon}&daily=precipitation_sum,temperature_2m_max,temperature_2m_min&timezone=Asia%2FDili&forecast_days=7`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    w = { mun: mun.id, at: new Date().toISOString(), daily: j.daily };
    try { localStorage.setItem("as-weather", JSON.stringify(w)); } catch {}
    fresh = true;
  } catch {}
  if (!w || w.mun !== mun.id) { box.replaceChildren(h("p", { class: "err" }, t("weather_err"))); return; }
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

/* Admin dashboard: statistics from real records only. */
async function admin() {
  if (!S.isAdmin()) { location.hash = "#home"; return; }
  loading();
  const [users, farms, plantings] = await Promise.all([S.allUsers(), S.allGroup("farms"), S.allGroup("plantings")]);
  const st = communityStats(users, farms, plantings);
  const sel = h("select", { "aria-label": t("filter_mun") }, h("option", { value: "" }, t("all")), options(REF.municipalities, (m) => m.naran));
  const tbody = h("tbody");
  const draw = () => {
    const list = users.filter((u) => !sel.value || u.munisipiu === sel.value)
      .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1));
    tbody.replaceChildren(...list.map((u) => h("tr", null,
      h("td", null, u.naran), h("td", null, `${u.suku || ""}, ${u.postu || ""}, ${munName(u.munisipiu)}`),
      h("td", null, u.telefone || u.email || ""), h("td", null, t("st_" + u.status)),
      h("td", null, u.ultimuAtivu ? fmtDate(new Date(u.ultimuAtivu)) : ""),
      h("td", null, [["approved", "approve"], ["blocked", "block"]].filter(([s]) => s !== u.status).map(([s, k]) =>
        h("button", { class: "ghost", type: "button", onclick: async () => { await S.setStatus(u.id, s); route(); } }, t(k)))))));
  };
  sel.addEventListener("change", draw);
  draw();
  const bars = (obj, label) => {
    const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...entries.map((e) => e[1]));
    return h("div", { class: "bars" }, entries.length ? entries.map(([k, v]) => h("div", { class: "bar" },
      h("span", null, label(k)), h("div", { class: "track" }, h("div", { class: "fill", style: `width:${(v / max) * 100}%` })), h("strong", null, v)))
      : h("p", { class: "muted" }, "—"));
  };
  const csv = () => {
    const esc = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const rows = [["farmer_id", "naran", "munisipiu", "postu", "suku", "aldeia", "telefone", "status", "kriadu", "ultimu_ativu"],
      ...users.map((u) => [u.farmerId, u.naran, munName(u.munisipiu), u.postu, u.suku, u.aldeia, u.telefone, u.status, u.kriadu, u.ultimuAtivu])];
    const a = h("a", { href: URL.createObjectURL(new Blob(["﻿" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" })), download: "agrikultor.csv" });
    document.body.append(a); a.click(); a.remove();
  };
  setView(
    h("h2", null, t("adm_title")),
    h("div", { class: "stats" }, stat(st.total, t("total_farmers")), stat(st.pending, t("pending")), stat(st.active, t("active30")),
      stat(st.farms, t("total_farms")), stat(st.area.toFixed(2), t("total_area"))),
    h("div", { class: "card" }, h("h3", null, t("by_mun")), bars(st.byMun, munName)),
    h("div", { class: "card" }, h("h3", null, t("by_crop_dist")), bars(st.byCrop, (k) => cropOf(k).label)),
    h("div", { class: "card" }, h("div", { class: "row", style: "justify-content:space-between" }, sel, h("button", { class: "ghost", type: "button", onclick: csv }, t("export"))),
      h("div", { class: "scroll" }, h("table", null,
        h("thead", null, h("tr", null, [t("name"), t("municipality"), t("phone"), t("status"), t("last_active"), ""].map((x) => h("th", null, x)))), tbody)))
  );
}

/* ---------- login / registration ---------- */
function loginView() {
  $("nav").hidden = true;
  setView(h("div", { class: "card center" }, h("h2", null, t("login_title")), h("p", null, t("login_text")),
    h("button", { class: "primary full", type: "button", onclick: () => S.signIn().catch(() => alert("Error")) }, t("login_btn"))));
}
function registerView() {
  $("nav").hidden = true;
  const form = h("form", { class: "card" },
    h("h2", null, t("reg_title")),
    field(t("name"), h("input", { name: "naran", required: true, maxlength: 80, autocomplete: "name", value: user.name || "" })),
    field(t("municipality"), h("select", { name: "munisipiu", required: true }, options(REF.municipalities, (m) => m.naran, "ermera"))),
    field(t("post"), h("input", { name: "postu", required: true, maxlength: 60 })),
    field(t("suco"), h("input", { name: "suku", required: true, maxlength: 60 })),
    field(t("aldeia"), h("input", { name: "aldeia", maxlength: 60 })),
    field(t("phone"), h("input", { name: "telefone", maxlength: 20, inputmode: "tel" })),
    h("label", { class: "check" }, h("input", { type: "checkbox", name: "konsente", required: true }), t("consent")),
    h("button", { class: "primary full", type: "submit" }, t("send")));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form).entries());
    const farmerId = "TL-" + d.munisipiu.slice(0, 3).toUpperCase() + "-" + Date.now().toString(36).toUpperCase().slice(-6);
    await S.createProfile(user, { farmerId, naran: d.naran.trim(), munisipiu: d.munisipiu, postu: d.postu.trim(), suku: d.suku.trim(), aldeia: (d.aldeia || "").trim(), telefone: (d.telefone || "").trim(), konsente: true });
    start();
  });
  setView(form);
}

/* ---------- router ---------- */
const VIEWS = { home, farm, money: moneyView, weather, admin };
async function route() {
  chrome();
  if (!profile || profile.status !== "approved") return;
  nav();
  const v = VIEWS[(location.hash || "#home").slice(1)] || home;
  try { await v(); } catch (e) { setView(h("p", { class: "err" }, String(e.message || e))); }
}

async function onUser(u) {
  user = u;
  $("btnOut").hidden = !u || S.mode === "demo";
  if (!u) { profile = null; loginView(); return; }
  try { profile = await S.getProfile(u.uid); } catch { profile = null; }
  if (!profile) { registerView(); return; }
  if (profile.status === "blocked") { $("nav").hidden = true; setView(h("div", { class: "card center" }, t("blocked"))); return; }
  if (profile.status !== "approved") {
    $("nav").hidden = true;
    setView(h("div", { class: "card center" }, h("h2", null, t("wait_title")), h("p", null, t("wait_text")),
      h("button", { class: "ghost", type: "button", onclick: () => onUser(user) }, t("recheck"))));
    return;
  }
  S.touch(u.uid);
  route();
}

function start() { if (user) onUser(user); }

async function boot() {
  REF = await (await fetch("data/crops.json")).json();
  S = await getStore();
  chrome();
  $("btnLang").addEventListener("click", () => { toggleLang(); chrome(); profile && profile.status === "approved" ? route() : start(); });
  $("btnOut").addEventListener("click", () => S.signOut());
  window.addEventListener("hashchange", route);
  window.addEventListener("online", chrome);
  window.addEventListener("offline", chrome);
  S.onAuth(onUser);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
boot().catch((e) => setView(h("p", { class: "err" }, String(e.message || e))));
