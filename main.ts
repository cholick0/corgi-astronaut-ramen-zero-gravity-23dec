// Corgi astronaut slurping ramen in zero gravity.
// Deterministic Node-stdlib-only cartoon renderer: SDF shapes painted
// back-to-front with 1px anti-aliasing, PNG encoded via zlib.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024, H = 1024;
const buf = new Float32Array(W * H * 3);
type RGB = [number, number, number];
const C = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const OUT = C("#1c2333");

function blend(x: number, y: number, col: RGB, a: number) {
  if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3, ia = 1 - a;
  buf[i] = buf[i] * ia + col[0] * a;
  buf[i + 1] = buf[i + 1] * ia + col[1] * a;
  buf[i + 2] = buf[i + 2] * ia + col[2] * a;
}
// Paint a shape given by signed distance fn (negative inside) over its bbox.
type Clip = (x: number, y: number) => boolean;
function paint(x0: number, y0: number, x1: number, y1: number,
  sdf: (x: number, y: number) => number, col: RGB, alpha = 1, clip?: Clip) {
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    if (clip && !clip(x, y)) continue;
    const d = sdf(x + 0.5, y + 0.5);
    blend(x, y, col, alpha * Math.min(1, Math.max(0, 0.5 - d)));
  }
}
const ellSdf = (cx: number, cy: number, rx: number, ry: number, rot = 0) => (x: number, y: number) => {
  let dx = x - cx, dy = y - cy;
  if (rot) { const c = Math.cos(-rot), s = Math.sin(-rot); const tx = dx * c - dy * s; dy = dx * s + dy * c; dx = tx; }
  const k = Math.hypot(dx / rx, dy / ry);
  return (k - 1) * Math.min(rx, ry);
};
function ellipse(cx: number, cy: number, rx: number, ry: number, col: RGB, rot = 0, alpha = 1, clip?: Clip) {
  const r = Math.max(rx, ry) + 2;
  paint(cx - r, cy - r, cx + r, cy + r, ellSdf(cx, cy, rx, ry, rot), col, alpha, clip);
}
function ellipseO(cx: number, cy: number, rx: number, ry: number, col: RGB, rot = 0, ow = 7, clip?: Clip) {
  ellipse(cx, cy, rx + ow, ry + ow, OUT, rot, 1, clip);
  ellipse(cx, cy, rx, ry, col, rot, 1, clip);
}
const circ = (cx: number, cy: number, r: number, col: RGB, alpha = 1, clip?: Clip) => ellipse(cx, cy, r, r, col, 0, alpha, clip);
const circO = (cx: number, cy: number, r: number, col: RGB, ow = 7, clip?: Clip) => ellipseO(cx, cy, r, r, col, 0, ow, clip);

