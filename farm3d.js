// The farmer's own field in 3D. Plain WebGL, no library, so it stays small and works offline.
// Every bed is one planting: the crop decides the plant, its age decides the size, today's forecast decides the rain.
// Draws only when something moves, to save the battery.

/* ---------- small maths ---------- */
export const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export function lookAt(eye, at) {
  const z = unit(sub(eye, at)), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
export function perspective(tan, aspect, near, far, ox, oy) { // ox, oy move the picture on the screen, to leave room for text
  return new Float32Array([1 / (tan * aspect), 0, 0, 0, 0, 1 / tan, 0, 0, -ox, -oy, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
}
const ortho = (s, near, far) => new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1]);
export const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
export const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const clamp = (v) => Math.max(0, Math.min(1, v));
export const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
function random(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

/* ---------- shapes ---------- */
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]].map(unit);
const ICO_F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
const SPHERE = [];
for (let i = 0; i < 60; i += 3) {
  const [a, b, c] = [ICO[ICO_F[i]], ICO[ICO_F[i + 1]], ICO[ICO_F[i + 2]]];
  const ab = unit(a.map((v, k) => v + b[k])), bc = unit(b.map((v, k) => v + c[k])), ca = unit(c.map((v, k) => v + a[k]));
  SPHERE.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
}
class Mesh {
  constructor() { this.v = []; }
  tri(a, b, c, col, sway = 0, normals = null, up = null) {
    let n = unit(cross(sub(b, a), sub(c, a)));
    if (up && dot(n, up) < 0) n = n.map((x) => -x);
    [a, b, c].forEach((p, i) => this.v.push(...p, ...(normals ? normals[i] : n), ...col, sway * Math.max(0, p[1])));
  }
  quad(a, b, c, d, col, sway, up) { this.tri(a, b, c, col, sway, null, up); this.tri(a, c, d, col, sway, null, up); }
  box(x, y, z, w, hh, d, col, top = col) {
    const [a, b, c, e] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2], t = y + hh;
    this.quad([a, t, c], [b, t, c], [b, t, e], [a, t, e], top, 0, [0, 1, 0]);
    this.quad([a, y, e], [b, y, e], [b, t, e], [a, t, e], col, 0, [0, 0, 1]);
    this.quad([a, y, c], [b, y, c], [b, t, c], [a, t, c], col, 0, [0, 0, -1]);
    this.quad([a, y, c], [a, y, e], [a, t, e], [a, t, c], col, 0, [-1, 0, 0]);
    this.quad([b, y, c], [b, y, e], [b, t, e], [b, t, c], col, 0, [1, 0, 0]);
  }
  // tapered tube, cone or (n = 4) a roof
  tube(x, y, z, r0, r1, hh, n, col, sway = 0, lean = [0, 0], turn = 0, zs = 1) {
    for (let i = 0; i < n; i++) {
      const p = (k, r, yy, l) => { const a = turn + k / n * Math.PI * 2; return [x + Math.cos(a) * r + l * lean[0], yy, z + Math.sin(a) * r * zs + l * lean[1]]; };
      const m = turn + (i + .5) / n * Math.PI * 2, out = [Math.cos(m), .2, Math.sin(m)];
      this.quad(p(i, r0, y, 0), p(i + 1, r0, y, 0), p(i + 1, r1, y + hh, 1), p(i, r1, y + hh, 1), col, sway, out);
      if (r1 > 0) this.tri([x + lean[0], y + hh, z + lean[1]], p(i, r1, y + hh, 1), p(i + 1, r1, y + hh, 1), col, sway, null, [0, 1, 0]);
    }
  }
  ball(x, y, z, rx, ry, rz, col, sway = 0) {
    for (const f of SPHERE) this.tri(...f.map((p) => [x + p[0] * rx, y + p[1] * ry, z + p[2] * rz]), col, sway, f.map((p) => unit([p[0] / rx, p[1] / ry, p[2] / rz])));
  }
  leaf(x, y, z, turn, len, wide, rise, drop, col, sway = .05) {
    const c = Math.cos(turn), s = Math.sin(turn), at = (f, side, yy) => [x + c * f - s * side, y + yy, z + s * f + c * side];
    const mid = at(len * .5, 0, rise), l = at(len * .45, wide / 2, rise * .8), r = at(len * .45, -wide / 2, rise * .8), tip = at(len, 0, rise - drop), base = [x, y, z], light = mix(col, [1, 1, .7], .12);
    this.tri(base, l, mid, col, sway, null, [0, 1, 0]); this.tri(base, mid, r, light, sway, null, [0, 1, 0]);
    this.tri(l, tip, mid, col, sway, null, [0, 1, 0]); this.tri(mid, tip, r, light, sway, null, [0, 1, 0]);
  }
}

