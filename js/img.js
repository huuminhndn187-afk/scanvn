/* Cầu nối giữa giao diện và phần xử lý ảnh chạy nền */
export const MAX_ORIG = 3200, MAX_OUT = 2600, THUMB = 360, FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
let worker, seq = 0; const wait = new Map();
function call(msg, transfer) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url));
    worker.onmessage = ({ data }) => { const w = wait.get(data.id); wait.delete(data.id); if (w) data.error ? w.no(new Error(data.error)) : w.ok(data); };
    worker.onerror = e => { for (const w of wait.values()) w.no(new Error(e.message || 'Lỗi xử lý ảnh')); wait.clear(); worker.terminate(); worker = null; };
  }
  return new Promise((ok, no) => { const id = ++seq; wait.set(id, { ok, no }); worker.postMessage({ ...msg, id }, transfer); });
}
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
/* iOS giữ bộ nhớ canvas rất lâu: thu về 1x1 để trả lại ngay */
export const free = c => { if (c) { c.width = c.height = 1; } };
export function shrink(src, max, sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height) {
  const s = Math.min(1, max / Math.max(sw, sh)), c = canvas(sw * s, sh * s), g = c.getContext('2d', { willReadFrequently: max <= 640 });
  g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height); return c;
}
export const toBlob = (c, q = .9) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Không tạo được ảnh, máy có thể hết bộ nhớ')), 'image/jpeg', q));
export async function loadBlob(b) {
  const url = URL.createObjectURL(b), im = new Image();
  try { im.src = url; await im.decode(); } catch { throw new Error('Không đọc được ảnh này'); } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
  return im;
}
const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer;
let live;
export async function detectVideo(v) {
  const s = 320 / Math.max(v.videoWidth, v.videoHeight), w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
  if (!live) live = canvas(w, h); if (live.width !== w || live.height !== h) { live.width = w; live.height = h; }
  const g = live.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h); const buf = g.getImageData(0, 0, w, h).data.buffer;
  return (await call({ op: 'detect', buf, w, h }, [buf])).quad;
}
export async function detect(src) {
  const c = shrink(src, 640), buf = pixels(c), { width: w, height: h } = c; free(c);
  return (await call({ op: 'detect', buf, w, h }, [buf])).quad;
}
/* Trả về canvas đã nắn phẳng, lọc màu và xoay */
export async function render(src, { quad, rot = 0, filter = 'goc', bright = 50, kind }, maxSide = MAX_OUT) {
  const g = src.getContext('2d'), buf = g.getImageData(0, 0, src.width, src.height).data.buffer;
  const r = await call({ op: 'render', buf, w: src.width, h: src.height, quad, rot, filter, bright, kind, maxSide }, [buf]);
  const c = canvas(r.w, r.h); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.buf), r.w, r.h), 0, 0); return c;
}
/* Ghép hai mặt CCCD lên một trang A4 đúng kích thước thật (300 dpi) */
export function idSheet(front, back) {
  const c = canvas(2480, 3508), g = c.getContext('2d'), w = 1011, h = 638; g.fillStyle = '#fff'; g.fillRect(0, 0, 2480, 3508); g.imageSmoothingQuality = 'high';
  [front, back].forEach((f, i) => { const x = (2480 - w) / 2, y = 620 + i * (h + 260); g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, 36) : g.rect(x, y, w, h); g.clip(); g.drawImage(f, x, y, w, h); g.restore(); });
  return c;
}
let pdfjs;
export async function pdfPages(file, onPage) {
  if (!pdfjs) { pdfjs = await import('../vendor/pdf.min.js'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.js', import.meta.url).href; }
  let doc; const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try { doc = await task.promise; } catch (e) { throw new Error(e.name === 'PasswordException' ? 'File PDF này có mật khẩu, app chưa mở được' : 'Không đọc được file PDF này'); }
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const p = await doc.getPage(i), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(4, 2340 / Math.max(v0.width, v0.height)) }), c = canvas(v.width, v.height);
      await p.render({ canvasContext: c.getContext('2d'), viewport: v, background: '#fff' }).promise; p.cleanup();
      try { await onPage(c, i, doc.numPages); } finally { free(c); }
    }
  } finally { task.destroy(); }
}