function capsule(x1: number, y1: number, x2: number, y2: number, w: number, col: RGB, alpha = 1, clip?: Clip) {
  const vx = x2 - x1, vy = y2 - y1, len2 = vx * vx + vy * vy || 1;
  paint(Math.min(x1, x2) - w - 2, Math.min(y1, y2) - w - 2, Math.max(x1, x2) + w + 2, Math.max(y1, y2) + w + 2,
    (x, y) => { const t = Math.min(1, Math.max(0, ((x - x1) * vx + (y - y1) * vy) / len2)); return Math.hypot(x - x1 - vx * t, y - y1 - vy * t) - w; },
    col, alpha, clip);
}
function capsuleO(x1: number, y1: number, x2: number, y2: number, w: number, col: RGB, ow = 6) {
  capsule(x1, y1, x2, y2, w + ow, OUT); capsule(x1, y1, x2, y2, w, col);
}
function poly(pts: [number, number][], col: RGB, alpha = 1, clip?: Clip) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  paint(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2, (x, y) => {
    let inside = false, dmin = 1e9;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      const vx = xj - xi, vy = yj - yi, t = Math.min(1, Math.max(0, ((x - xi) * vx + (y - yi) * vy) / (vx * vx + vy * vy || 1)));
      dmin = Math.min(dmin, Math.hypot(x - xi - vx * t, y - yi - vy * t));
    }
    return inside ? -dmin : dmin;
  }, col, alpha, clip);
}
function polyO(pts: [number, number][], col: RGB, ow = 7) {
  // outline by stroking edges thick, then fill
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; capsule(a[0], a[1], b[0], b[1], ow, OUT); }
  poly(pts, col);
}
function ring(cx: number, cy: number, r: number, w: number, col: RGB, alpha = 1, a0 = 0, a1 = Math.PI * 2) {
  paint(cx - r - w - 2, cy - r - w - 2, cx + r + w + 2, cy + r + w + 2, (x, y) => {
    let a = Math.atan2(y - cy, x - cx); if (a < a0) a += Math.PI * 2;
    if (a > a1) return 1e3;
    return Math.abs(Math.hypot(x - cx, y - cy) - r) - w;
  }, col, alpha);
}
function rrect(cx: number, cy: number, hw: number, hh: number, r: number, col: RGB, rot = 0, alpha = 1) {
  paint(cx - hw - hh, cy - hw - hh, cx + hw + hh, cy + hw + hh, (x, y) => {
    let dx = x - cx, dy = y - cy;
    if (rot) { const c = Math.cos(-rot), s = Math.sin(-rot); const tx = dx * c - dy * s; dy = dx * s + dy * c; dx = tx; }
    const qx = Math.abs(dx) - (hw - r), qy = Math.abs(dy) - (hh - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }, col, alpha);
}
function rrectO(cx: number, cy: number, hw: number, hh: number, r: number, col: RGB, rot = 0, ow = 7) {
  rrect(cx, cy, hw + ow, hh + ow, r + ow, OUT, rot); rrect(cx, cy, hw, hh, r, col, rot);
}
// wavy noodle strand through control points (catmull-ish sampling)
function strand(pts: [number, number][], w: number, col: RGB, ow = 0) {
  const P: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let t = 0; t < 1; t += 0.08) {
      const t2 = t * t, t3 = t2 * t;
      P.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
              0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
    }
  }
  P.push(pts[pts.length - 1]);
  if (ow) for (let i = 0; i < P.length - 1; i++) capsule(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], w + ow, OUT);
  for (let i = 0; i < P.length - 1; i++) capsule(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], w, col);
}
// tiny 5x7 bitmap font for labels
const FONT: Record<string, string[]> = {
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
  "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};
function text(s: string, cx: number, cy: number, scale: number, col: RGB, rot = 0) {
  const w = s.length * 6 * scale - scale;
  [...s].forEach((ch, ci) => {
    const g = FONT[ch]; if (!g) return;
    g.forEach((row, ry) => [...row].forEach((px, rx) => {
      if (px !== "#") return;
      let dx = -w / 2 + (ci * 6 + rx) * scale, dy = -3.5 * scale + ry * scale;
      if (rot) { const c = Math.cos(rot), sn = Math.sin(rot); const tx = dx * c - dy * sn; dy = dx * sn + dy * c; dx = tx; }
      rrect(cx + dx, cy + dy, scale * 0.55, scale * 0.55, scale * 0.3, col, rot);
    }));
  });
}

// ---------- background: cabin wall ----------
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const t = y / H, i = (y * W + x) * 3;
  buf[i] = 38 + 26 * (1 - t); buf[i + 1] = 52 + 30 * (1 - t); buf[i + 2] = 78 + 34 * (1 - t);
}
// wall panels
for (const px of [40, 300, 560, 820]) capsule(px, 0, px - 30, H, 3, C("#2a3a56"), 0.7);
capsule(0, 880, W, 850, 3, C("#2a3a56"), 0.7);
for (let i = 0; i < 26; i++) { // rivets, deterministic
  const x = (i * 173) % 1000 + 12, y = (i * 311) % 1000 + 12;
  circ(x, y, 5, C("#5b7296")); circ(x - 1.5, y - 1.5, 2, C("#9db4d4"));
}
// soft nebula glows on wall edges
ellipse(90, 120, 260, 170, C("#3d5a8f"), 0.4, 0.35);
ellipse(950, 920, 280, 180, C("#5a3d7a"), -0.4, 0.3);