/* ---------- plants: g is growth from 0 (new) to 1 (ready to harvest) ---------- */
const C = Object.fromEntries(Object.entries({
  soil: "#6b4027", soil2: "#85532f", wet: "#4d7f7c", stem: "#7a9a45", leaf: "#3f8f3c", dark: "#2b6f38", fresh: "#74b843", pale: "#a6d06a", ripe: "#e0b13c",
  red: "#d8321f", purple: "#5b2a63", wood: "#8a6240", thatch: "#b98b4e", thatch2: "#96703c", wall: "#d9b883", door: "#4b3120", white: "#e8eee4", stone: "#9aa39b", trunk: "#94714d", tank: "#3d7f97"
}).map(([k, v]) => [k, hex(v)]));
const ring = (n, fn, off = 0) => { for (let i = 0; i < n; i++) fn(off + i / n * Math.PI * 2, i); };
const PLANTS = {
  tomate(m, x, y, z, g, r, fruit = C.red, shape = [1, 1]) {
    const k = .3 + .7 * g, tall = 1.15 * k;
    m.tube(x + .05, y, z, .022, .018, 1.25, 4, C.wood);
    m.tube(x, y, z, .03, .02, tall * .8, 5, C.stem, .05);
    for (let i = 0; i < 4; i++) ring(4, (a) => m.leaf(x, y + tall * (.2 + i * .2), z, a, .42 * k * (1 - i * .1), .22 * k, .1, .14, i % 2 ? C.leaf : C.dark), i * .7 + r());
    if (g > .45) ring(5, (a, i) => { const s = .085 * smooth(.4, .9, g); m.ball(x + Math.cos(a) * .2 * k, y + tall * (.28 + .13 * i), z + Math.sin(a) * .2 * k, s * shape[0], s * shape[1], s * shape[0], g > .75 || i < 2 ? fruit : C.pale, .05); }, r() * 6);
  },
  "ai-manas": (m, x, y, z, g, r) => PLANTS.tomate(m, x, y, z, g * .85, r, C.red, [.5, 1.6]),
  beringela: (m, x, y, z, g, r) => PLANTS.tomate(m, x, y, z, g * .9, r, C.purple, [1, 1.7]),
  repolhu(m, x, y, z, g, r) {
    const k = .3 + .7 * g;
    ring(7, (a) => m.leaf(x, y + .02, z, a, .5 * k, .4 * k, .2 * k, .08, C.dark, .02), r() * 6);
    ring(6, (a) => m.leaf(x, y + .06, z, a, .36 * k, .34 * k, .28 * k, .04, C.leaf, .02), r() * 6);
    if (g > .3) m.ball(x, y + .2 * k, z, .23 * k, .21 * k, .23 * k, C.pale, .01);
  },
  mostarda(m, x, y, z, g, r) {
    const k = .35 + .65 * g;
    ring(7, (a, i) => m.leaf(x, y, z, a, .4 * k, .2 * k, (i % 2 ? .42 : .3) * k, .08, i % 2 ? C.fresh : C.leaf), r() * 6);
  },
  batar(m, x, y, z, g, r) {
    const tall = 1.9 * (.25 + .75 * g);
    m.tube(x, y, z, .045, .02, tall, 5, C.stem, .04);
    for (let i = 0; i < 6; i++) m.leaf(x, y + tall * (.12 + i * .13), z, i * 2.5 + r(), .62 * (.4 + .6 * g), .11, .26, .34, i % 2 ? C.leaf : C.fresh, .05);
    if (g > .6) { m.ball(x + .07, y + tall * .5, z, .06, .16, .06, C.ripe, .04); m.tube(x, y + tall, z, .05, 0, .22, 4, C.ripe, .04); }
  },
  hare(m, x, y, z, g, r) {
    const k = .3 + .7 * g, col = mix(C.fresh, C.ripe, smooth(.7, 1, g));
    ring(9, (a, i) => m.leaf(x, y, z, a, .28 * k, .05, (.6 + (i % 3) * .1) * k, .16, col, .09), r() * 6);
  },
  "ai-farina"(m, x, y, z, g, r) {
    const tall = 1.6 * (.25 + .75 * g);
    m.tube(x, y, z, .04, .025, tall, 5, C.trunk, .03);
    for (let i = 0; i < 3; i++) ring(6, (a) => m.leaf(x, y + tall * (.6 + i * .2), z, a, .42, .1, .1, .16, i % 2 ? C.leaf : C.dark, .05), i + r());
  },
  kafe(m, x, y, z, g, r) {
    const k = .4 + .6 * g;
    m.tube(x, y, z, .04, .03, .5 * k, 5, C.trunk);
    [[0, .75, .36], [.12, .5, .4], [-.12, 1.02, .24]].forEach(([dx, yy, s]) => m.ball(x + dx, y + yy * k, z, s * k, s * .8 * k, s * k, C.dark, .02));
    ring(6, (a, i) => m.ball(x + Math.cos(a) * .36 * k, y + (.5 + i * .07) * k, z + Math.sin(a) * .36 * k, .045, .045, .045, C.red, .02), r() * 6);
  },
  nuu(m, x, y, z, g, r) { palm(m, x, y, z, 1.4 + 1.2 * g, r); }
};
for (const id of ["kangkung", "fore-rai", "soya", "fehuk-midar", "seluk"]) PLANTS[id] = PLANTS.mostarda;
function palm(m, x, y, z, tall, r) {
  const lean = [.35, .1];
  m.tube(x, y, z, .12, .07, tall, 6, C.trunk, 0, lean);
  ring(9, (a, i) => m.leaf(x + lean[0], y + tall, z + lean[1], a, 1.25, .3, .28 - (i % 3) * .1, .75, i % 2 ? C.leaf : C.dark, .012), r());
  ring(3, (a) => m.ball(x + lean[0] + Math.cos(a) * .14, y + tall - .1, z + lean[1] + Math.sin(a) * .14, .1, .11, .1, C.wood));
}
function tree(m, x, z, s, r) {
  const y = land(x, z);
  m.tube(x, y, z, .12 * s, .08 * s, .9 * s, 5, C.trunk);
  [[0, 1.5, .75], [.45, 1.2, .5], [-.42, 1.3, .55]].forEach(([dx, yy, q]) => m.ball(x + dx * s, y + yy * s, z + (r() - .5) * .4, q * s, q * .85 * s, q * s, mix(C.dark, C.leaf, r()), .006));
}
/* The flag of Timor-Leste, twice as long as high: red field, yellow triangle to the middle, black triangle to one third,
   and a white star with one point towards the upper corner at the pole. */
