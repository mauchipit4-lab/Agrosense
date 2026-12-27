// Timor-Leste in 3D: every municipality is a block. Its height and colour come from real rain data.
// Plain WebGL with the helpers of farm3d.js. Draws only while something moves.
import { mul, lookAt, perspective, program, hex, mix, unit, cross, sub, smooth } from "./farm3d.js";

const VS = `attribute vec3 p,n;uniform mat4 vp;uniform float h;varying vec3 vn,q;varying float k;
void main(){q=vec3(p.x,p.y*h,p.z);vn=n;k=p.y;gl_Position=vp*vec4(q,1.);}`;
const FS = `precision highp float;varying vec3 vn,q;varying float k;uniform vec3 col;uniform float sea,lit,t;
void main(){if(sea>.5){float w=sin(q.x*1.6+t*.7+sin(q.z*1.1))*sin(q.z*2.1-t*.5);float r=length(q.xz*vec2(.045,.085));
gl_FragColor=vec4(mix(col,vec3(.02,.13,.11),smoothstep(.45,1.15,r))+.018*w,1.);return;}
float d=max(0.,dot(normalize(vn),normalize(vec3(-.5,.85,.45))));vec3 c=pow(col,vec3(2.2))*(.34+.8*d)*mix(.55,1.,k);
gl_FragColor=vec4(pow(c,vec3(1./2.2))+lit*.13,1.);}`;