// ---------- porthole window with Earth ----------
const WX = 690, WY = 345, WR = 292;
circ(WX, WY, WR + 34, C("#141c2c"));                       // shadow rim
circ(WX, WY, WR + 26, C("#8fa3bd"));                       // metal rim
circ(WX, WY, WR + 8, C("#5d718c"));
const winClip: Clip = (x, y) => Math.hypot(x - WX, y - WY) <= WR;
circ(WX, WY, WR, C("#0a1226"));                            // space
// stars in window
let seed = 1234567;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (let i = 0; i < 130; i++) {
  const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (WR - 8);
  const x = WX + Math.cos(a) * r, y = WY + Math.sin(a) * r;
  circ(x, y, rnd() < 0.12 ? 3.2 : 1.8, C("#ffffff"), 0.55 + rnd() * 0.45, winClip);
}
// Earth: big sphere low in the window
const EX = WX - 30, EY = WY + 330, ER = 330;
circ(EX, EY, ER + 14, C("#7fd4ff"), 0.35, winClip);        // atmosphere glow
circ(EX, EY, ER, C("#2e7fe0"), 1, winClip);
ellipse(EX - 130, EY - 190, 130, 62, C("#3fae5a"), -0.5, 1, winClip);  // continents
ellipse(EX + 60, EY - 235, 105, 52, C("#57c46b"), 0.35, 1, winClip);
ellipse(EX + 185, EY - 130, 80, 44, C("#3fae5a"), 0.7, 1, winClip);
ellipse(EX - 215, EY - 90, 70, 40, C("#57c46b"), -0.9, 1, winClip);
ellipse(EX - 60, EY - 120, 46, 26, C("#e8d98a"), 0.3, 1, winClip);     // desert patch
for (const [cx, cy, rx, rot] of [[-170, -250, 90, -0.3], [30, -285, 110, 0.15], [200, -200, 80, 0.5], [-40, -165, 95, -0.1], [140, -95, 70, 0.3]] as const)
  ellipse(EX + cx, EY + cy, rx, 17, C("#ffffff"), rot, 0.92, winClip); // clouds
ellipse(EX + 190, EY - 60, 240, 300, C("#0a2a5e"), 0.4, 0.2, winClip); // terminator shade
ring(WX, WY, WR - 4, 5, C("#bfe6ff"), 0.5, Math.PI * 0.9, Math.PI * 1.55); // glass glint
// rim bolts
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2 + 0.26;
  const x = WX + Math.cos(a) * (WR + 17), y = WY + Math.sin(a) * (WR + 17);
  circO(x, y, 10, C("#c7d5e8"), 3.5); circ(x - 3, y - 3, 3, C("#ffffff"));
}

// ---------- floating zero-g props (behind corgi) ----------
// broth droplets + a runaway narutomaki + spring onion rings
function droplet(x: number, y: number, r: number) {
  circO(x, y, r, C("#f5a83d"), 4); circ(x - r * 0.35, y - r * 0.35, r * 0.32, C("#ffe3ae"));
}
droplet(150, 300, 17); droplet(205, 205, 12); droplet(880, 720, 15); droplet(925, 640, 10); droplet(110, 520, 11);
function narutomaki(x: number, y: number, r: number) {
  circO(x, y, r, C("#ffffff"), 5);
  ring(x, y, r * 0.58, r * 0.2, C("#ff7fa5"));
  circ(x, y, r * 0.2, C("#ff7fa5"));
}
narutomaki(160, 405, 30); narutomaki(905, 800, 24);
ring(250, 130, 15, 6, C("#57c46b")); ring(95, 680, 13, 5.5, C("#57c46b"));
// stray noodle loop drifting top-left
strand([[105, 175], [150, 120], [215, 125], [225, 180], [175, 205], [140, 175]], 7, C("#ffd968"), 3.5);
narutomaki(232, 190, 20);