const FLAG = { red: hex("#dc241f"), yellow: hex("#ffc726"), black: hex("#141414"), white: hex("#ffffff") };
function flag(m, x, z, tall, size) {
  const y = land(x, z), hh = size / 2, low = y + tall - hh - .06;
  m.tube(x, y, z, .04, .03, tall, 6, C.wood); m.ball(x, y + tall + .03, z, .06, .06, .06, C.ripe);
  const put = (u, v, col, dz) => m.v.push(x + .03 + u * size, low + v * hh, z + dz, 0, 0, 1, ...col, -.1 * u * size);
  const N = 24;
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N, edge = (u, reach) => Math.max(0, .5 * (1 - u / reach));
    const rows = (u) => { const Y = edge(u, .5), K = edge(u, 1 / 3); return [0, .5 - Y, .5 - K, .5 + K, .5 + Y, 1]; };
    const l = rows(a), r = rows(b);
    ["red", "yellow", "black", "yellow", "red"].forEach((name, k) => {
      for (const [u, v] of [[a, l[k]], [b, r[k]], [b, r[k + 1]], [a, l[k]], [b, r[k + 1]], [a, l[k + 1]]]) put(u, v, FLAG[name], 0);
    });
  }
  const cu = 1 / 9, cv = .5, turn = Math.atan2(.5, -2 / 9), star = (i) => { const a = turn + i * Math.PI / 5, q = i % 2 ? .073 : .19; return [cu + Math.cos(a) * q / 2, cv + Math.sin(a) * q]; };
  for (let i = 0; i < 10; i++) for (const [u, v] of [[cu, cv], star(i), star(i + 1)]) put(u, v, FLAG.white, .012);
}
/* Farmers: woven hat, and a tais cloth with stripes. The waving arm is separate because it moves. */
const P = Object.fromEntries(Object.entries({ skin: "#8d5b3d", hair: "#1d1614", shirt: "#f0ead8", blue: "#2f6f9f", trousers: "#3b4250", tais: "#9c1f2b", dark: "#241a1c" }).map(([k, v]) => [k, hex(v)]));
function farmer(m, x, z, woman) {
  if (woman) {
    m.tube(x, .06, z, .2, .17, .7, 9, P.tais);
    [[.16, FLAG.yellow], [.25, P.dark], [.44, FLAG.yellow], [.53, P.dark]].forEach(([yy, col]) => m.tube(x, yy, z, .204 - yy * .04, .202 - yy * .04, .045, 9, col));
  } else for (const s of [-1, 1]) { m.tube(x + s * .09, .06, z, .075, .085, .7, 6, P.trousers); }
  for (const s of [-1, 1]) m.box(x + s * .09, 0, z + .04, .11, .07, .22, P.dark);
  m.tube(x, .74, z, .165, .2, .46, 9, woman ? P.blue : P.shirt); m.ball(x, 1.2, z, .215, .09, .14, woman ? P.blue : P.shirt);
  m.tube(x, 1.22, z, .06, .055, .12, 6, P.skin); m.ball(x, 1.44, z, .125, .15, .13, P.skin); m.ball(x, 1.48, z - .035, .135, .14, .125, P.hair);
  for (const s of [-1, 1]) m.ball(x + s * .046, 1.45, z + .122, .016, .02, .012, P.hair);
  m.tube(x - .03, 1.375, z + .118, .008, .008, .012, 4, P.tais, 0, [.06, 0]);
  m.tube(x, 1.52, z, .36, .03, .22, 12, C.thatch); m.tube(x, 1.5, z, .365, .36, .025, 12, C.thatch2);
  m.tube(x - .3, .78, z + .1, .042, .06, .42, 6, P.skin, 0, [.09, -.08]); m.ball(x - .3, .76, z + .1, .05, .055, .05, P.skin);
  if (woman) { // basket of vegetables on the other arm
    m.tube(x + .3, .78, z + .1, .042, .06, .42, 6, P.skin, 0, [-.09, -.08]);
    m.tube(x, .72, z + .27, .15, .24, .18, 10, C.thatch); m.ball(x - .08, .93, z + .27, .1, .09, .1, C.pale); m.ball(x + .09, .92, z + .3, .075, .075, .075, C.red); m.ball(x + .02, .93, z + .2, .075, .075, .075, C.ripe);
  } else { m.tube(x - .33, 0, z + .14, .02, .02, 1.45, 5, C.wood); m.box(x - .24, 1.38, z + .14, .22, .05, .1, C.stone); } // hoe
}
function wavingArm() {
  const m = new Mesh();
  m.tube(0, 0, 0, .065, .05, .24, 6, P.shirt); m.tube(0, .22, 0, .045, .038, .26, 6, P.skin); m.ball(0, .53, 0, .055, .07, .035, P.skin);
  return m;
}

