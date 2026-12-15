// Data layer. Two modes with the same functions:
//  - Demo (no config): everything saved in this browser (localStorage).
//  - Firebase (free Spark plan): login, cloud database, offline cache + auto sync.
import { firebaseConfig, ADMIN_EMAIL } from "./config.js";

const COLLS = ["farms", "plantings", "money"];
let impl;

/* ---------------- Demo mode ---------------- */
function demoStore() {
  const key = (k) => "as-demo-" + k;
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(key(k))) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch {} };
  const uid = "demo";
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return {
    mode: "demo",
    onAuth(cb) { setTimeout(() => cb({ uid, email: "", name: "" }), 0); },
    resetDemo() { ["profile", ...COLLS].forEach((k) => { try { localStorage.removeItem(key(k)); } catch {} }); },
    signIn() {}, signOut() {},
    isAdmin: () => false,
    async getProfile() { return read("profile", null); },
    async createProfile(_u, p) { write("profile", { ...p, status: "approved", kriadu: new Date().toISOString() }); },
    async touch() {
      const p = read("profile", null);
      if (p) { p.ultimuAtivu = new Date().toISOString(); write("profile", p); }
    },
    async list(_u, c) { return read(c, []); },
    async add(_u, c, d) { const a = read(c, []); a.push({ id: id(), ...d }); write(c, a); },
    async update(_u, c, i, d) { write(c, read(c, []).map((x) => (x.id === i ? { ...x, ...d } : x))); },
    async remove(_u, c, i) { write(c, read(c, []).filter((x) => x.id !== i)); },
    async allUsers() { const p = read("profile", null); return p ? [{ id: uid, ...p }] : []; },
    async setStatus() {},
    async allGroup(c) { return (read(c, [])).map((x) => ({ ...x, owner: uid })); }
  };
}

/* ---------------- Firebase mode ---------------- */
async function firebaseStore() {
  const v = "10.12.2", base = `https://www.gstatic.com/firebasejs/${v}/`;
  const { initializeApp } = await import(base + "firebase-app.js");
  const A = await import(base + "firebase-auth.js");
  const F = await import(base + "firebase-firestore.js");
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  // Offline cache: data stays on the phone and syncs when internet returns.
  let db;
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() }); }
  catch { db = F.getFirestore(app); }
  const userDoc = (uid) => F.doc(db, "users", uid);
  const sub = (uid, c) => F.collection(db, "users", uid, c);
  const ts = (x) => (x && x.toDate ? x.toDate().toISOString() : x);
  const clean = (d) => { const o = { ...d }; for (const k in o) o[k] = ts(o[k]); return o; };
  let current = null;
  return {
    mode: "firebase",
    onAuth(cb) { A.onAuthStateChanged(auth, (u) => { current = u; cb(u ? { uid: u.uid, email: u.email, name: u.displayName } : null); }); },
    async signIn() {
      const p = new A.GoogleAuthProvider();
      try { await A.signInWithPopup(auth, p); }
      catch (e) { if (e && e.code === "auth/popup-blocked") await A.signInWithRedirect(auth, p); else throw e; }
    },
    signOut() { return A.signOut(auth); },
    isAdmin: () => !!current && current.email === ADMIN_EMAIL,
    async getProfile(uid) { const s = await F.getDoc(userDoc(uid)); return s.exists() ? clean(s.data()) : null; },
    async createProfile(u, p) {
      await F.setDoc(userDoc(u.uid), {
        ...p, email: u.email || "", status: "pending", role: "farmer",
        kriadu: F.serverTimestamp(), ultimuAtivu: F.serverTimestamp()
      });
    },
    async touch(uid) { try { await F.updateDoc(userDoc(uid), { ultimuAtivu: F.serverTimestamp() }); } catch {} },
    async list(uid, c) { const s = await F.getDocs(sub(uid, c)); return s.docs.map((d) => ({ id: d.id, ...clean(d.data()) })); },
    async add(uid, c, d) { await F.addDoc(sub(uid, c), d); },
    async update(uid, c, i, d) { await F.updateDoc(F.doc(db, "users", uid, c, i), d); },
    async remove(uid, c, i) { await F.deleteDoc(F.doc(db, "users", uid, c, i)); },
    async allUsers() { const s = await F.getDocs(F.collection(db, "users")); return s.docs.map((d) => ({ id: d.id, ...clean(d.data()) })); },
    async setStatus(uid, status) { await F.updateDoc(userDoc(uid), { status }); },
    async allGroup(c) {
      if (!COLLS.includes(c)) return [];
      const s = await F.getDocs(F.collectionGroup(db, c));
      return s.docs.map((d) => ({ id: d.id, owner: d.ref.parent.parent.id, ...clean(d.data()) }));
    }
  };
}

export async function getStore() {
  if (!impl) impl = firebaseConfig ? await firebaseStore() : demoStore();
  return impl;
}