/* places: { id: { shapes: [{ r: [x,z,...], t: [i,...] }], label: element } }. Returns { set, focus } or false without 3D. */
export function mountMap(box, places, onTap) {
  const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl", { antialias: true, alpha: true, powerPreference: "low-power" });
  if (!gl) return false;
  canvas.setAttribute("aria-hidden", "true");
  box.prepend(canvas);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, p = program(gl, VS, FS);
  const fill = (v) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); return { b, n: v.length / 6 }; };
  const blocks = Object.entries(places).map(([id, { shapes, label }]) => {
    const solid = [], edge = [];
    let size = 0, cx = 0, cz = 0;
    const put = (list, x, y, z, n) => list.push(x, y, z, ...n);
    for (const { r, t } of shapes) {
      const at = (i) => { i = (i * 2) % r.length; return [r[i], -r[i + 1]]; }, n = r.length / 2;
      for (let i = 0; i < t.length; i += 3) {
        const [a, b, c] = [at(t[i]), at(t[i + 1]), at(t[i + 2])], area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
        for (const q of [a, b, c]) { put(solid, q[0], 1, q[1], [0, 1, 0]); cx += q[0] * area / 3; cz += q[1] * area / 3; }
        size += area;
      }
      for (let i = 0; i < n; i++) {
        const a = at(i), b = at(i + 1), out = unit(cross(sub([b[0], 0, b[1]], [a[0], 0, a[1]]), [0, 1, 0]));
        for (const [q, y] of [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]]) put(solid, q[0], y, q[1], out);
        put(edge, a[0], 1.004, a[1], [0, 1, 0]); put(edge, b[0], 1.004, b[1], [0, 1, 0]);
      }
    }
    return { id, label, shapes, mid: [cx / size, cz / size], solid: fill(solid), edge: fill(edge), h: .05, goal: .05, col: hex("#5d7d72"), want: hex("#5d7d72"), lift: 0 };
  });
  const seaBuf = fill([[-60, -40], [60, -40], [60, 40], [-60, -40], [60, 40], [-60, 40]].flatMap(([x, z]) => [x, 0, z, 0, 1, 0]));
  let W = 0, H = 0, chosen = null, yaw = 0, turn = 0, look = [-1.1, .3], aim = [-1.1, .3], first = true, frame = 0, last = 0, time = 0, until = 0, vp = null;
  const wide = () => W > 700;

  function bind({ b }) { gl.bindBuffer(gl.ARRAY_BUFFER, b); [["$p", 0], ["$n", 12]].forEach(([k, off]) => { if (p[k] >= 0) { gl.enableVertexAttribArray(p[k]); gl.vertexAttribPointer(p[k], 3, gl.FLOAT, false, 24, off); } }); }
  const project = (x, y, z) => { const o = [0, 1, 3].map((k) => vp[k] * x + vp[4 + k] * y + vp[8 + k] * z + vp[12 + k]); return [(o[0] / o[2] * .5 + .5) * W, (.5 - o[1] / o[2] * .5) * H, o[2]]; };
  function draw() {
    const aspect = W / H, tan = .3, dist = Math.max((wide() ? 17.8 : 8.4) / (tan * aspect), 21), pitch = .82;
    const eye = [look[0] + Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, look[1] + Math.cos(yaw) * Math.cos(pitch) * dist];
    vp = mul(perspective(tan, aspect, 1, 160, 0, 0), lookAt(eye, [look[0], .8, look[1]]));
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(p.it); gl.uniformMatrix4fv(p.vp, false, vp); gl.uniform1f(p.t, time);
    gl.uniform1f(p.sea, 1); gl.uniform1f(p.h, 1); gl.uniform1f(p.lit, 0); gl.uniform3fv(p.col, [.05, .27, .29]); bind(seaBuf); gl.drawArrays(gl.TRIANGLES, 0, seaBuf.n);
    gl.uniform1f(p.sea, 0);
    for (const b of blocks) {
      const on = b.id === chosen;
      gl.uniform1f(p.h, b.h + b.lift); gl.uniform1f(p.lit, on ? 1 : 0); gl.uniform3fv(p.col, b.col);
      bind(b.solid); gl.drawArrays(gl.TRIANGLES, 0, b.solid.n);
      gl.uniform3fv(p.col, on ? [1, 1, 1] : mix(b.col, [.02, .1, .08], .55)); bind(b.edge); gl.drawArrays(gl.LINES, 0, b.edge.n);
    }
    const placed = []; // labels that would cover another one are hidden; the chosen place comes first
    for (const b of [...blocks].sort((x, y) => (y.id === chosen) - (x.id === chosen) || (y.label.dataset.home === "1") - (x.label.dataset.home === "1"))) {
      const [x, y] = project(b.mid[0], b.h + b.lift, b.mid[1]), w = b.label.offsetWidth / 2 + 3, hh = b.label.offsetHeight + 4;
      const hit = x < w || x > W - w || y < hh || y > H || placed.some((q) => Math.abs(q.x - x) < q.w + w && Math.abs(q.y - y) < hh);
      b.label.style.visibility = hit ? "hidden" : "visible";
      b.label.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
      if (!hit) placed.push({ x, y, w });
    }
  }
  function tick(now) {
    frame = 0;
    if (!canvas.isConnected) { observer.disconnect(); const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); return; }
    if (gl.isContextLost()) return;
    if (now - last >= 30) {
      const d = Math.min(.1, (now - last) / 1000), k = calm ? 1 : Math.min(1, d * 4);
      last = now; time += d; yaw += (turn - yaw) * k;
      look = look.map((v, i) => v + (aim[i] - v) * k);
      for (const b of blocks) { b.h += (b.goal - b.h) * k; b.col = mix(b.col, b.want, k); b.lift += ((b.id === chosen ? .35 : 0) - b.lift) * k; }
      if (W) draw();
    }
    if (!calm && !document.hidden && now < until) frame = requestAnimationFrame(tick);
  }
  const wake = (ms = 20000) => { until = performance.now() + ms; if (!frame) frame = requestAnimationFrame(tick); };
  const observer = new ResizeObserver(() => {
    W = box.clientWidth; H = box.clientHeight; if (!W || !H) return;
    const dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); last = 0; wake();
  });
  observer.observe(box);
  function tapAt(x, y) { // which block is under the finger, nearest first
    let best = null;
    for (const b of blocks) for (const { r, t } of b.shapes) {
      const pts = []; for (let i = 0; i < r.length; i += 2) pts.push(project(r[i], b.h + b.lift, -r[i + 1]));
      for (let i = 0; i < t.length; i += 3) {
        const [a, c, e] = [pts[t[i]], pts[t[i + 1]], pts[t[i + 2]]], s = (m, n) => (n[0] - m[0]) * (y - m[1]) - (n[1] - m[1]) * (x - m[0]);
        const u = s(a, c), v = s(c, e), w = s(e, a);
        if ((u >= 0 && v >= 0 && w >= 0 || u <= 0 && v <= 0 && w <= 0) && (!best || a[2] < best.d)) best = { id: b.id, d: a[2] };
      }
    }
    return best && best.id;
  }
  let from = null; // sideways drag: turn the island on a wide screen, move along it on a phone
  canvas.addEventListener("pointerdown", (e) => { from = { x: e.clientX, turn, aim: aim[0], moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!from) return;
    const d = e.clientX - from.x; if (Math.abs(d) > 6) from.moved = true;
    if (!from.moved) return;
    if (wide()) turn = Math.max(-.7, Math.min(.7, from.turn - d * .003)); else aim[0] = Math.max(-13, Math.min(12, from.aim - d * 17 / W));
    wake();
  });
  canvas.addEventListener("pointercancel", () => { from = null; });
  canvas.addEventListener("pointerup", (e) => {
    const tap = from && !from.moved, r = canvas.getBoundingClientRect(); from = null;
    if (tap && vp) { const id = tapAt(e.clientX - r.left, e.clientY - r.top); if (id) onTap(id); }
  });
  return {
    set(values) { for (const b of blocks) { const v = values[b.id]; b.goal = v ? v.h : .15; b.want = v ? v.col : hex("#5d7d72"); } last = 0; wake(); },
    focus(id) { chosen = id; const b = blocks.find((x) => x.id === id); if (b) { aim = wide() ? [-1.1, .3] : [b.mid[0], .3]; if (first) look = [...aim]; first = false; } last = 0; wake(); }
  };
}
export const shadeOf = (stops, v) => { // colour between fixed points: [[value, "#hex"], ...]
  if (v <= stops[0][0]) return hex(stops[0][1]);
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) return mix(hex(stops[i - 1][1]), hex(stops[i][1]), smooth(stops[i - 1][0], stops[i][0], v));
  return hex(stops[stops.length - 1][1]);
};