/* House on posts with a steep thatched roof */
function house(m, x, z) {
  for (const [a, b] of [[-.75, -.55], [.75, -.55], [-.75, .55], [.75, .55]]) m.tube(x + a, 0, z + b, .07, .07, .6, 5, C.wood);
  m.box(x, .55, z, 1.9, .1, 1.5, C.wood); m.box(x, .65, z, 1.55, .85, 1.15, C.wall);
  m.box(x + .1, .65, z + .585, .36, .66, .03, C.door);
  m.tube(x, 1.4, z, 1.6, .5, 1.25, 4, C.thatch, 0, [0, 0], Math.PI / 4, .82); m.tube(x, 2.62, z, .55, .12, .32, 4, C.thatch2, 0, [0, 0], Math.PI / 4, .82);
  for (let i = 0; i < 3; i++) m.box(x + .1, 0, z + 1.25 - i * .17, .45, .16 + i * .17, .17, C.wood);
}
/* Flat by the field, then rice terraces, then mountains */
function land(x, z) {
  const back = smooth(-6.5, -26, z) + smooth(13, 30, Math.abs(x)) * .35;
  if (back <= 0) return 0;
  const hh = back * (8.5 + 3.2 * Math.sin(x * .23 + 1) + 2.2 * Math.sin(x * .51 + z * .3) + 1.2 * Math.cos(z * .55 - x * .2));
  return hh < 2.6 ? Math.floor(hh / .42) * .42 : hh;
}

