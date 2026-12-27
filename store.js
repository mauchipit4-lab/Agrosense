// Farmer account and records.
// Every change is saved on the phone first, so the app works without a signal, and is then sent to the
// farmer's account on the server. The same farmer can log in on another phone and see the same records.
// "Example farm" is separate: it stays in this browser and is never sent as a record.
import { API_URL } from "./config.js";

const COLLS = ["farms", "plantings", "money"];
const EXAMPLE = "as-demo-", OLD = "as-old-"; // OLD: records typed before accounts existed; the next new account receives them
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v)); // a full phone must show an error, not lose data
const drop = (k) => localStorage.removeItem(k);
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");

// Error codes the screens can explain: signal, server, phone, phone_used, wrong, many
export class AccountError extends Error { constructor(code) { super(code); this.code = code; } }

const toApp = (p, id) => ({
  farmerId: "TL-" + id.slice(0, 8).toUpperCase(), naran: p.name, telefone: p.phone, munisipiu: p.municipality, postu: p.post, suku: p.suco,
  aldeia: p.aldeia, jeneru: p.gender, idade: p.age_group, aiConsent: p.ai_consent, kriadu: p.created
});
const toServer = (d) => ({
  name: d.naran, municipality: d.munisipiu, post: d.postu, suco: d.suku, aldeia: d.aldeia || "", gender: d.jeneru, age_group: d.idade, consent: true
});

