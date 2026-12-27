// AI advice client: sends questions to the AgroSense server (server/server.py).
// Everything is saved on the phone first and sent when there is a signal.
// The Gemini key stays on the server; it is never in this public code.
import { API_URL } from "./config.js";
import { getLang } from "./i18n.js";

// next: follow-up questions the AI suggests; ticks: steps the farmer marked as done (both only on this phone)
const START = () => ({ id: "", secret: "", profile: null, questions: [], library: [], server: "unknown", next: {}, ticks: {} });
let key = null, state = null, notify = () => {};
let syncing = false, again = false, account = false;

const persist = () => localStorage.setItem(key, JSON.stringify(state));

function uuid() {
  // crypto.randomUUID is missing on plain http, so build the id by hand
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}

// The outbox holds everything not yet sent, in order. IndexedDB has room for photos.
function outbox(mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(key, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("outbox", { autoIncrement: true });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("outbox", mode);
      const request = work(tx.objectStore("outbox"));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
}
const queueSend = (method, path, body) => outbox("readwrite", (s) => s.add({ method, path, body }));
async function firstInOutbox() {
  let first = null;
  await outbox("readonly", (s) => {
    const cursor = s.openCursor();
    cursor.onsuccess = () => { if (cursor.result) first = { key: cursor.result.key, ...cursor.result.value }; };
    return cursor;
  });
  return first;
}

async function api(method, path, body) {
  const headers = { "Content-Type": "application/json" };
  if (state.id) { headers["X-Farmer"] = state.id; headers["X-Secret"] = state.secret; }
  const r = await fetch(API_URL + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: r.ok ? await r.json().catch(() => null) : null };
}

// Questions: the answer arrives word by word, one JSON object per line.
async function sendQuestion(item, onText) {
  const r = await fetch(API_URL + item.path + "?stream=1", {
    method: "PUT", body: JSON.stringify(item.body),
    headers: { "Content-Type": "application/json", "X-Farmer": state.id, "X-Secret": state.secret }
  });
  if (!r.ok || !r.body) return { status: r.status, data: null };
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error("connection lost"); // the server keeps working; the next sync gets the answer
    const lines = (rest + value).split("\n");
    rest = lines.pop();
    for (const line of lines) {
      const e = JSON.parse(line);
      if (e.text) onText(e.text);
      if ("question" in e) return { status: 200, data: e.question, next: e.next };
    }
  }
}

/* ---------- used by the app ---------- */

export function openAI(user, onChange) {
  const next = "as-ai-" + user.uid; // each farmer on this phone has their own questions
  notify = onChange;
  if (key !== next) {
    key = next;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
    state = { ...START(), ...saved };
  }
  account = !user.example;
  if (account) { // same login as the farm records. Without an account (example farm) joinAI makes an identity
    state.id = user.uid; state.secret = user.token;
    if (user.consent) state.profile = { account: true };
  }
  sync();
}
export const aiState = () => state || START();
export const aiReady = () => !!(state && state.profile);

// Called once, after the farmer agrees that questions go to the AI.
export async function joinAI(profile) {
  if (account) {
    await queueSend("PUT", "/api/consent");
    state.profile = { account: true };
    persist();
    return;
  }
  if (!state.id) { state.id = uuid(); state.secret = (uuid() + uuid()).replaceAll("-", ""); }
  state.profile = profile;
  await queueSend("PUT", "/api/farmer", profile);
  persist();
}

export async function askAI(text, photo, context) {
  const q = { id: uuid(), text, has_photo: !!photo, asked: new Date().toISOString(), answer: null, status: "queued", helped: null };
  await queueSend("PUT", `/api/questions/${q.id}`, { text, photo: photo ? photo.split(",")[1] : null, asked: q.asked, context });
  state.questions.unshift(q);
  persist(); notify(); sync();
  return q.id;
}

/* Speech to text. Needs a signal. Returns the words, or throws with .code "many" or "signal". */
export async function hear(audio) {
  let r;
  try { r = await api("POST", "/api/transcribe", { audio, lang: getLang() }); } catch { throw Object.assign(new Error("offline"), { code: "signal" }); }
  if (r.status === 401 && !account) { await api("PUT", "/api/farmer", { ...state.profile, demo: true }); r = await api("POST", "/api/transcribe", { audio, lang: getLang() }); }
  if (r.status !== 200) throw Object.assign(new Error("no text"), { code: r.status === 429 ? "many" : "voice" });
  return r.data.text;
}