function buildField(beds, cols, rows, dry) {
  const solid = new Mesh(), far = new Mesh(), spots = [], r = random(7), BW = 2.7, BD = 2.15, GX = 3.25, GZ = 2.75;
  beds.forEach((bed, i) => {
    const x = (i % cols - (cols - 1) / 2) * GX, z = (Math.floor(i / cols) - (rows - 1) / 2) * GZ;
    const wet = bed && bed.crop === "hare";
    solid.box(x, 0, z, BW, .16, BD, C.soil, wet ? C.wet : C.soil2);
    for (let k = 0; k < 3; k++) if (!wet) solid.tube(x - BW / 2 + .12, .15, z + (k - 1) * .68, .001, .001, .001, 3, C.soil);
    if (!wet) for (let k = -1; k <= 1; k++) { // ridges the plants stand on
      const zz = z + k * .68, a = x - BW / 2 + .1, b = x + BW / 2 - .1;
      solid.quad([a, .16, zz + .26], [b, .16, zz + .26], [b, .29, zz], [a, .29, zz], C.soil2, 0, [0, 1, 0]);
      solid.quad([a, .16, zz - .26], [b, .16, zz - .26], [b, .29, zz], [a, .29, zz], C.soil, 0, [0, 1, 0]);
    }
    if (!bed) return;
    const plant = PLANTS[bed.crop] || PLANTS.seluk, big = ["nuu", "kafe"].includes(bed.crop), nx = big ? 2 : 4, nz = big ? 1 : 3;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++)
      plant(solid, x + ((a + .5) / nx - .5) * (BW - .25) + (r() - .5) * .08, wet ? .16 : .27, z + (b - (nz - 1) / 2) * .68, clamp(bed.growth * (.92 + r() * .12)), r);
    spots.push({ bed, at: [x, .5 + (bed.crop === "batar" ? 1.7 : 1.2) * (.4 + .6 * bed.growth), z] });
  });
  const w = cols * GX / 2, d = rows * GZ / 2;
  house(solid, -w + .6, -d - 1.7);
  solid.tube(w - .3, 0, -d - 1.3, .5, .5, .95, 10, C.tank); solid.tube(w - .3, .95, -d - 1.3, .52, .1, .16, 10, C.stone);
  palm(solid, w + 1.1, 0, -d - 1.9, 3.3, r); palm(solid, -w - 1.7, 0, -d - 1.1, 2.7, r);
  tree(solid, 1.2, -d - 2.9, 1.15, r); tree(solid, w + 2.6, -d - .2, 1, r); tree(solid, -w - 2.9, .2, .95, r);
  for (let i = 0; i < 30; i++) { const x = (r() - .5) * 44, z = -9 - r() * 9; tree(solid, x, z, .7 + r() * .6, r); }
  const fx = cols === 2 ? 0 : -GX / 2, fz = d + .02; // stands in the path between the beds
  farmer(solid, fx, fz, false); farmer(solid, -w + 2.6, -d - .75, true);
  flag(solid, w - 2.3, -d - .9, 3.7, 1.7);
  for (const [x, z] of [[-w - .35, d + .35], [w + .35, d + .35], [-w - .35, -d - .1], [w + .35, -d - .1]]) flag(solid, x, z, 1.75, .8);
  for (let i = 0; i < 8; i++) { const x = -w - .35 + i * (2 * w + .7) / 7; solid.box(x, 0, d + .35, .08, .5, .08, C.wood); if (i < 7) solid.box(x + (w + .35) / 7, .34, d + .35, (2 * w + .7) / 7, .05, .04, C.wood); }
  const S = 1.15, straw = hex("#c9a457"), grass = ["#6fa43f", "#5b9238", "#7db04a"].map((c) => mix(hex(c), straw, dry * .75)), forest = hex("#2f6b45"), high = hex("#4d7f6b");
  for (let gx = -36; gx < 36; gx++) for (let gz = -32; gz < 14; gz++) {
    const p = (a, b) => { const x = (gx + a) * S, z = (gz + b) * S; return [x, land(x, z), z]; };
    const [a, b, c, e] = [p(0, 0), p(1, 0), p(1, 1), p(0, 1)], y = (a[1] + c[1]) / 2;
    const col = () => mix(mix(grass[Math.floor(r() * 3)], forest, smooth(2, 5, y)), high, smooth(7, 12, y));
    far.tri(a, b, c, col(), 0, null, [0, 1, 0]); far.tri(a, c, e, col(), 0, null, [0, 1, 0]);
  }
  return { solid, far, spots, farmer: [fx, 1.15, fz] };
}