export function getStore() {
  let account = read("as-account", null); // { id, token, profile, expired }
  let data = null, onUser = () => {}, onChange = () => {}, running = null, again = false;
  const dataKey = () => "as-data-" + account.id;
  const openData = () => { data = account ? { records: {}, unsent: {}, ...read(dataKey(), {}) } : null; };
  const saveData = () => write(dataKey(), data);

  const before = read(EXAMPLE + "profile", null);
  if (before && !before.example) for (const k of ["profile", ...COLLS]) {
    const v = localStorage.getItem(EXAMPLE + k);
    if (v) localStorage.setItem(OLD + k, v);
    drop(EXAMPLE + k);
  }
  openData();

  async function call(method, path, body) {
    const headers = { "Content-Type": "application/json" };
    if (account) { headers["X-Farmer"] = account.id; headers["X-Secret"] = account.token; }
    let r;
    try { r = await fetch(API_URL + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch { throw new AccountError("signal"); }
    const answer = await r.json().catch(() => null);
    if (r.ok && answer) return answer;
    const code = answer && typeof answer.detail === "string" ? answer.detail : "";
    if (r.status === 429) throw new AccountError("many");
    throw Object.assign(new AccountError(["phone", "phone_used", "wrong"].includes(code) ? code : "server"), { status: r.status });
  }

  function enter(answer) {
    account = { id: answer.id, token: answer.token, profile: toApp(answer.profile, answer.id) };
    write("as-account", account);
    openData();
  }
  const user = () => (account ? { uid: account.id, token: account.token, consent: !!account.profile.aiConsent, expired: !!account.expired }
    : read(EXAMPLE + "profile", null) ? { uid: "demo", example: true } : null);
  const isExample = (uid) => uid === "demo";
  const change = (kind, id, value) => { // value null = deleted
    const old = { records: { ...data.records }, unsent: { ...data.unsent } };
    if (value) data.records[id] = { kind, data: value }; else delete data.records[id];
    data.unsent[id] = { kind, data: value, at: newId() };
    try { saveData(); } catch (e) { data = old; throw e; }
    sync();
  };

  async function sync(fetchAll) {
    if (!account || account.expired) return;
    if (running) { again = true; return running; }
    const mine = account, mark = JSON.stringify(data.records);
    running = (async () => {
      let answer = null;
      for (;;) {
        const batch = Object.entries(data.unsent).slice(0, 100);
        if (!batch.length) break;
        answer = await call("PUT", "/api/records", { records: batch.map(([id, r]) => ({ id, kind: r.kind, data: r.data || {}, deleted: !r.data })) });
        if (account !== mine) return;
        for (const [id, r] of batch) if (data.unsent[id] && data.unsent[id].at === r.at) delete data.unsent[id]; // keep what changed while sending
        saveData();
      }
      if (!answer && fetchAll) answer = await call("GET", "/api/records");
      if (!answer || account !== mine) return;
      const next = Object.fromEntries(answer.records.map((r) => [r.id, { kind: r.kind, data: r.data }]));
      for (const [id, r] of Object.entries(data.unsent)) if (r.data) next[id] = { kind: r.kind, data: r.data }; else delete next[id];
      data.records = next;
      saveData();
    })().catch((e) => {
      if (account !== mine || e.status !== 401) return; // otherwise: try again later, everything is still on the phone
      account.expired = true; write("as-account", account); // the PIN was changed: log in again, records stay here
      onUser(user());
    }).finally(() => {
      running = null;
      if (account === mine) onChange(JSON.stringify(data.records) !== mark);
      if (again) { again = false; sync(); }
    });
    return running;
  }

  addEventListener("online", () => sync(true));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(true); });
  setInterval(() => { if (account && Object.keys(data.unsent).length) sync(); }, 30000);

  return {
    onAuth(cb, changed) { onUser = cb; onChange = changed; cb(user()); sync(true); },
    unsent: () => (account ? Object.keys(data.unsent).length : 0),
    sync,

    /* ---------- account ---------- */
    async register(d, pin) {
      const old = Object.fromEntries(COLLS.map((c) => [c, read(OLD + c, [])]));
      enter(await call("POST", "/api/account", { ...toServer(d), phone: d.telefone, pin }));
      for (const c of COLLS) for (const { id, ...row } of old[c]) {
        data.records[id] = { kind: c, data: row };
        data.unsent[id] = { kind: c, data: row, at: newId() };
      }
      saveData();
      ["profile", ...COLLS].forEach((k) => drop(OLD + k));
      this.leaveExample();
    },
    async login(phone, pin) { enter(await call("POST", "/api/login", { phone, pin })); this.leaveExample(); await sync(true); },
    async saveProfile(d) { account.profile = toApp(await call("PUT", "/api/account", toServer(d)), account.id); write("as-account", account); },
    changePin: (old, pin) => call("PUT", "/api/account/pin", { old, new: pin }),
    /* Throws "signal" while something is unsent, so logging out never loses a record. */
    async signOut() {
      if (!account.expired) {
        await sync();
        if (Object.keys(data.unsent).length) throw new AccountError("signal");
        await call("POST", "/api/logout", {});
        drop(dataKey());
      } // expired: unsent records stay on the phone until this farmer logs in again
      drop("as-account"); account = data = null;
    },
    async deleteAccount() { await call("DELETE", "/api/farmer"); drop(dataKey()); drop("as-account"); account = data = null; },
    oldProfile: () => read(OLD + "profile", null),
    enter: () => onUser(user()),

    /* ---------- example farm ---------- */
    startExample(profile, rows) {
      for (const c of COLLS) write(EXAMPLE + c, rows[c].map((x) => ({ id: newId(), ...x })));
      write(EXAMPLE + "profile", { ...profile, example: true });
    },
    leaveExample() { ["profile", ...COLLS].forEach((k) => drop(EXAMPLE + k)); drop("as-chat-demo"); },

    /* ---------- records ---------- */
    getProfile: (uid) => (isExample(uid) ? read(EXAMPLE + "profile", null) : account && account.profile),
    async list(uid, c) {
      if (isExample(uid)) return read(EXAMPLE + c, []);
      return Object.entries(data.records).filter(([, r]) => r.kind === c).map(([id, r]) => ({ id, ...r.data }));
    },
    async add(uid, c, d) {
      if (isExample(uid)) write(EXAMPLE + c, [...read(EXAMPLE + c, []), { id: newId(), ...d }]); else change(c, newId(), d);
    },
    async update(uid, c, id, d) {
      if (isExample(uid)) write(EXAMPLE + c, read(EXAMPLE + c, []).map((x) => (x.id === id ? { ...x, ...d } : x)));
      else if (data.records[id]) change(c, id, { ...data.records[id].data, ...d });
    },
    async remove(uid, c, id) {
      if (isExample(uid)) write(EXAMPLE + c, read(EXAMPLE + c, []).filter((x) => x.id !== id)); else change(c, id, null);
    }
  };
}