export function tickStep(id, n, on) {
  const set = new Set(state.ticks[id]);
  if (on) set.add(n); else set.delete(n);
  state.ticks[id] = [...set];
  persist();
}

export async function rateAnswer(q, helped) {
  q.helped = helped;
  await queueSend("PUT", `/api/questions/${q.id}/helped`, { helped });
  persist(); notify(); sync();
}

// Deletes questions and photos on the server too. Throws without a signal, so nothing is half deleted.
export async function eraseAI() {
  const r = await api("DELETE", account ? "/api/questions" : "/api/farmer");
  if (r.status !== 200 && (account || r.status !== 401)) throw new Error("not deleted"); // 401: never reached the server
  await outbox("readwrite", (s) => s.clear());
  const before = state;
  state = { ...START(), library: state.library, server: state.server };
  if (account) Object.assign(state, { id: before.id, secret: before.secret, profile: before.profile });
  persist(); notify();
}

export const unsentQuestions = async () => (state ? outbox("readonly", (s) => s.count()) : 0);
/* After logging out: nothing of this farmer stays on the phone. */
export function closeAI() {
  if (!key) return;
  localStorage.removeItem(key); indexedDB.deleteDatabase(key);
  key = state = null;
}

export async function sync() {
  if (!state) return;
  if (syncing) { again = true; return; }
  syncing = true;
  const mine = state; // the farmer may sign out while we wait
  try {
    const st = await api("GET", "/api/status");
    if (!st.data || st.data.app !== "agrosense") { mine.server = "none"; return; } // e.g. GitHub Pages without a server
    mine.server = st.data.ai ? "ready" : "no-ai";
    if (mine.profile) {
      let item;
      while ((item = await firstInOutbox())) {
        const id = (item.path.match(/^\/api\/questions\/([^/]+)$/) || [])[1];
        const local = mine.questions.find((q) => q.id === id);
        const send = () => (id ? sendQuestion(item, (text) => { if (local) { local.live = text; notify(); } }) : api(item.method, item.path, item.body));
        let r = await send();
        if (r.status === 401 && !account) { // the server does not know this visitor yet
          await api("PUT", "/api/farmer", { ...mine.profile, demo: true });
          r = await send();
        }
        if (r.status === 401 || r.status === 429 || r.status >= 500) throw new Error("try later");
        await outbox("readwrite", (s) => s.delete(item.key));
        if (r.next && r.next.length) mine.next = { [id]: r.next }; // only the newest suggestions matter
        if (local) Object.assign(local, r.data || { status: "failed" });
        persist(); notify();
      }
      const me = await api("GET", "/api/me");
      if (me.data && !(await firstInOutbox())) // do not overwrite something added a moment ago
        mine.questions = [...mine.questions.filter((q) => q.status === "failed"), ...me.data.questions];
    }
    const lib = await api("GET", "/api/library");
    if (lib.data) mine.library = lib.data;
  } catch {
    if (mine.server !== "none") mine.server = "offline";
  } finally {
    syncing = false;
    if (mine === state) { persist(); notify(); }
    if (again) { again = false; sync(); }
  }
}

// Shrink the photo on the phone: saves mobile data and removes the GPS position.
export async function shrinkPhoto(file) {
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1280 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale); canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8);
}

const wordsOf = (text) => new Set(String(text).toLowerCase().match(/\p{L}{4,}/gu) || []);
export function findGuides(text) {
  const asked = wordsOf(text);
  return aiState().library.map((g) => {
    const title = wordsOf(g.title + " " + g.crop), body = wordsOf(g.body);
    let score = 0;
    for (const w of asked) score += (title.has(w) ? 3 : 0) + (body.has(w) ? 1 : 0);
    return { g, score };
  }).filter((x) => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, 2).map((x) => x.g);
}

addEventListener("online", sync);
setInterval(() => { if (state && !document.hidden && state.server !== "none") sync(); }, 60000);