/* ---------- shaders ---------- */
const VS = `attribute vec3 p,n,c;attribute float w;uniform mat4 vp,lp;uniform vec3 eye;uniform float t;varying vec3 vn,vc;varying vec4 vl;varying float vd;
void main(){vec3 q=p;float s=max(w,0.),f=max(-w,0.);q.x+=sin(t*1.7+p.x*1.3+p.z)*s;q.z+=cos(t*1.3+p.x)*s*.5; // plants: w above 0, flag cloth: w below 0
q.z+=sin(t*4.-p.x*5.)*f;q.y+=sin(t*3.-p.x*4.)*f*.3;gl_Position=vp*vec4(q,1.);vl=lp*vec4(p+n*.04,1.);vn=n+vec3(cos(t*4.-p.x*5.)*7.*f,0.,0.);vc=c;vd=distance(q,eye);}`;
const FS = `precision highp float;varying vec3 vn,vc;varying vec4 vl;varying float vd;uniform sampler2D sm;uniform vec3 sun,sunC,skyC,fogC;uniform float fogD;
float un(vec4 v){return dot(v,vec4(1.,1./255.,1./65025.,1./16581375.));}
void main(){vec3 n=normalize(vn),q=vl.xyz*.5+.5;float s=0.;
for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)s+=step(q.z-.0025,un(texture2D(sm,q.xy+vec2(x,y)*.0008)));s/=9.;
if(q.x<.01||q.x>.99||q.y<.01||q.y>.99||q.z>1.)s=1.;
vec3 a=pow(vc,vec3(2.2));vec3 l=skyC*(.62+.38*n.y)+vec3(.10,.08,.04)*max(0.,-n.y+.3)+sunC*max(0.,dot(n,sun))*s;
vec3 o=pow(a*l,vec3(1./2.2));gl_FragColor=vec4(mix(o,fogC,1.-exp(-pow(vd*fogD,2.2))),1.);}`;
const SVS = "attribute vec3 p;uniform mat4 lp;void main(){gl_Position=lp*vec4(p,1.);}";
const SFS = "precision highp float;void main(){vec4 e=fract(gl_FragCoord.z*vec4(1.,255.,65025.,16581375.));gl_FragColor=e-e.yzww*vec4(1./255.,1./255.,1./255.,0.);}";
const RVS = "attribute vec4 p;uniform mat4 vp;uniform float t;varying float a;void main(){float y=mod(p.y-t*9.,11.);gl_Position=vp*vec4(p.x-y*.06,y+p.w,p.z,1.);a=.42*smoothstep(0.,1.5,y);}";
const RFS = "precision mediump float;varying float a;void main(){gl_FragColor=vec4(.86,.95,1.,1.)*a;}";
export function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
  gl.linkProgram(p);
  return new Proxy(p, { get: (o, k) => (k === "it" ? o : k[0] === "$" ? gl.getAttribLocation(o, k.slice(1)) : gl.getUniformLocation(o, k)) });
}

/* ---------- the scene ----------
   box: element to fill. beds: [{crop, growth 0-1, label: element}]. rain: mm today. Returns false when 3D is not available. */