// ---------- corgi astronaut (tilted, floating) ----------
// local frame: origin at chest, rotate -0.16 rad, translate
const OX = 415, OY = 600, ROT = -0.16;
const L = (x: number, y: number): [number, number] => {
  const c = Math.cos(ROT), s = Math.sin(ROT);
  return [OX + x * c - y * s, OY + x * s + y * c];
};
// tail: fluffy corgi butt wiggle behind suit
{ const [x, y] = L(-195, 130); ellipseO(x, y, 56, 47, C("#e8862e"), ROT + 0.5); const [x2, y2] = L(-218, 118); ellipse(x2, y2, 32, 25, C("#fff3e0"), ROT + 0.5); }
// back leg kicked out (boot)
{ const [a, b] = L(-95, 150), [c2, d] = L(-190, 235); capsuleO(a, b, c2, d, 42, C("#eef2f8"), 7);
  const [x, y] = L(-215, 255); ellipseO(x, y, 58, 40, C("#e84f4f"), ROT - 0.5); ellipse(x, y + 18, 52, 16, C("#ffffff"), ROT - 0.5); }
// front leg bent, boot up
{ const [a, b] = L(70, 155), [c2, d] = L(150, 225); capsuleO(a, b, c2, d, 42, C("#eef2f8"), 7);
  const [x, y] = L(185, 240); ellipseO(x, y, 58, 40, C("#e84f4f"), ROT + 0.35); ellipse(x, y + 18, 52, 16, C("#ffffff"), ROT + 0.35); }
// suit torso: chubby corgi body in white suit
{ const [x, y] = L(0, 55); ellipseO(x, y, 175, 150, C("#f4f7fc"), ROT, 8); }
{ const [x, y] = L(-8, 95); ellipse(x, y, 118, 96, C("#dfe8f4"), ROT); }       // belly shade
{ const [x, y] = L(0, 70); ellipse(x, y, 92, 74, C("#ffffff"), ROT); }          // belly light
// chest control pack with buttons
{ const [x, y] = L(88, 18); rrectO(x, y, 52, 42, 14, C("#b9c9de"), ROT, 6); }
for (const [dx, dy, col] of [[62, 0, "#e84f4f"], [92, -6, "#3fae5a"], [120, 2, "#2e7fe0"], [76, 30, "#f5a83d"], [108, 32, "#8a5fd6"]] as const) {
  const [x, y] = L(dx, dy); circO(x, y, 11, C(col), 3.5);
}
// mission patch
{ const [x, y] = L(-52, 28); circO(x, y, 32, C("#2e7fe0"), 5); circ(x, y + 6, 16, C("#57c46b")); ellipse(x, y - 11, 19, 8, C("#ffffff"), 0, 0.9); }
{ const [x, y] = L(-52, 80); text("ZERO-G", x, y, 3.0, C("#35507a"), ROT); }
// suit stripes + belt
{ const [a, b] = L(-150, 128), [c2, d] = L(150, 128); capsule(a, b, c2, d, 13, C("#e84f4f")); }
{ const [x, y] = L(0, 128); rrectO(x, y, 30, 20, 7, C("#f5c33d"), ROT, 5); }
// backpack + hose
{ const [x, y] = L(-178, -30); rrectO(x, y, 46, 95, 20, C("#cdd9ea"), ROT, 7); }
{ const [x, y] = L(-178, -95); circO(x, y, 17, C("#e84f4f"), 5); }
strand([L(-150, -70), L(-215, -150), L(-150, -215), L(-70, -205)], 15, C("#8fa3bd"), 5);

// left arm reaching for the floating cup
{ const [a, b] = L(-140, 30), [c2, d] = L(-245, 105); capsuleO(a, b, c2, d, 40, C("#f4f7fc"), 7);
  const [x, y] = L(-262, 118); circO(x, y, 34, C("#e84f4f"), 6); }              // glove

