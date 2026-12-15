// The rule-based "agents". No external AI: plain, testable rules.
// Each agent has one job and runs once per screen load (no loops).

const DAY = 86400000;
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
export const parseDate = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
export const fmtDate = (d) => {
  const x = d instanceof Date ? d : parseDate(d);
  return `${String(x.getDate()).padStart(2, "0")}/${String(x.getMonth() + 1).padStart(2, "0")}/${x.getFullYear()}`;
};
export const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/* Agent 3 — Farm management: harvest estimate from planting date + crop duration. */
export function harvestEstimate(planting, crop) {
  if (!crop || !crop.loron || !planting.dataKuda) return null;
  return new Date(parseDate(planting.dataKuda).getTime() + crop.loron * DAY);
}

/* Agent 6 — Planning & notifications: reminders from the farmer's own plantings. */
export function reminders(plantings, cropById) {
  const out = [];
  const now = today().getTime();
  for (const p of plantings) {
    if (p.status === "done") continue;
    const crop = cropById(p.crop);
    const h = harvestEstimate(p, crop);
    if (!h) continue;
    const days = Math.round((h.getTime() - now) / DAY);
    if (days <= 0) out.push({ key: "r_harvest_due", vars: { crop: crop.label }, level: "high", sort: days });
    else if (days <= 14) out.push({ key: "r_harvest_soon", vars: { crop: crop.label, days }, level: "mid", sort: days });
    else {
      const age = Math.round((now - parseDate(p.dataKuda).getTime()) / DAY);
      if (age >= 14) out.push({ key: "r_check", vars: { crop: crop.label }, level: "low", sort: 999 });
    }
  }
  return out.sort((a, b) => a.sort - b.sort);
}

/* Agent 4 — Economics: totals, profit, and per-crop breakdown (this year). */
export function economics(money, year = new Date().getFullYear()) {
  const rows = money.filter((m) => String(m.data || "").startsWith(String(year)));
  const sum = (arr) => arr.reduce((s, m) => s + (Number(m.montante) || 0), 0);
  const spent = sum(rows.filter((m) => m.tipu === "gastu"));
  const earned = sum(rows.filter((m) => m.tipu === "rendimentu"));
  const byCrop = {};
  for (const m of rows) {
    const k = m.crop || "seluk";
    byCrop[k] = byCrop[k] || { spent: 0, earned: 0 };
    byCrop[k][m.tipu === "gastu" ? "spent" : "earned"] += Number(m.montante) || 0;
  }
  return { spent, earned, profit: earned - spent, byCrop };
}

/* Agent 2 — Weather: simple risk rules over a 7-day forecast. */
export function weatherAdvice(daily) {
  if (!daily || !daily.precipitation_sum) return null;
  const rain = daily.precipitation_sum.map((x) => x || 0);
  const tmax = daily.temperature_2m_max || [];
  const max3 = Math.max(...rain.slice(0, 3).map((_, i) => rain.slice(i, i + 3).reduce((a, b) => a + b, 0)));
  const week = rain.reduce((a, b) => a + b, 0);
  const hot = tmax.length && Math.max(...tmax) >= 32;
  if (Math.max(...rain) >= 30 || max3 >= 50) return { key: "w_heavy", level: "high" };
  if (week >= 40) return { key: "w_wet", level: "mid" };
  if (week < 2 && hot) return { key: "w_dry", level: "mid" };
  return { key: "w_ok", level: "low" };
}

/* Agent 5 — Community: admin statistics from real records only. */
export function communityStats(users, farms, plantings) {
  const now = Date.now();
  const farmers = users.filter((u) => u.role !== "admin");
  const active = farmers.filter((u) => u.ultimuAtivu && now - new Date(u.ultimuAtivu).getTime() <= 30 * DAY).length;
  const count = (arr, f) => arr.reduce((m, x) => { const k = f(x) || "?"; m[k] = (m[k] || 0) + 1; return m; }, {});
  return {
    total: farmers.length,
    pending: farmers.filter((u) => u.status === "pending").length,
    active,
    farms: farms.length,
    area: plantings.filter((p) => p.status !== "done").reduce((s, p) => s + (Number(p.area) || 0), 0),
    byMun: count(farmers, (u) => u.munisipiu),
    byCrop: count(plantings.filter((p) => p.status !== "done"), (p) => p.crop)
  };
}
