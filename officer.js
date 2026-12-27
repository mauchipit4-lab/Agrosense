"use strict";
// Officer page: check AI answers, manage guides, see the pilot's results.

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // never innerHTML: farmer text is untrusted
  return node;
}

function button(text, action, className) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = action;
  return b;
}

function field(label, tag, value, rows) {
  const wrap = el("label", "", label), input = document.createElement(tag);
  input.value = value;
  if (rows) input.rows = rows;
  wrap.append(input);
  return { wrap, input };
}

async function api(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  if (response.status === 401 && !url.endsWith("/login")) showLogin();
  throw new Error(typeof data.detail === "string" ? data.detail : "Something is missing or not valid.");
}

async function attempt(work) {
  $("message").textContent = "";
  try { await work(); } catch (err) { $("message").textContent = err.message; $("message").scrollIntoView({ block: "center" }); }
}

function showLogin() {
  $("login").hidden = false;
  $("work").hidden = $("logout").hidden = true;
}

// ---------- questions ----------

function farmFacts(c) {
  const crops = (c.crops || []).map((x) => `${x.crop} (${x.days} days)`).join(", ");
  const rain = (c.forecast || []).reduce((sum, d) => sum + d.rain, 0);
  return [crops && `Growing: ${crops}`, (c.forecast || []).length && `Forecast: ${Math.round(rain)} mm rain in ${c.forecast.length} days`,
    c.season && `Last 60 days: ${Math.round(c.season.rain)} mm, normally ${Math.round(c.season.normal)} mm`].filter(Boolean).join(" · ");
}

function reviewCard(q) {
  const card = el("article", "card");
  const facts = [q.municipality, new Date(q.asked).toLocaleString(), q.crop].filter(Boolean).join(" · ");
  if (q.demo) card.append(el("p", "badge", "Example farm: not a real farmer, not counted in Impact"));
  if (q.urgent) card.append(el("p", "badge bad", "Urgent"));
  card.append(el("p", "small", facts), el("p", "asked", q.text || "(photo only)"));
  const farm = farmFacts(q.context || {});
  if (farm) card.append(el("p", "small", farm));
  if (q.has_photo) {
    const img = el("img", "photo");
    img.src = `/api/officer/photo/${q.id}`;
    img.alt = "Photo from the farmer";
    card.append(img);
  }
  card.append(q.ai_answer
    ? el("p", q.certainty === "low" ? "badge bad" : "badge warn", `AI answer, certainty: ${q.certainty}`)
    : el("p", "badge bad", "The AI did not answer. Please write an answer."));
  const answer = field("Answer the farmer will see", "textarea", q.ai_answer || "", 8);
  const title = field("Also publish as a guide for all farmers? Write a title, or leave empty. Remove names first.", "input", "");
  title.input.maxLength = 120;
  const row = el("div", "row");
  const send = (verdict) => attempt(async () => {
    row.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    try {
      await api("PUT", `/api/officer/review/${q.id}`, { verdict, answer: answer.input.value, publish_title: title.input.value });
      card.remove();
      if (!$("view").querySelector("article")) await show("queue");
    } finally { update(); }
  });
  const buttons = q.ai_answer
    ? { correct: button("Correct as it is", () => send("correct"), "main"), partly: button("Partly right, I fixed it", () => send("partly")), wrong: button("Wrong, I rewrote it", () => send("wrong")) }
    : { answered: button("Send answer", () => send("answered"), "main") };
  function update() { // "correct" is only possible when nothing was changed
    const text = answer.input.value.trim(), changed = text !== (q.ai_answer || "").trim();
    for (const [verdict, b] of Object.entries(buttons)) b.disabled = !text || (verdict === "correct" ? changed : !changed);
  }
  answer.input.oninput = update;
  row.append(...Object.values(buttons));
  update();
  const form = el("div");
  form.style.display = "grid";
  form.style.gap = "14px";
  form.append(answer.wrap, title.wrap, row);
  card.append(form);
  return card;
}

async function queueView() {
  const { questions } = await api("GET", "/api/officer/queue");
  if (!questions.length) return [el("p", "", "No questions are waiting.")];
  return [el("p", "small", "Real farmers before example-farm visitors, and riskiest first: urgent, unanswered, then answers the AI is unsure about."), ...questions.map(reviewCard)];
}

// ---------- guides ----------

