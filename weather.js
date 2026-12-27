// Weather service (Open-Meteo, free, no key). Shared by the Weather page and the assistant.
// One request per municipality per 30 minutes; the last result is kept for offline use.
const KEY = "as-weather";
const FRESH_MS = 30 * 60 * 1000;

export function cachedWeather() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}

// Returns { mun, at, daily, fresh } or null when nothing is available.
export async function getForecast(mun) {
  const c = cachedWeather();
  const sameMun = c && c.mun === mun.id && c.daily;
  if (sameMun && Date.now() - new Date(c.at).getTime() < FRESH_MS) return { ...c, fresh: true };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 5000); // weak signal: use the saved forecast instead of waiting
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${mun.lat}&longitude=${mun.lon}` +
      `&daily=precipitation_sum,temperature_2m_max,temperature_2m_min&timezone=Asia%2FDili&forecast_days=7`;
    const r = await fetch(url, { signal: stop.signal });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    if (!j.daily || !Array.isArray(j.daily.time)) throw new Error("bad data");
    const w = { mun: mun.id, at: new Date().toISOString(), daily: j.daily };
    try { localStorage.setItem(KEY, JSON.stringify(w)); } catch {}
    return { ...w, fresh: true };
  } catch {
    return sameMun ? { ...c, fresh: false } : null;
  } finally { clearTimeout(timer); }
}