// ---------- head inside glass dome ----------
const [HX, HY] = L(10, -185);
// dome behind head
circ(HX, HY - 6, 168, C("#bfe6ff"), 0.34);
ring(HX, HY - 6, 168, 7, C("#dff3ff"), 0.85);
// ears (big corgi triangles) poking up inside dome
for (const s of [-1, 1]) {
  const [ax, ay] = L(10 + s * 62, -268), [bx, by] = L(10 + s * 118, -352), [cx2, cy2] = L(10 + s * 128, -240);
  polyO([[ax, ay], [bx, by], [cx2, cy2]], C("#e8862e"), 7);
  const [ix, iy] = L(10 + s * 88, -272), [jx, jy] = L(10 + s * 110, -322), [kx, ky] = L(10 + s * 116, -256);
  poly([[ix, iy], [jx, jy], [kx, ky]], C("#ffb3c2"));
}
// head
ellipseO(HX, HY, 122, 106, C("#f09a3e"), ROT, 8);
// white blaze + muzzle
{ const [x, y] = L(10, -215); ellipse(x, y, 44, 78, C("#fff6ea"), ROT); }
{ const [x, y] = L(10, -128); ellipseO(x, y, 72, 52, C("#fff6ea"), ROT, 6); }
// cheeks blush
for (const s of [-1, 1]) { const [x, y] = L(10 + s * 88, -150); ellipse(x, y, 26, 15, C("#ff9db0"), ROT, 0.85); }
// eyes: happy, glancing up at the escaping noodles
for (const s of [-1, 1]) {
  const [x, y] = L(10 + s * 52, -205);
  ellipseO(x, y, 17, 22, C("#241a12"), ROT, 3);
  circ(x + 6, y - 8, 6, C("#ffffff")); circ(x - 5, y + 7, 3.5, C("#ffffff"));
  const [bx, by] = L(10 + s * 54, -252); capsule(bx - 18, by + 3, bx, by - 6, 4.5, C("#8a4d16")); capsule(bx, by - 6, bx + 18, by + 3, 4.5, C("#8a4d16"));
}
// nose + open slurping mouth + tongue
{ const [x, y] = L(10, -152); ellipseO(x, y, 24, 16, C("#241a12"), ROT, 4); circ(x - 8, y - 6, 5, C("#ffffff"), 0.85); }
{ const [x, y] = L(10, -108); ellipseO(x, y, 30, 24, C("#7a2e35"), ROT, 5); }
{ const [x, y] = L(10, -88); ellipse(x, y, 19, 13, C("#ff8fa8"), ROT); }
// dome front glints + collar ring
ring(HX, HY - 6, 150, 9, C("#ffffff"), 0.55, Math.PI * 1.05, Math.PI * 1.5);
ring(HX, HY - 6, 168, 10, C("#e84f4f"), 1, Math.PI * 0.12, Math.PI * 0.88);
for (let i = 0; i < 5; i++) { const a = Math.PI * (0.22 + i * 0.14); circO(HX + Math.cos(a) * 168, HY - 6 + Math.sin(a) * 168, 9, C("#f5c33d"), 3.5); }

// ---------- floating ramen cup (left, escaping its noodles) ----------
const CUPX = 152, CUPY = 820, CUPR = 0.06;
polyO([[CUPX - 92, CUPY - 58], [CUPX + 92, CUPY - 58], [CUPX + 66, CUPY + 78], [CUPX - 66, CUPY + 78]], C("#ffffff"), 7);
poly([[CUPX - 92, CUPY - 58], [CUPX + 92, CUPY - 58], [CUPX + 86, CUPY - 14], [CUPX - 86, CUPY - 14]], C("#e84f4f"));
ellipse(CUPX, CUPY - 58, 92, 24, C("#f5a83d"));                                 // broth surface
for (const dx of [-48, -8, 36]) ellipse(CUPX + dx, CUPY - 62, 26, 9, C("#ffd968"), 0.15);
text("RAMEN", CUPX, CUPY + 34, 4.6, C("#e84f4f"), CUPR);
narutomaki(CUPX - 58, CUPY - 78, 21);
circO(CUPX + 88, CUPY - 30, 30, C("#e84f4f"), 6); capsule(CUPX + 66, CUPY - 48, CUPX + 104, CUPY - 20, 6, C("#b93333"));
// noodles escaping upward from cup, looping in zero-g toward the mouth
strand([[CUPX - 30, CUPY - 66], [95, 700], [150, 625], [105, 545], [185, 500], [270, 540]], 8, C("#ffd968"), 4);
strand([[CUPX + 34, CUPY - 66], [215, 715], [175, 640], [250, 585], [330, 600]], 8, C("#ffcf4d"), 4);
narutomaki(338, 602, 19); droplet(268, 528, 12);

