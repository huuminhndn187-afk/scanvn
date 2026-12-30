/* Xử lý ảnh chạy nền: tìm viền giấy, nắn phẳng, bộ lọc, xoay. Không phụ thuộc thư viện nào. */
'use strict';

/* ---------- Tìm viền giấy ----------
   Ảnh thu nhỏ -> làm mờ -> cạnh (Sobel + lọc mảnh) -> đường thẳng (Hough) -> ghép tứ giác, chấm điểm. */
function detectQuad(rgba, w, h, minArea = 0.12) {
  const n = w * h, ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0, j = 0; i < n; i++, j += 4) { ch[0][i] = rgba[j]; ch[1][i] = rgba[j + 1]; ch[2][i] = rgba[j + 2]; }
  const rad = Math.max(1, Math.round(Math.max(w, h) / 240));
  for (let c = 0; c < 3; c++) { blur(ch[c], w, h, rad); blur(ch[c], w, h, rad); }
  const mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; let best = 0;
    for (let c = 0; c < 3; c++) {
      const g = ch[c];
      const a = g[i - w - 1], b = g[i - w], d = g[i - w + 1], e = g[i - 1], f = g[i + 1], p = g[i + w - 1], q = g[i + w], r = g[i + w + 1];
      const X = d + 2 * f + r - a - 2 * e - p, Y = p + 2 * q + r - a - 2 * b - d, m = X * X + Y * Y;
      if (m > best) { best = m; gx[i] = X; gy[i] = Y; }
    }
    mag[i] = Math.sqrt(best);
  }
  // giữ điểm cực đại theo hướng gradient
  const edge = [], cand = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, m = mag[i]; if (m < 10) continue;
    const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]);
    let d = ax > 2.4 * ay ? 1 : ay > 2.4 * ax ? w : (gx[i] * gy[i] > 0 ? w + 1 : w - 1);
    if (m >= mag[i - d] && m > mag[i + d]) { edge.push(i); cand.push(m); }
  }
  if (edge.length < 40) return null;
  const sorted = Float32Array.from(cand).sort();
  const keep = Math.min(sorted.length, Math.round((w + h) * 7));
  const thr = clamp(sorted[sorted.length - keep] * 0.9, 14, 34);
  // Hough
  const NT = 180, diag = Math.ceil(Math.hypot(w, h)), NR = 2 * diag + 1, acc = new Float32Array(NT * NR);
  const cos = [], sin = []; for (let t = 0; t < NT; t++) { cos[t] = Math.cos(t * Math.PI / NT); sin[t] = Math.sin(t * Math.PI / NT); }
  const pts = [], emap = new Uint8Array(n), ang = new Uint8Array(n);
  for (let k = 0; k < edge.length; k++) {
    if (cand[k] < thr) continue;
    const i = edge[k], x = i % w, y = (i / w) | 0;
    let a = Math.round(Math.atan2(gy[i], gx[i]) * NT / Math.PI); a = ((a % NT) + NT) % NT;
    pts.push(x, y, a); emap[i] = 1; ang[i] = a;
    const wt = Math.min(1, 0.4 + cand[k] / 200);
    for (let s = -4; s <= 4; s++) {
      const t = (a + s + NT) % NT, r = Math.round(x * cos[t] + y * sin[t]) + diag;
      acc[t * NR + r] += wt; if (r > 0) acc[t * NR + r - 1] += wt * .5; if (r < NR - 1) acc[t * NR + r + 1] += wt * .5;
    }
  }
  const lines = [], minV = Math.min(w, h) * 0.16, raw = [];
  for (let i = 0; i < acc.length; i++) if (acc[i] > minV) raw.push(i);
  raw.sort((a, b) => acc[b] - acc[a]);
  const sepR = Math.max(w, h) / 45;
  for (const i of raw) {
    const t = (i / NR) | 0, r = i % NR - diag; let ok = true;
    for (const L of lines) {
      let dt = Math.abs(t - L.t), rr = r; if (dt > NT / 2) { dt = NT - dt; rr = -r; }
      if (dt < 7 && Math.abs(rr - L.r) < sepR) { ok = false; break; }
    }
    if (ok) { lines.push({ t, r }); if (lines.length >= 22) break; }
  }
  if (lines.length < 4) return null;
  // tinh chỉnh từng đường bằng bình phương tối thiểu
  for (const L of lines) {
    let [c, s, r] = [cos[L.t], sin[L.t], L.r];
    for (let it = 0; it < 2; it++) {
      let m = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
      for (let k = 0; k < pts.length; k += 3) {
        let da = Math.abs(pts[k + 2] - L.t); if (da > NT / 2) da = NT - da;
        if (da > 14 || Math.abs(pts[k] * c + pts[k + 1] * s - r) > 1.8) continue;
        const x = pts[k], y = pts[k + 1]; m++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y;
      }
      if (m < 12) break;
      const mx = sx / m, my = sy / m, A = xx / m - mx * mx, B = xy / m - mx * my, C = yy / m - my * my;
      const th = 0.5 * Math.atan2(2 * B, A - C) + Math.PI / 2; let nc = Math.cos(th), ns = Math.sin(th);
      if (nc * c + ns * s < 0) { nc = -nc; ns = -ns; }
      if (nc * c + ns * s < 0.985) break;
      c = nc; s = ns; r = mx * c + my * s;
    }
    L.c = c; L.s = s; L.d = r; L.a = Math.atan2(s, c);
  }
  const pairs = [], minSide = Math.min(w, h) * 0.2, adiff = (a, b) => { let d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) if (adiff(lines[i].a, lines[j].a) < 0.6) pairs.push([lines[i], lines[j]]);
  const X = (a, b) => { const D = a.c * b.s - a.s * b.c; return Math.abs(D) < 0.3 ? null : [(a.d * b.s - b.d * a.s) / D, (a.c * b.d - b.c * a.d) / D]; };
  const lum = ch[1]; let best = null, bs = 0; const mrg = Math.max(w, h) * 0.02;
  const cache = new Map();
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    const [a, b] = pairs[i], [c, d] = pairs[j];
    if (a === c || a === d || b === c || b === d) continue;
    if (adiff(a.a, c.a) < 0.9 || adiff(b.a, d.a) < 0.7) continue;
    const q = [X(a, c), X(a, d), X(b, d), X(b, c)];
    if (q.some(p => !p || p[0] < -mrg || p[1] < -mrg || p[0] > w - 1 + mrg || p[1] > h - 1 + mrg)) continue;
    const area = quadArea(q) / n; if (area < minArea || !convex(q)) continue;
    let sum = 0, worst = 1, contrast = 0, bad = false;
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    for (let e = 0; e < 4 && !bad; e++) {
      const p = q[e], r = q[(e + 1) % 4], len = Math.hypot(r[0] - p[0], r[1] - p[1]);
      if (len < minSide) { bad = true; break; }
      const nn = 48, ux = (r[0] - p[0]) / len, uy = (r[1] - p[1]) / len; let nx = -uy, ny = ux;
      if ((cx - p[0]) * nx + (cy - p[1]) * ny < 0) { nx = -nx; ny = -ny; }
      let na = Math.round(Math.atan2(ny, nx) * NT / Math.PI); na = ((na % NT) + NT) % NT;
      let hit = 0, con = 0;
      for (let k = 0; k < nn; k++) {
        const f = (k + .5) / nn, x = p[0] + (r[0] - p[0]) * f, y = p[1] + (r[1] - p[1]) * f; let ok = false;
        for (let o = -2; o <= 2 && !ok; o++) {
          const xx = Math.round(x + nx * o * .8), yy = Math.round(y + ny * o * .8);
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const id = yy * w + xx; if (emap[id]) { let da = Math.abs(ang[id] - na); if (da > NT / 2) da = NT - da; ok = da < 16; }
        }
        if (ok) hit++;
        const st = 4 * rad, xi = Math.round(x + nx * st), yi = Math.round(y + ny * st), xo = Math.round(x - nx * st), yo = Math.round(y - ny * st);
        if (xi >= 0 && yi >= 0 && xi < w && yi < h && xo >= 0 && yo >= 0 && xo < w && yo < h) con += lum[yi * w + xi] - lum[yo * w + xo];
      }
      const sup = hit / nn; sum += sup; worst = Math.min(worst, sup); contrast += Math.max(-1, Math.min(1, con / nn / 40));
    }
    if (bad || worst < 0.3) continue;
    const sup = sum / 4, score = (sup * .7 + worst * .3) * (0.55 + 0.45 * Math.sqrt(Math.min(1, area / .7))) * (1 + 0.18 * contrast / 4);
    if (score > bs) { bs = score; best = { q, sup, worst }; }
  }
  if (!best || best.sup < 0.6) return null;
  return order(best.q).map(p => [clamp((p[0] + .5) / w, 0, 1), clamp((p[1] + .5) / h, 0, 1)]);
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function quadArea(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
function convex(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(z) < 1e-9) return false; if (s && z * s < 0) return false; s = z; } return true; }
/* thứ tự: trên-trái, trên-phải, dưới-phải, dưới-trái */
function order(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const r = [...q].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let k = 0; for (let i = 1; i < 4; i++) if (r[i][0] + r[i][1] < r[k][0] + r[k][1]) k = i;
  return [0, 1, 2, 3].map(i => r[(k + i) % 4]);
}
function blur(a, w, h, r) {
  const t = new Float32Array(a.length), d = 2 * r + 1;
  for (let y = 0; y < h; y++) { const o = y * w; let s = a[o] * r; for (let x = 0; x <= r; x++) s += a[o + Math.min(x, w - 1)];
    for (let x = 0; x < w; x++) { t[o + x] = s / d; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = t[x] * r; for (let y = 0; y <= r; y++) s += t[Math.min(y, h - 1) * w + x];
    for (let y = 0; y < h; y++) { a[y * w + x] = s / d; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
}

/* ---------- Nắn phẳng ---------- */
function outSize(quad, w, h, maxSide, kind) {
  const q = quad.map(p => [p[0] * w, p[1] * h]), D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(D(q[0], q[1]), D(q[3], q[2])), H = Math.max(D(q[0], q[3]), D(q[1], q[2]));
  const full = quad[0][0] < .002 && quad[0][1] < .002 && quad[2][0] > .998 && quad[2][1] > .998;
  const snap = (r) => { if (W >= H) H = W / r; else W = H / r; }, ratio = Math.max(W, H) / Math.min(W, H);
  if (kind === 'card') snap(85.6 / 53.98);
  else if (!full && Math.abs(ratio / Math.SQRT2 - 1) < .13) snap(Math.SQRT2); // gần tỉ lệ A4 thì đưa đúng A4
  const s = Math.min(1, maxSide / Math.max(W, H));
  return [Math.max(8, Math.round(W * s)), Math.max(8, Math.round(H * s))];
}
function warp(src, sw, sh, quad, W, H) {
  const [p0, p1, p2, p3] = quad.map(p => [p[0] * sw, p[1] * sh]);
  const d1x = p1[0] - p2[0], d2x = p3[0] - p2[0], d3x = p0[0] - p1[0] + p2[0] - p3[0], d1y = p1[1] - p2[1], d2y = p3[1] - p2[1], d3y = p0[1] - p1[1] + p2[1] - p3[1];
  const det = d1x * d2y - d2x * d1y, g = (d3x * d2y - d2x * d3y) / det, hh = (d1x * d3y - d3x * d1y) / det;
  const a = p1[0] - p0[0] + g * p1[0], b = p3[0] - p0[0] + hh * p3[0], c = p0[0], d = p1[1] - p0[1] + g * p1[1], e = p3[1] - p0[1] + hh * p3[1], f = p0[1];
  const out = new Uint8ClampedArray(W * H * 4), mx = sw - 1.001, my = sh - 1.001;
  for (let y = 0, o = 0; y < H; y++) {
    const v = (y + .5) / H;
    for (let x = 0; x < W; x++, o += 4) {
      const u = (x + .5) / W, z = 1 / (g * u + hh * v + 1);
      let sx = (a * u + b * v + c) * z - .5, sy = (d * u + e * v + f) * z - .5;
      sx = sx < 0 ? 0 : sx > mx ? mx : sx; sy = sy < 0 ? 0 : sy > my ? my : sy;
      const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, i = (iy * sw + ix) * 4, j = i + sw * 4;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      out[o] = src[i] * w00 + src[i + 4] * w10 + src[j] * w01 + src[j + 4] * w11;
      out[o + 1] = src[i + 1] * w00 + src[i + 5] * w10 + src[j + 1] * w01 + src[j + 5] * w11;
      out[o + 2] = src[i + 2] * w00 + src[i + 6] * w10 + src[j + 2] * w01 + src[j + 6] * w11;
      out[o + 3] = 255;
    }
  }
  return out;
}

/* ---------- Bộ lọc ---------- */
/* Ước lượng độ sáng nền giấy theo ô lưới, bỏ qua chữ, rồi làm mượt */
function background(px, w, h) {
  const cs = Math.max(4, Math.round(Math.max(w, h) / 90)), gw = Math.ceil(w / cs), gh = Math.ceil(h / cs), G = [0, 1, 2].map(() => new Float32Array(gw * gh));
  const L = new Float32Array(gw * gh), st = Math.max(1, cs >> 3);
  for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
    const x0 = cx * cs, y0 = cy * cs, x1 = Math.min(w, x0 + cs), y1 = Math.min(h, y0 + cs); let m = 0;
    for (let y = y0; y < y1; y += st) for (let x = x0, i = (y * w + x0) * 4; x < x1; x += st, i += 4 * st) { const l = px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11; if (l > m) m = l; }
    let r = 0, g = 0, b = 0, k = 0; m *= .92;
    for (let y = y0; y < y1; y += st) for (let x = x0, i = (y * w + x0) * 4; x < x1; x += st, i += 4 * st) if (px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11 >= m) { r += px[i]; g += px[i + 1]; b += px[i + 2]; k++; }
    const c = cy * gw + cx; G[0][c] = r / k; G[1][c] = g / k; G[2][c] = b / k; L[c] = G[0][c] * .3 + G[1][c] * .59 + G[2][c] * .11;
  }
  const s = Float32Array.from(L).sort(), top = s[Math.floor(s.length * .95)], floor = top * .35, O = [0, 1, 2].map(() => new Float32Array(gw * gh)), R = 3;
  // đóng hình thái (nở rồi co): xóa nét chữ khỏi nền nhưng giữ đúng mép bóng đổ
  const pick = (src, val, sign) => { const d = new Int32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let bi = y * gw + x, bv = val(bi) * sign;
      for (let v = Math.max(0, y - R); v <= Math.min(gh - 1, y + R); v++) for (let u = Math.max(0, x - R); u <= Math.min(gw - 1, x + R); u++) { const q = val(v * gw + u) * sign; if (q > bv) { bv = q; bi = v * gw + u; } }
      d[y * gw + x] = src ? src[bi] : bi;
    } return d; };
  const di = pick(null, i => L[i], 1), er = pick(di, i => L[di[i]], -1);
  for (let i = 0; i < er.length; i++) for (let c = 0; c < 3; c++) O[c][i] = Math.max(G[c][er[i]], floor, 8);
  for (let c = 0; c < 3; c++) blur(O[c], gw, gh, 1);
  return { O, gw, gh, cs };
}
const step = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
function applyFilter(px, w, h, filter, bright = 50) {
  const gamma = Math.pow(2, (50 - bright) / 32);
  const tone = (fn) => { const t = new Uint8ClampedArray(1024); for (let i = 0; i < 1024; i++) t[i] = Math.round(255 * Math.pow(clamp(fn(i / 1023), 0, 1), gamma)); return t; };
  if (filter === 'goc') {
    if (bright === 50) return px;
    const t = tone(v => v); for (let i = 0; i < px.length; i += 4) { px[i] = t[px[i] * 1023 / 255 | 0]; px[i + 1] = t[px[i + 1] * 1023 / 255 | 0]; px[i + 2] = t[px[i + 2] * 1023 / 255 | 0]; }
    return px;
  }
  const { O, gw, gh, cs } = background(px, w, h), gray = filter === 'xam' || filter === 'den';
  if (filter === 'net') sharpen(px, w, h, .7);
  const t = tone(filter === 'net' ? v => { v = clamp((v - .1) / .8, 0, 1); return v * .55 + .45 * step(0, 1, v); }
    : filter === 'xam' ? v => (v - .06) / .87
      : filter === 'den' ? v => step(.6 + (50 - bright) / 400, .78 + (50 - bright) / 400, v)
        : v => v / .95);
  const X = new Int32Array(w), FX = new Float32Array(w), row = [0, 1, 2].map(() => new Float32Array(gw));
  for (let x = 0; x < w; x++) { const g = clamp((x + .5) / cs - .5, 0, gw - 1.001); X[x] = Math.min(Math.max(0, gw - 2), g | 0); FX[x] = gw > 1 ? g - X[x] : 0; }
  for (let y = 0, i = 0; y < h; y++) {
    const g = clamp((y + .5) / cs - .5, 0, Math.max(0, gh - 1.001)), iy = g | 0, fy = g - iy, jy = Math.min(gh - 1, iy + 1);
    for (let c = 0; c < 3; c++) for (let k = 0; k < gw; k++) row[c][k] = O[c][iy * gw + k] * (1 - fy) + O[c][jy * gw + k] * fy;
    for (let x = 0; x < w; x++, i += 4) {
      const k = X[x], f = FX[x], k1 = k + 1 < gw ? k + 1 : k;
      const br = row[0][k] * (1 - f) + row[0][k1] * f, bg = row[1][k] * (1 - f) + row[1][k1] * f, bb = row[2][k] * (1 - f) + row[2][k1] * f;
      if (gray) {
        const v = (px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11) / (br * .3 + bg * .59 + bb * .11);
        px[i] = px[i + 1] = px[i + 2] = t[v >= 1 ? 1023 : v * 1023 | 0];
      } else {
        let v = px[i] / br; px[i] = t[v >= 1 ? 1023 : v * 1023 | 0];
        v = px[i + 1] / bg; px[i + 1] = t[v >= 1 ? 1023 : v * 1023 | 0];
        v = px[i + 2] / bb; px[i + 2] = t[v >= 1 ? 1023 : v * 1023 | 0];
      }
    }
  }
  return px;
}
function sharpen(px, w, h, k) {
  const n = w * h, l = new Float32Array(n); for (let i = 0; i < n; i++) l[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11;
  const b = Float32Array.from(l); blur(b, w, h, Math.max(1, Math.round(Math.max(w, h) / 1600)));
  for (let i = 0; i < n; i++) { const d = (l[i] - b[i]) * k, j = i * 4; px[j] += d; px[j + 1] += d; px[j + 2] += d; }
}
function rotate(px, w, h, k) {
  k = ((k % 4) + 4) % 4; if (!k) return { px, w, h };
  const s = new Uint32Array(px.buffer, px.byteOffset, w * h), W = k & 1 ? h : w, H = k & 1 ? w : h, d = new Uint32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[k === 1 ? x * W + (W - 1 - y) : k === 2 ? (H - 1 - y) * W + (W - 1 - x) : (H - 1 - x) * W + y] = s[y * w + x];
  return { px: new Uint8ClampedArray(d.buffer), w: W, h: H };
}
function render(m) {
  const src = new Uint8ClampedArray(m.buf), [W, H] = outSize(m.quad, m.w, m.h, m.maxSide, m.kind);
  const px = applyFilter(warp(src, m.w, m.h, m.quad, W, H), W, H, m.filter, m.bright);
  return rotate(px, W, H, m.rot || 0);
}

if (typeof module !== 'undefined') module.exports = { detectQuad, outSize, warp, applyFilter, rotate, render };
else self.onmessage = ({ data: m }) => {
  try {
    if (m.op === 'detect') self.postMessage({ id: m.id, quad: detectQuad(new Uint8ClampedArray(m.buf), m.w, m.h, m.minArea) });
    else { const r = render(m); self.postMessage({ id: m.id, w: r.w, h: r.h, buf: r.px.buffer }, [r.px.buffer]); }
  } catch (e) { self.postMessage({ id: m.id, error: String(e && e.message || e) }); }
};