export function mountFarm(box, { beds, rain = 0, dry = 0, night = false, onTap = null }) {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl", { antialias: true, alpha: true, powerPreference: "low-power" });
  if (!gl) return false;
  box.prepend(canvas);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let fogC, sunC, skyC, falling = 0; // falling: how many drops are drawn
  function sky(mm, dark) {
    const wetSky = mm >= 5;
    box.dataset.sky = dark ? "night" : wetSky ? "rain" : "sun";
    fogC = hex(dark ? "#2b6470" : wetSky ? "#6f9c98" : "#8fc9b4");
    sunC = dark ? [1.15, 1.15, 1.2] : wetSky ? [1.25, 1.25, 1.1] : [2.6, 2.2, 1.5]; skyC = dark ? [.42, .52, .66] : wetSky ? [.62, .74, .76] : [.5, .62, .68];
    falling = mm < 1 ? 0 : Math.round(Math.min(MOST, 120 + mm * 28));
  }
  const MOST = 900;
  sky(rain, night);
  const main = program(gl, VS, FS), shade = program(gl, SVS, SFS), drops = program(gl, RVS, RFS);
  const sun = unit([-.62, .78, .42]);
  const lp = mul(ortho(13, 1, 60), lookAt(sun.map((v) => v * 30), [0, 0, 0]));

  let cols = 0, field = null, buffers = null, spots = [], tex = null;
  function build(wide) {
    const n = Math.max(4, Math.min(6, beds.length)), want = wide ? 3 : 2;
    const c = n === 4 ? 2 : want;
    if (c === cols) return;
    cols = c;
    const list = Array.from({ length: Math.ceil(n / c) * c }, (_, i) => beds[i] || null);
    field = buildField(list, c, list.length / c, dry); spots = field.spots;
    if (buffers) buffers.forEach((b) => gl.deleteBuffer(b.b));
    buffers = [field.solid, field.far, wavingArm()].map((m) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.v), gl.STATIC_DRAW); return { b, n: m.v.length / 10 }; });
    shadow();
  }
  function bind(p, names, buffer) { // names: attribute, size, offset
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
    names.forEach(([k, size, off]) => { const l = p["$" + k]; if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 40, off * 4); });
  }
  function shadow() { // the sun does not move, so shadows are drawn once
    const size = Math.min(2048, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)), fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
    if (tex) gl.deleteTexture(tex);
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, size, size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.viewport(0, 0, size, size); gl.clearColor(1, 1, 1, 1); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shade.it); gl.uniformMatrix4fv(shade.lp, false, lp);
    bind(shade, [["p", 3, 0]], buffers[0].b); gl.drawArrays(gl.TRIANGLES, 0, buffers[0].n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb);
  }
  const r = random(11), lines = [];
  for (let i = 0; i < MOST; i++) { const x = (r() - .5) * 26, y = r() * 11, z = (r() - .6) * 18; lines.push(x, y, z, 0, x, y, z, .34); }
  const rainBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, rainBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.STATIC_DRAW);

  const look = [0, .7, 0]; let zoom = 1, near = null; // near: the crop the camera is close to
  let points = []; // where each crop and the farmer are on the screen
  let yaw = calm ? .42 : .8, target = .42, until = 0, frame = 0, last = 0, time = 0, W = 0, H = 0;
  function draw() {
    const wide = W > 820, aspect = W / H, tan = .3, rows = Math.ceil(Math.max(4, Math.min(6, beds.length)) / cols);
    const need = (cols * 3.25 + (wide ? 2.4 : 1.3)) / 2, dist = Math.max(need / (tan * Math.min(aspect, wide ? .95 : 9)), rows * 5.2) * zoom + 1.6;
    const pitch = wide ? .3 : .36, at = look, eye = [at[0] + Math.sin(yaw) * Math.cos(pitch) * dist, at[1] + Math.sin(pitch) * dist, at[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
    const vp = mul(perspective(tan, aspect, 1, 120, wide ? .36 : 0, wide ? -.2 : -.36), lookAt(eye, at));
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(main.it); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniformMatrix4fv(main.vp, false, vp); gl.uniformMatrix4fv(main.lp, false, lp); gl.uniform1f(main.t, time);
    for (const [k, v] of Object.entries({ eye, sun, sunC, skyC, fogC })) gl.uniform3fv(main[k], v);
    gl.uniform1f(main.fogD, .55 / (dist + 14));
    buffers.forEach((b, i) => {
      if (i === 2) { // the arm turns around the shoulder
        const a = -(.75 + .28 * Math.sin(time * 5)), c = Math.cos(a), s = Math.sin(a), f = field.farmer, move = new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, f[0] + .2, f[1] + .03, f[2], 1]);
        gl.uniformMatrix4fv(main.vp, false, mul(vp, move)); gl.uniformMatrix4fv(main.lp, false, mul(lp, move));
      }
      bind(main, [["p", 3, 0], ["n", 3, 3], ["c", 3, 6], ["w", 1, 9]], b.b); gl.drawArrays(gl.TRIANGLES, 0, b.n);
    });
    if (falling) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.useProgram(drops.it); gl.uniformMatrix4fv(drops.vp, false, vp); gl.uniform1f(drops.t, time);
      gl.bindBuffer(gl.ARRAY_BUFFER, rainBuf); for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
      const l = drops.$p; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 16, 0); gl.drawArrays(gl.LINES, 0, falling * 2); gl.depthMask(true);
    }
    const project = (q) => [0, 1, 3].map((k) => vp[k] * q[0] + vp[4 + k] * q[1] + vp[8 + k] * q[2] + vp[12 + k]);
    points = [...spots, { at: field.farmer }].map((s, i) => { const o = project([s.at[0], s.bed ? .4 : s.at[1], s.at[2]]); return { id: s.bed ? i : "farmer", x: (o[0] / o[2] * .5 + .5) * W, y: (.5 - o[1] / o[2] * .5) * H, r: s.bed ? 60 : 55 }; });
    const placed = [];
    for (const s of [...spots].reverse()) { // labels are real buttons placed over the crops; one that would cover another moves up
      if (!s.bed.label) continue;
      const o = project(s.at);
      const half = s.bed.label.offsetWidth / 2 + 8, x = Math.max(half, Math.min(W - half, (o[0] / o[2] * .5 + .5) * W));
      let y = (.5 - o[1] / o[2] * .5) * H; const hh = s.bed.label.offsetHeight + 8;
      for (const p of placed) if (Math.abs(p.x - x) < p.half + half - 10 && y > p.y - p.hh && y - hh < p.y) y = p.y - p.hh;
      placed.push({ x, y, half, hh });
      s.bed.label.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
  }
  function tick(now) {
    frame = 0;
    if (!canvas.isConnected) { const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); observer.disconnect(); document.removeEventListener("visibilitychange", seen); return; }
    if (gl.isContextLost()) return;
    if (now - last >= 30) { const d = Math.min(.1, (now - last) / 1000); last = now; time += d; const k = calm ? 1 : Math.min(1, d * 4); yaw += (target - yaw) * k;
      const s = near === null ? null : spots[near], goal = s ? [s.at[0], .5, s.at[2]] : [0, .7, 0]; goal.forEach((v, i) => { look[i] += (v - look[i]) * k; }); zoom += ((s ? .55 : 1) - zoom) * k; if (W && buffers) draw(); }
    if (!calm && !document.hidden && now < until) frame = requestAnimationFrame(tick);
  }
  const wake = (ms = 60000) => { until = performance.now() + ms; if (!frame) frame = requestAnimationFrame(tick); };
  const observer = new ResizeObserver(() => {
    W = box.clientWidth; H = box.clientHeight; if (!W || !H) return wake(100);
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    build(W > 820); last = 0; wake();
  });
  observer.observe(box);
  let from = null; // drag sideways to look around; up and down still scrolls the page
  canvas.addEventListener("pointerdown", (e) => { from = { x: e.clientX, y: target, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => { if (!from) return; if (Math.abs(e.clientX - from.x) > 6) from.moved = true; target = Math.max(-.75, Math.min(.95, from.y - (e.clientX - from.x) * .005)); if (calm) yaw = target; wake(); });
  canvas.addEventListener("pointercancel", () => { from = null; });
  canvas.addEventListener("pointerup", (e) => { // a tap, not a drag: open the nearest crop, or Ask AI from the farmer
    const tap = from && !from.moved, r = canvas.getBoundingClientRect(); from = null;
    if (!tap || !onTap) return;
    const hit = points.map((p) => ({ id: p.id, d: Math.hypot(p.x - (e.clientX - r.left), p.y - (e.clientY - r.top)) / p.r })).sort((a, b) => a.d - b.d)[0];
    onTap(hit && hit.d < 1 ? hit.id : -1);
  });
  function seen() { if (!document.hidden) wake(); }
  document.addEventListener("visibilitychange", seen);
  return { focus(i) { near = i; last = 0; wake(); }, sky(mm, dark) { sky(mm, dark); last = 0; wake(); } };
}