function guideEditor(g) {
  const card = el("details", "card");
  card.append(el("summary", "", g.id ? g.title : "Add a new guide"));
  if (g.id) card.append(g.checked_by ? el("p", "badge good", `✓ Checked by ${g.checked_by}`) : el("p", "badge warn", "Draft, not checked. Read it, fix it, then approve."));
  const title = field("Title", "input", g.title), crop = field("Crop", "input", g.crop), body = field("Text", "textarea", g.body, 10);
  const row = el("div", "row");
  row.append(button(g.id ? "Save and mark as checked" : "Publish guide", () => attempt(async () => {
    await api("PUT", `/api/officer/library/${g.id}`, { title: title.input.value, crop: crop.input.value, body: body.input.value });
    await show("library");
  }), "main"));
  if (g.id) row.append(button("Delete", () => {
    if (confirm(`Delete "${g.title}"?`)) attempt(async () => { await api("DELETE", `/api/officer/library/${g.id}`); await show("library"); });
  }, "danger"));
  const form = el("div");
  form.style.display = "grid";
  form.style.gap = "14px";
  form.append(title.wrap, crop.wrap, body.wrap, row);
  card.append(form);
  return card;
}

async function libraryView() {
  await api("GET", "/api/officer/queue"); // makes sure the login is still valid
  const guides = await api("GET", "/api/library");
  return [el("p", "small", "Checked guides work offline on farmers' phones, and the AI uses them as its first source."),
    guideEditor({ id: 0, title: "", crop: "general", body: "" }), ...guides.map(guideEditor)];
}

// ---------- impact ----------

function stats(items) {
  const box = el("div", "stats");
  for (const [value, label] of items) {
    const one = el("div");
    one.append(el("b", "", value === null ? "No data" : String(value)), el("span", "", label));
    box.append(one);
  }
  return box;
}

function table(rows) {
  const node = el("table");
  for (const [name, count] of rows) {
    const tr = el("tr");
    tr.append(el("td", "", name), el("td", "", String(count)));
    node.append(tr);
  }
  return rows.length ? node : el("p", "small", "No data yet.");
}

async function impactView() {
  const d = await api("GET", "/api/officer/impact");
  const pc = (n) => (n === null ? null : `${n}%`);
  const download = el("a", "button", "Download questions (CSV, no names)");
  download.href = "/api/officer/export.csv";
  return [
    el("h2", "", "Reach"),
    stats([[d.farmers, "farmers registered"], [pc(d.women_percent), `women (${d.women} of ${d.farmers})`],
      [pc(d.under35_percent), `under 35 (${d.under35} of ${d.farmers})`], [d.active_30_days, "farmers asked in the last 30 days"], [d.records, "farm and money records saved"],
      [d.came_back, `came back on another day (of ${d.asked} who asked)`]]),
    el("h2", "", "Quality"),
    stats([[d.questions, `questions (${d.photos} with a photo)`], [pc(d.correct_percent), `AI answers fully correct (${d.correct} of ${d.judged} checked)`],
      [d.wrong, `AI answers wrong (${d.partly} more partly right)`], [pc(d.helped_percent), `said it helped (${d.helped} of ${d.rated} who replied)`],
      [d.median_review_hours === null ? null : `${d.median_review_hours} h`, "typical wait for an officer (median)"], [d.guides, "officer-checked guides"]]),
    el("p", "small", "Officers see risky questions first, so accuracy is only fair once most questions are checked."),
    el("h2", "", "Farmers by municipality"), table(d.municipalities),
    el("h2", "", "Most asked crops"), table(d.crops),
    download,
  ];
}

// ---------- forgotten PIN ----------

async function pinView() {
  await api("GET", "/api/officer/impact"); // makes sure the login is still valid
  const card = el("article", "card"), phone = field("Farmer's phone number", "input", ""), result = el("p", "asked");
  phone.input.type = "tel";
  result.setAttribute("role", "status");
  card.append(el("p", "", "Only do this for a farmer you know, face to face. The old PIN stops working and all their phones must log in again."),
    phone.wrap, button("Make a new PIN", () => attempt(async () => {
      if (!confirm("Make a new PIN for " + phone.input.value + "?")) return;
      const d = await api("POST", "/api/officer/new-pin", { phone: phone.input.value });
      result.textContent = `New PIN for ${d.name}: ${d.pin}. Ask the farmer to change it after logging in.`;
    }), "main"), result);
  return [card];
}

// ---------- start ----------

const VIEWS = { queue: queueView, library: libraryView, impact: impactView, pin: pinView };

async function show(name) {
  const nodes = await VIEWS[name]();
  $("login").hidden = true;
  $("work").hidden = $("logout").hidden = false;
  $("view").replaceChildren(...nodes);
  document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === name ? "page" : "false"));
}

document.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => attempt(() => show(b.dataset.tab)); });

$("login").onsubmit = async (event) => {
  event.preventDefault();
  const f = new FormData(event.target);
  $("loginError").textContent = "";
  try {
    await api("POST", "/api/officer/login", { name: f.get("name").trim(), password: f.get("password") });
    event.target.reset();
    await show("queue");
  } catch (err) { $("loginError").textContent = err.message; }
};

$("logout").onclick = async () => { await api("POST", "/api/officer/logout", {}); $("view").replaceChildren(); showLogin(); };

show("queue").catch(showLogin);
