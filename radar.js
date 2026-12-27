// Rain radar: how much rain each municipality really had in the last 60 days, compared with what is normal there.
// Rain now: ERA5 through Open-Meteo (free, no key). Normal: mean of 2001-2020, prepared in data/timor.json.
// ERA5 squares are about 25 km wide and arrive about 5 days late, so this shows the trend, not one field.
import { isoToday, parseDate } from "./agents.js";

const KEY = "as-radar", FRESH_MS = 6 * 3600 * 1000, DAYS = 60;
let map = null, running = null;

export const mapData = async () => map || (map = await (await fetch("data/timor.json")).json());
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const slot = (d) => Math.min(72, Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 86400000 / 5));

/* Below this much normal rain the percentage says nothing: it is simply the dry season */
const DRY_SEASON_MM = 60;
export function levelOf(p) {
  if (p.normal < DRY_SEASON_MM) return "season";
  return p.pct < 50 ? "verydry" : p.pct < 75 ? "dry" : p.pct <= 125 ? "normal" : "wet";
}

/* One municipality: the last 60 days that have data, and the normal rain for exactly those days */
export function compare(daily, normal) {
  const days = daily.time.map((time, i) => ({ time, mm: daily.precipitation_sum[i] })).filter((d) => typeof d.mm === "number").slice(-DAYS);
  if (days.length < DAYS) return null;
  const rain = days.reduce((s, d) => s + d.mm, 0), usual = days.reduce((s, d) => s + normal[slot(parseDate(d.time))], 0);
  const p = { rain: Math.round(rain), normal: Math.round(usual), pct: Math.round(rain / Math.max(usual, 1) * 100), until: days[days.length - 1].time };
  return { ...p, level: levelOf(p) };
}

async function get(url) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
  try { const r = await fetch(url, { signal: stop.signal }); if (!r.ok) throw new Error(String(r.status)); return await r.json(); }
  finally { clearTimeout(timer); }
}

/* { at, until, places: { aileu: { rain, normal, pct, level, week } } } or null. Never throws. */
export function loadRadar(ref) {
  const saved = read();
  if (saved && Date.now() - new Date(saved.at).getTime() < FRESH_MS) return Promise.resolve(saved);
  if (!running) running = (async () => {
    try {
      const { normal } = await mapData(), M = ref.municipalities, ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoToday(d); };
      const where = `latitude=${M.map((m) => m.lat)}&longitude=${M.map((m) => m.lon)}&daily=precipitation_sum&timezone=Asia%2FDili`;
      const [past, next] = await Promise.all([
        get(`https://archive-api.open-meteo.com/v1/archive?${where}&models=era5&start_date=${ago(80)}&end_date=${ago(1)}`),
        get(`https://api.open-meteo.com/v1/forecast?${where}&forecast_days=7`).catch(() => null)]);
      const places = {};
      M.forEach((m, i) => {
        const p = compare(past[i].daily, normal[m.id]);
        if (p) places[m.id] = { ...p, week: next ? Math.round(next[i].daily.precipitation_sum.reduce((a, b) => a + (b || 0), 0)) : null };
      });
      if (!Object.keys(places).length) throw new Error("no data");
      const out = { at: new Date().toISOString(), until: Object.values(places)[0].until, places };
      try { localStorage.setItem(KEY, JSON.stringify(out)); } catch {}
      return out;
    } catch { return saved; } finally { running = null; }
  })();
  return running;
}