// ---------- right arm + chopsticks lifting a noodle bundle to mouth ----------
{ const [a, b] = L(140, 10), [c2, d] = L(255, -70); capsuleO(a, b, c2, d, 40, C("#f4f7fc"), 7); }
const [GX, GY] = L(272, -82);
circO(GX, GY, 36, C("#e84f4f"), 6);                                            // glove
// noodle bundle hanging / floating from chopstick tips toward mouth
const [MX, MY] = L(10, -104);
strand([[GX + 66, GY - 118], [GX + 30, GY - 40], [GX - 40, GY + 6], [MX + 95, MY + 42], [MX + 38, MY + 14], [MX + 6, MY + 2]], 9, C("#ffd968"), 4);
strand([[GX + 84, GY - 96], [GX + 62, GY - 18], [GX - 6, GY + 30], [MX + 110, MY + 66], [MX + 44, MY + 26]], 8, C("#ffcf4d"), 4);
strand([[GX + 52, GY - 132], [GX + 96, GY - 180], [GX + 168, GY - 168], [GX + 196, GY - 104]], 7.5, C("#ffd968"), 4); // runaway loop
narutomaki(GX + 205, GY - 92, 23);
droplet(GX + 150, GY - 205, 13); droplet(GX - 70, GY - 130, 11);
// chopsticks (over glove + noodles)
capsuleO(GX - 26, GY + 30, GX + 78, GY - 138, 8, C("#a8642c"), 4);
capsuleO(GX + 16, GY + 34, GX + 104, GY - 112, 8, C("#c07a38"), 4);
circO(GX, GY, 30, C("#e84f4f"), 6);                                            // glove fingers over sticks
capsule(GX - 24, GY - 8, GX + 22, GY + 16, 7, C("#b93333"));

// runaway boiled egg, bottom right
ellipseO(812, 918, 44, 54, C("#ffffff"), 0.5, 6);
circ(812, 918, 24, C("#f5a83d")); circ(804, 910, 8, C("#ffd968"));
droplet(730, 855, 11);
for (const r of [52, 74]) ring(MX + 6, MY - 2, r, 4.5, C("#ffffff"), 0.75, -0.5, 0.55);
// sparkles of joy around head
for (const [x, y, s] of [[640, 150, 16], [120, 350, 14], [905, 905, 18]] as const) {
  poly([[x, y - s], [x + s * 0.28, y - s * 0.28], [x + s, y], [x + s * 0.28, y + s * 0.28], [x, y + s], [x - s * 0.28, y + s * 0.28], [x - s, y], [x - s * 0.28, y - s * 0.28]], C("#ffe27a"));
}

// ---------- PNG encode ----------
function crc32(data: Buffer): number {
  let table = (crc32 as any)._t as Int32Array;
  if (!table) { table = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c; } (crc32 as any)._t = table; }
  let crc = -1;
  for (const b of data) crc = (crc >>> 8) ^ table[(crc ^ b) & 0xff];
  return (crc ^ -1) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, o = y * (1 + W * 3) + 1 + x * 3;
    raw[o] = Math.max(0, Math.min(255, Math.round(buf[i])));
    raw[o + 1] = Math.max(0, Math.min(255, Math.round(buf[i + 1])));
    raw[o + 2] = Math.max(0, Math.min(255, Math.round(buf[i + 2])));
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outDir = process.env.OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} ${png.length} bytes`);
