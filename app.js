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
const money = (n) => "$" + (Number(n) || 0).toFixed(2);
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
  const msgs = [];
  if (S && S.mode === "demo") msgs.push(t("demo"));
  if (!navigator.onLine) msgs.push(t("offline"));
  $("banner").textContent = msgs.join(" ");
  $("banner").hidden = !msgs.length;
}
function setView(...kids) { $("view").replaceChildren(...kids); window.scrollTo(0, 0); }

function nav() {
  const items = [["home", "nav_home"], ["farm", "nav_farm"], ["money", "nav_money"], ["weather", "nav_weather"]];
  if (S.isAdmin()) items.push(["admin", "nav_admin"]);
  const cur = (location.hash || "#home").slice(1);
  $("nav").replaceChildren(...items.map(([id, k]) => h("a", { href: "#" + id, class: id === cur ? "on" : null }, t(k))));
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
async function home() {
  const [plantings, recs] = await Promise.all([S.list(user.uid, "plantings"), S.list(user.uid, "money")]);
  const rem = reminders(plantings, cropOf);
  const eco = economics(recs);
  const w = cachedWeather();
  const advice = w && weatherAdvice(w.daily);
  setView(
    h("h2", null, `${t("hello")}, ${(profile.naran || "").split(" ")[0]}!`),
    advice ? h("a", { href: "#weather", class: "card alert " + advice.level, style: "display:block;color:inherit;text-decoration:none" }, t(advice.key)) : null,
    h("div", { class: "card" }, h("h3", null, t("reminders")),
      plantings.length === 0 ? h("p", { class: "muted" }, t("r_first"))
        : rem.length === 0 ? h("p", { class: "muted" }, t("no_reminders"))
        : rem.slice(0, 6).map((r) => h("div", { class: "rem" }, h("span", { class: "dot " + r.level }), h("span", null, t(r.key, r.vars))))),
    h("h3", null, t("money_summary")),
    h("div", { class: "stats" },
      stat(money(eco.spent), t("spent")), stat(money(eco.earned), t("earned")),
      stat(money(Math.abs(eco.profit)), eco.profit >= 0 ? t("profit") : t("loss"), eco.profit >= 0 ? "pos" : "neg"))
  );
}
const stat = (v, l, cls) => h("div", { class: "stat" }, h("b", { class: cls }, v), h("span", null, l));

async function farm() {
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
        : h("p", { class: "muted" }, t("no_farms"))),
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
      }) : h("p", { class: "muted" }, t("no_plantings")),
      h("p", { class: "small muted" }, t("draft_note")))
  );
}

async function moneyView() {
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
    h("div", { class: "stats" }, stat(money(eco.spent), t("spent")), stat(money(eco.earned), t("earned")),
      stat(money(Math.abs(eco.profit)), eco.profit >= 0 ? t("profit") : t("loss"), eco.profit >= 0 ? "pos" : "neg")),
    crops.length ? h("div", { class: "card" }, h("h3", null, t("by_crop")),
      crops.map(([k, v]) => h("div", { class: "item" }, h("span", { class: "grow" }, cropOf(k).label),
        h("span", { class: "small" }, `${t("spent")} ${money(v.spent)} · ${t("earned")} ${money(v.earned)} · `),
        h("strong", { class: v.earned - v.spent >= 0 ? "pos" : "neg" }, money(v.earned - v.spent))))) : null,
    h("div", { class: "card" }, h("h3", null, t("records")),
      rows.length ? rows.map((m) => h("div", { class: "item" },
        h("div", { class: "grow" }, h("strong", null, m.tipu === "gastu" ? catLabel(m.kategoria) : t("income")),
          h("div", { class: "small muted" }, `${fmtDate(m.data)} · ${cropOf(m.crop).label}${m.nota ? " · " + m.nota : ""}`)),
        h("strong", { class: m.tipu === "gastu" ? "neg" : "pos" }, (m.tipu === "gastu" ? "−" : "+") + money(m.montante)),
        h("button", { class: "danger", type: "button", "aria-label": t("del"), onclick: async () => { if (confirm(t("confirm_del"))) { await S.remove(user.uid, "money", m.id); route(); } } }, "×")))
        : h("p", { class: "muted" }, t("no_records")))
  );
}

/* Weather: Open-Meteo (free, no key). Last result cached for offline use. */
function cachedWeather() { try { return JSON.parse(localStorage.getItem("as-weather")); } catch { return null; } }
async function weather() {
  const mun = REF.municipalities.find((m) => m.id === profile.munisipiu) || REF.municipalities.find((m) => m.id === "dili");
  const box = h("div", null, h("p", { class: "muted" }, "..."));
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
    h("div", { class: "days" }, d.time.map((day, i) => h("div", null,
      h("div", null, fmtDate(day).slice(0, 5)), h("b", null, String(Math.round(d.precipitation_sum[i] || 0))),
      h("div", { class: "small" }, `${Math.round(d.temperature_2m_min[i])}–${Math.round(d.temperature_2m_max[i])}°`)))),
    h("p", { class: "small muted" }, `${t("rain")} (mm) · ${t("temp")} (°C) · Open-Meteo`),
    fresh ? null : h("p", { class: "small muted" }, `${t("cached")} ${new Date(w.at).toLocaleString()}`)
  ].filter(Boolean));
}

/* Admin dashboard: statistics from real records only. */
async function admin() {
  if (!S.isAdmin()) { location.hash = "#home"; return; }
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
