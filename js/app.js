import * as db from './db.js';
import * as im from './img.js';
import { makePdf, ZipWriter, readZip } from './out.js';
import { ic, esc, $, $$, toast, busy, sheet, menu, confirmBox, prompt } from './ui.js';

const app = $('#app'), FILTERS = [['goc', 'Gốc'], ['net', 'Tăng nét'], ['xam', 'Xám'], ['den', 'Đen trắng'], ['bong', 'Khử bóng']];
const pref = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } } };
const iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

/* ---------- Khung màn hình ---------- */
let leave = null, urls = [], fresh = [];
function screen(html, cls = '', onLeave = null) {
  leave?.(); leave = onLeave; const old = urls; urls = fresh; fresh = []; // ảnh của màn hình mới được tạo trước khi gọi hàm này
  app.innerHTML = `<section class="scr ${cls}">${html}</section>`; old.forEach(u => URL.revokeObjectURL(u)); return app.firstElementChild;
}
const url = b => { if (!b) return ''; const u = URL.createObjectURL(b); fresh.push(u); return u; };
const head = (title, sub, left, right = '') => `<header class="head">${left}<div><h1>${esc(title)}</h1>${sub ? `<span>${esc(sub)}</span>` : ''}</div>${right || '<i class="ib"></i>'}</header>`;
const ib = (id, i, label) => `<button class="ib" id="${id}" aria-label="${label}">${ic(i)}</button>`;
const on = (sel, fn, r = app) => { const e = $(sel, r); if (e) e.onclick = fn; return e; };

const p2 = n => String(n).padStart(2, '0');
function when(t) {
  const d = new Date(t), n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), k = Math.round((day(n) - day(d)) / 864e5), hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return k === 0 ? `Hôm nay, ${hm}` : k === 1 ? `Hôm qua, ${hm}` : `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
const autoName = (pre = 'Quét') => { const d = new Date(); return `${pre} ${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()} ${p2(d.getHours())}.${p2(d.getMinutes())}`; };
const newDoc = (name, folder = null) => ({ id: db.uid(), name, folder, created: Date.now(), updated: Date.now(), pages: [] });
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const mb = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1).replace('.', ',')} MB`;
const fname = s => (s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim() || 'Tai lieu').slice(0, 100);
const pickFile = (accept, multiple) => new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.hidden = true; document.body.append(i); i.onchange = () => { ok([...i.files]); i.remove(); }; i.oncancel = () => { ok([]); i.remove(); }; i.click(); });

/* ---------- 1. Trang chủ ---------- */
let folder = null, query = '';
async function home() {
  const [docs, folders] = await Promise.all([db.all('docs'), db.all('folders')]);
  if (folder && !folders.some(f => f.id === folder)) folder = null;
  folders.sort((a, b) => a.name.localeCompare(b.name, 'vi')); docs.sort((a, b) => b.updated - a.updated);
  const thumbs = new Map(await Promise.all(docs.map(async d => [d.id, (await db.get('pages', d.pages[0]))?.thumb])));
  const tip = iOS && !standalone && !pref.get('tip') ? `<div class="tip"><p>Để cài (M) Scan: bấm nút Chia sẻ của Safari, chọn <b>Thêm vào MH chính</b>, rồi mở app từ biểu tượng. Tài liệu quét trong Safari sẽ không tự chuyển sang app đã cài.</p>${ib('notip', 'x', 'Đóng hướng dẫn')}</div>` : '';
  screen(`<header class="top"><h1>Tài liệu</h1>${ib('set', 'gear', 'Cài đặt và sao lưu')}</header>${tip}
    <label class="find">${ic('search', 20)}<input type="search" id="q" aria-label="Tìm tài liệu" placeholder="Tìm theo tên tài liệu" autocomplete="off" value="${esc(query)}"></label>
    <nav class="chips"><button class="chip ${folder ? '' : 'on'}" data-f="">Tất cả</button>${folders.map(f => `<button class="chip ${f.id === folder ? 'on' : ''}" data-f="${esc(f.id)}">${esc(f.name)}</button>`).join('')}<button class="chip" id="addf" aria-label="Tạo thư mục">${ic('plus', 20)}</button></nav>
    <div class="body docs" id="list"></div>
    <footer class="foot"><button class="big line" id="imp">${ic('img', 22)}Nhập</button><button class="big" id="cam">${ic('cam')}Chụp tài liệu</button></footer>`);
  const src = new Map(docs.map(d => [d.id, url(thumbs.get(d.id))]));
  const draw = () => {
    const q = plain(query.trim()), list = docs.filter(d => (!folder || d.folder === folder) && plain(d.name).includes(q));
    $('#list').innerHTML = list.map(d => `<div class="doc"><button data-o="${esc(d.id)}"><span class="th">${src.get(d.id) ? `<img alt="" src="${src.get(d.id)}">` : ''}</span><span class="tx"><b>${esc(d.name)}</b><span>${when(d.updated)}</span><span>${d.pages.length} trang</span></span></button><button class="ib" data-m="${esc(d.id)}" aria-label="Tùy chọn cho ${esc(d.name)}">${ic('more', 22)}</button></div>`).join('')
      || `<div class="empty">${docs.length ? `<h2>Không có tài liệu nào ở đây</h2><p>${q ? 'Thử tìm bằng tên khác.' : 'Chuyển tài liệu vào thư mục này bằng nút ba chấm.'}</p>` : `${ic('cam', 56)}<h2>Chưa có tài liệu</h2><p>Bấm Chụp tài liệu để quét tờ đầu tiên, hoặc Nhập để lấy ảnh và PDF có sẵn.</p>`}</div>`;
  };
  draw();
  $('#q').oninput = e => { query = e.target.value; draw(); };
  $('.chips').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { folder = b.dataset.f || null; home(); } };
  $('#list').onclick = async e => {
    const o = e.target.closest('[data-o]'), m = e.target.closest('[data-m]');
    if (o) pages(o.dataset.o); else if (m) { const d = docs.find(x => x.id === m.dataset.m); await docMenu(d, () => home()); }
  };
  on('#addf', async () => { const n = await prompt('Tạo thư mục', '', 'Tạo'); if (n) { const f = { id: db.uid(), name: n }; await busy('Đang tạo…', () => db.put('folders', f)); folder = f.id; home(); } });
  on('#set', settings); on('#notip', () => { pref.set('tip', '1'); $('.tip').remove(); });
  on('#cam', () => camera({ mode: pref.get('mode', 'one') })); on('#imp', () => importFiles({}));
}

/* ---------- Tùy chọn tài liệu: đổi tên, chuyển, gộp, xuất, xóa ---------- */
async function docMenu(d, done, extra = []) {
  const v = await menu(d.name, [['ren', 'pen', 'Đổi tên'], ['mv', 'folder', 'Chuyển thư mục'], ['mg', 'merge', 'Gộp với tài liệu khác'], ...extra, ['ex', 'share', 'Xuất và chia sẻ'], ['del', 'trash', 'Xóa tài liệu', 1]]);
  if (v === 'ren') { if (await rename(d)) done(); }
  else if (v === 'mv') {
    const fs = await db.all('folders'); fs.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    let t = await menu('Chuyển vào thư mục', [['-', 'x', 'Không để trong thư mục'], ...fs.map(f => [f.id, 'folder', f.name + (f.id === d.folder ? ' (đang ở đây)' : '')]), ['+', 'plus', 'Tạo thư mục mới']]);
    if (!t) return;
    if (t === '+') { const n = await prompt('Tạo thư mục', '', 'Tạo'); if (!n) return; t = db.uid(); await db.put('folders', { id: t, name: n }); }
    d.folder = t === '-' ? null : t; await busy('Đang chuyển…', () => db.put('docs', d)); done();
  } else if (v === 'mg') {
    const others = (await db.all('docs')).filter(x => x.id !== d.id).sort((a, b) => b.updated - a.updated);
    if (!others.length) return toast('Chưa có tài liệu khác để gộp');
    const ids = await sheet(`<h2>Gộp vào "${esc(d.name)}"</h2><p>Các trang được nối vào cuối theo thứ tự bạn chọn. Tài liệu đã chọn sẽ nhập làm một với tài liệu này.</p><div class="menu">${others.map(o => `<label><input type="checkbox" value="${esc(o.id)}"><span>${esc(o.name)} (${o.pages.length} trang)</span></label>`).join('')}</div><div class="row"><button class="big line" style="flex:1" data-v="">Hủy</button><button class="big" data-v="1">Gộp</button></div>`, s => {
      const ord = []; s.onchange = e => { const i = ord.indexOf(e.target.value); if (i >= 0) ord.splice(i, 1); if (e.target.checked) ord.push(e.target.value); }; s.result = x => x ? ord : [];
    });
    if (!ids.length) return;
    for (const id of ids) d.pages.push(...others.find(o => o.id === id).pages);
    d.updated = Date.now(); await busy('Đang gộp…', () => db.putDocs([d], ids)); toast(`Đã gộp, tài liệu có ${d.pages.length} trang`); done();
  } else if (v === 'ex') exportDoc(d.id);
  else if (v === 'del') { if (await confirmBox('Xóa tài liệu?', `"${d.name}" và ${d.pages.length} trang sẽ bị xóa hẳn, không khôi phục được.`, 'Xóa')) { await busy('Đang xóa…', () => db.removeDoc(d)); home(); } }
  else if (v) return v;
}
async function rename(d) { const n = await prompt('Đổi tên tài liệu', d.name); if (!n || n === d.name) return false; d.name = n; await busy('Đang lưu…', () => db.put('docs', d)); return true; }

/* ---------- 2. Chụp ----------
   ctx: { mode:'one'|'multi'|'id', docId?, replace? } */
async function camera(ctx) {
  let stream = null, dead = false, live = null, last = null, since = 0, armed = true, lost = 0, shown = null, shooting = false, queue = Promise.resolve(), pending = 0, count = 0, front = null, torch = false, raf = 0;
  const lockMode = !!ctx.replace;
  let auto = pref.get('auto', '1') === '1';
  const stop = () => { dead = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); document.removeEventListener('visibilitychange', vis); if (front) im.free(front); };
  const s = screen(`<header class="head">${ib('x', 'x', 'Đóng')}${ib('fl', 'bolt', 'Đèn')}<button id="au" style="height:44px;padding:0 12px;display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px">${ic('auto', 22)}<span></span></button></header>
    <div class="stage"><video playsinline muted autoplay></video><canvas></canvas><div class="fl"></div><div class="say" aria-live="polite"><span></span></div></div>
    <div class="modes">${lockMode ? '<button class="on">Chụp lại một trang</button>' : [['one', 'Một trang'], ['multi', 'Nhiều trang'], ['id', 'CCCD']].map(([v, t]) => `<button data-m="${v}">${t}</button>`).join('')}</div>
    <div class="shoot"><button class="last" aria-label="Xem các trang đã chụp"></button><button class="shut" id="sh" aria-label="Chụp"></button><button class="done" id="ok">Xong</button></div>`, 'dark', stop);
  const v = $('video', s), cv = $('canvas', s), g = cv.getContext('2d'), say = t => { const e = $('.say span', s); if (e.textContent !== t) e.textContent = t; e.hidden = !t; };
  const paint = () => {
    $$('[data-m]', s).forEach(b => { const o = b.dataset.m === ctx.mode; b.classList.toggle('on', o); b.setAttribute('aria-pressed', o); });
    $('#au').classList.toggle('on2', auto); $('#au span').textContent = auto ? 'Tự chụp' : 'Chụp tay'; $('#au').setAttribute('aria-pressed', auto);
    $('#ok').style.visibility = $('.last').style.visibility = count && ctx.mode === 'multi' ? '' : 'hidden';
  };
  const start = async () => {
    $('.nocam', s)?.remove(); torch = false; $('#fl').classList.remove('on2');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'Insecure' });
      const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      if (dead) return st.getTracks().forEach(t => t.stop());
      stream = st; v.srcObject = st; await v.play().catch(() => { }); const tr = st.getVideoTracks()[0]; tr.onended = () => { if (!dead) noCam('Camera đã bị ngắt.'); };
      $('#fl').disabled = !tr.getCapabilities?.().torch;
    } catch (e) { if (!dead) noCam(e.name === 'NotAllowedError' ? '(M) Scan chưa được dùng camera. Mở Cài đặt iPhone, tìm Safari (hoặc (M) Scan), mục Camera, chọn Cho phép rồi thử lại.' : e.name === 'Insecure' ? 'Camera chỉ chạy khi mở app bằng địa chỉ https.' : 'Không mở được camera. Có thể app khác đang dùng.'); }
  };
  const noCam = t => { $('.nocam', s)?.remove(); say(''); $('.stage', s).insertAdjacentHTML('beforeend', `<div class="nocam"><p>${esc(t)}</p><button class="big" id="re">Thử lại</button><button class="big line" id="alt">Dùng máy ảnh hoặc ảnh có sẵn</button></div>`); on('#re', start); on('#alt', () => importFiles({ docId: ctx.docId, replace: ctx.replace })); };
  const vis = () => { if (!document.hidden && !dead && stream?.getVideoTracks()[0]?.readyState !== 'live') start(); else if (!document.hidden) v.play().catch(() => { }); };
  document.addEventListener('visibilitychange', vis);
  const dist = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
  const cardMsg = () => front ? 'Đặt mặt sau CCCD vào khung' : 'Đặt mặt trước CCCD vào khung';
  let shotQuad = null;
  const loop = async () => {
    while (!dead) {
      await new Promise(r => setTimeout(r, 90)); if (dead) return;
      if (shooting || document.hidden || v.readyState < 2 || !v.videoWidth || pending > 1) { since = 0; continue; }
      let q; try { q = await im.detectVideo(v); } catch { q = null; } if (dead || shooting) continue;
      const now = performance.now();
      if (!q) { if (++lost > 3) { live = last = null; since = 0; armed = true; } }
      else {
        lost = 0; if (!last || dist(q, last) > .018) since = now; last = q; live = q; if (shotQuad && dist(q, shotQuad) > .14) armed = true;
      }
      say(!live ? (ctx.mode === 'id' ? cardMsg() : 'Đưa tờ giấy vào khung hình') : !armed ? (ctx.mode === 'id' ? cardMsg() : 'Đã chụp. Đổi sang trang tiếp theo') : auto ? 'Đã thấy giấy, giữ yên máy' : 'Đã thấy giấy, bấm chụp');
      if (auto && armed && q && since && now - since > 1000) shoot();
    }
  };
  const drawQuad = () => {
    if (dead) return; raf = requestAnimationFrame(drawQuad); const dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); } g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (!v.videoWidth) return; const k = Math.max(W / v.videoWidth, H / v.videoHeight), ox = (W - v.videoWidth * k) / 2, oy = (H - v.videoHeight * k) / 2;
    if (!live) {
      shown = null; if (ctx.mode === 'id') { const w = W * .84, h = w / 1.586; g.strokeStyle = '#fff'; g.lineWidth = 2; g.setLineDash([10, 8]); g.strokeRect((W - w) / 2, (H - h) / 2, w, h); g.setLineDash([]); } return;
    }
    shown = shown ? shown.map((p, i) => [p[0] + (live[i][0] - p[0]) * .35, p[1] + (live[i][1] - p[1]) * .35]) : live;
    g.beginPath(); shown.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0] * v.videoWidth * k + ox, p[1] * v.videoHeight * k + oy)); g.closePath(); g.fillStyle = 'rgba(255,223,61,.16)'; g.fill(); g.strokeStyle = '#ffdf3d'; g.lineWidth = 3.5; g.lineJoin = 'round'; g.stroke();
  };
  async function shoot() {
    if (shooting || dead || !v.videoWidth || pending > 1) return; shooting = true; armed = false; shotQuad = live; since = 0;
    const fl = $('.fl', s); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go'); navigator.vibrate?.(30);
    const c = im.shrink(v, im.MAX_ORIG), guess = live;
    if (ctx.mode === 'multi') {
      count++; pending++; paint();
      queue = queue.then(async () => {
        try {
          const quad = await im.detect(c).catch(() => null) || guess || im.FULL, r = await store({ canvas: c, quad, rot: 0, filter: defFilter(), bright: 50 }, ctx);
          if (!dead) { const u = url(r.thumb); $('.last').innerHTML = `<img alt="" src="${u}"><i>${count}</i>`; }
        } catch (e) { console.error(e); count--; toast(e.name === 'QuotaExceededError' ? 'Máy hết chỗ lưu, trang vừa chụp chưa được lưu' : 'Trang vừa chụp chưa lưu được, hãy chụp lại', 5000); }
        finally { im.free(c); pending--; if (!dead) paint(); }
      });
      shooting = false; return;
    }
    const quad = await im.detect(c).catch(() => null) || guess || (ctx.mode === 'id' ? [[.06, .3], [.94, .3], [.94, .7], [.06, .7]] : im.FULL);
    if (dead) return im.free(c);
    const draft = { canvas: c, quad, rot: 0, filter: defFilter(), bright: 50 };
    if (ctx.mode !== 'id') return corners(draft, ctx, { retake: () => camera(ctx), back: () => camera(ctx) });
    draft.kind = 'card'; draft.filter = 'goc'; const f = front; front = null; // giữ mặt trước khi rời màn hình
    corners(draft, ctx, {
      title: f ? 'Mặt sau CCCD' : 'Mặt trước CCCD', retake: () => camera({ ...ctx, front: f }), back: () => camera({ ...ctx, front: f }),
      next: () => busy('Đang nắn phẳng…', async () => {
        let card = await im.render(c, draft, 1300); if (card.height > card.width) { const t = await im.render(c, { ...draft, rot: draft.rot + 3 }, 1300); im.free(card); card = t; } im.free(c);
        if (!f) return camera({ ...ctx, front: card });
        const sheetC = im.idSheet(f, card); im.free(f); im.free(card); const again = { ...ctx }; delete again.front;
        filterScreen({ canvas: sheetC, quad: im.FULL, rot: 0, filter: 'goc', bright: 50, kind: 'id' }, again, { back: () => camera(again) });
      })
    });
  }
  if (ctx.front) { front = ctx.front; delete ctx.front; armed = false; shotQuad = null; }
  $('.modes', s).onclick = e => { const b = e.target.closest('[data-m]'); if (!b || b.dataset.m === ctx.mode) return; if (count) return toast('Bấm Xong để lưu các trang vừa chụp trước'); if (front) { im.free(front); front = null; } ctx.mode = b.dataset.m; if (!ctx.docId) pref.set('mode', ctx.mode); armed = true; since = 0; paint(); };
  on('#sh', shoot); on('#au', () => { auto = !auto; since = 0; pref.set('auto', auto ? '1' : '0'); paint(); });
  on('#fl', async () => { try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !torch }] }); torch = !torch; $('#fl').classList.toggle('on2', torch); } catch { toast('Máy này không bật được đèn từ web app'); } });
  const finish = () => busy('Đang lưu các trang…', async () => { await queue; if (ctx.docId) pages(ctx.docId); else home(); });
  on('#ok', finish); on('.last', finish); on('#x', () => { if (count) return finish(); ctx.docId ? pages(ctx.docId) : home(); });
  paint(); say('Đang mở camera…'); $('#fl').disabled = true; drawQuad(); await start(); loop();
}
const defFilter = () => pref.get('filter', 'net');

/* Xử lý ở độ phân giải đầy đủ rồi lưu trang; tạo tài liệu nếu chưa có */
async function store(draft, ctx) {
  const out = await im.render(draft.canvas, draft), proc = await im.toBlob(out, .9), t = im.shrink(out, im.THUMB), thumb = await im.toBlob(t, .8), { width: w, height: h } = out; im.free(out); im.free(t);
  const orig = draft.saved ? null : await im.toBlob(draft.canvas, .92), id = draft.id || ctx.replace || db.uid();
  const page = { id, quad: draft.quad, rot: ((draft.rot % 4) + 4) % 4, filter: draft.filter, bright: draft.bright, kind: draft.kind || null, w, h, thumb };
  const doc = ctx.docId ? await db.get('docs', ctx.docId) : newDoc(ctx.name || autoName(draft.kind === 'id' ? 'CCCD' : 'Quét'), folder);
  if (!doc) throw new Error('Tài liệu này đã bị xóa');
  if (!doc.pages.includes(id)) doc.pages.push(id); doc.updated = Date.now();
  await db.savePage(page, { orig, proc }, doc); ctx.docId = doc.id; askPersist(); return page;
}
let asked = false; const askPersist = () => { if (!asked) { asked = true; navigator.storage?.persist?.().catch(() => { }); } };

/* ---------- Nhập ảnh, PDF ---------- */
async function importFiles(ctx) {
  const files = await pickFile('image/*,application/pdf,.pdf', !ctx.replace); if (!files.length) return;
  const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  if (ctx.replace && isPdf(files[0])) return toast('Hãy chọn một ảnh để thay trang này');
  if (files.length === 1 && !isPdf(files[0])) return busy('Đang đọc ảnh…', async () => {
    const img = await im.loadBlob(files[0]), c = im.shrink(img, im.MAX_ORIG), quad = await im.detect(c) || im.FULL, back = () => ctx.docId ? pages(ctx.docId) : home();
    corners({ canvas: c, quad, rot: 0, filter: defFilter(), bright: 50 }, ctx, { retake: () => importFiles(ctx), retakeLabel: 'Chọn lại', back });
  });
  let bad = 0; if (!ctx.docId) ctx.name = files.length === 1 ? files[0].name.replace(/\.pdf$/i, '') : autoName('Nhập');
  await busy('Đang nhập…', async say => {
    for (const [i, f] of files.entries()) {
      try {
        if (isPdf(f)) await im.pdfPages(f, async (c, n, all) => { say(`Đang nhập ${f.name}: trang ${n}/${all}`); await store({ canvas: c, quad: im.FULL, rot: 0, filter: 'goc', bright: 50 }, ctx); });
        else { say(`Đang nhập ảnh ${i + 1}/${files.length}`); const c = im.shrink(await im.loadBlob(f), im.MAX_ORIG); try { await store({ canvas: c, quad: await im.detect(c) || im.FULL, rot: 0, filter: defFilter(), bright: 50 }, ctx); } finally { im.free(c); } }
      } catch (e) { if (e.name === 'QuotaExceededError') throw e; console.error(e); bad++; if (files.length === 1) toast(e.message, 5000); }
    }
  });
  if (bad && files.length > 1) toast(`${bad} tệp không đọc được, các tệp còn lại đã nhập`, 5000);
  if (ctx.docId) pages(ctx.docId);
}

/* ---------- 3. Chỉnh góc ---------- */
const spin = (p, k) => { k = ((k % 4) + 4) % 4; const [x, y] = p; return k === 0 ? [x, y] : k === 1 ? [1 - y, x] : k === 2 ? [1 - x, 1 - y] : [y, 1 - x]; };
const c01 = v => Math.min(1, Math.max(0, v));
function convex(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(z) < 1e-4 || s && z * s < 0) return false; s = z; } return true; }
function corners(draft, ctx, nav) {
  let box = null, view = null, drag = null;
  const s = screen(`${head(nav.title || 'Chỉnh góc', '', ib('bk', 'back', 'Quay lại'))}
    <div class="stage crop"><canvas></canvas><svg class="ov" role="group" aria-label="Khung cắt"></svg><canvas class="lup" hidden></canvas></div>
    <p class="hint">Kéo các chấm tròn cho khớp mép giấy</p>
    <div class="tools"><button id="au">${ic('auto')}Tự nhận</button><button id="fu">${ic('full')}Toàn ảnh</button><button id="ro">${ic('rot')}Xoay</button></div>
    <footer class="foot"><button class="big line" id="rt">${nav.retakeLabel || 'Chụp lại'}</button><button class="big" id="go">Tiếp tục</button></footer>`, 'dark', () => { removeEventListener('resize', layout); im.free(view); });
  const stage = $('.stage', s), cv = $('canvas', stage), svg = $('svg.ov', s), lup = $('.lup', s);
  function layout() {
    const W = stage.clientWidth, H = stage.clientHeight, odd = draft.rot & 1, iw = odd ? draft.canvas.height : draft.canvas.width, ih = odd ? draft.canvas.width : draft.canvas.height, k = Math.min((W - 40) / iw, (H - 32) / ih), dpr = Math.min(2, devicePixelRatio || 1);
    box = { x: (W - iw * k) / 2, y: (H - ih * k) / 2, w: iw * k, h: ih * k }; cv.width = W * dpr; cv.height = H * dpr;
    if (!view) view = im.shrink(draft.canvas, 1400);
    const g = cv.getContext('2d'), vw = (odd ? box.h : box.w) * dpr, vh = (odd ? box.w : box.h) * dpr; g.translate((box.x + box.w / 2) * dpr, (box.y + box.h / 2) * dpr); g.rotate(draft.rot * Math.PI / 2); g.drawImage(view, -vw / 2, -vh / 2, vw, vh);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); draw();
  }
  const toV = p => { const q = spin(p, draft.rot); return [box.x + q[0] * box.w, box.y + q[1] * box.h]; };
  const fromV = (x, y) => spin([c01((x - box.x) / box.w), c01((y - box.y) / box.h)], 4 - draft.rot);
  function draw() {
    const P = draft.quad.map(toV), f = P.map(p => p.map(n => n.toFixed(1)).join(' ')), ok = convex(draft.quad), col = ok ? '#1f4fd8' : '#ff6b5e';
    svg.innerHTML = `<path fill-rule="evenodd" d="M0 0H${stage.clientWidth}V${stage.clientHeight}H0zM${f.join('L')}z" fill="#15171c" opacity=".5"/><path d="M${f.join('L')}z" fill="none" stroke="${col}" stroke-width="3"/>`
      + P.map((p, i) => { const n = P[(i + 1) % 4]; return `<circle cx="${(p[0] + n[0]) / 2}" cy="${(p[1] + n[1]) / 2}" r="7" fill="${col}" stroke="#fff" stroke-width="2.5"/>`; }).join('') + P.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="13" fill="#fff" stroke="${col}" stroke-width="4"/>`).join('');
    $('#go').disabled = !ok;
  }
  function magnify(p) {
    const S = 224, [x, y] = toV(p); lup.hidden = false; const left = x < stage.clientWidth / 2 && y < 160; lup.style.left = left ? 'auto' : '8px'; lup.style.right = left ? '8px' : 'auto';
    lup.width = lup.height = S; const g = lup.getContext('2d'), c = draft.canvas, z = S / 112 * 2.4 * (draft.rot & 1 ? box.h : box.w) / c.width;
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.save(); g.translate(S / 2, S / 2); g.rotate(draft.rot * Math.PI / 2); g.scale(z, z); g.translate(-p[0] * c.width, -p[1] * c.height); g.drawImage(c, 0, 0);
    g.beginPath(); draft.quad.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0] * c.width, q[1] * c.height)); g.closePath(); g.lineWidth = 3 / z; g.strokeStyle = '#1f4fd8'; g.stroke(); g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(S / 2 - 14, S / 2); g.lineTo(S / 2 + 14, S / 2); g.moveTo(S / 2, S / 2 - 14); g.lineTo(S / 2, S / 2 + 14); g.stroke();
  }
  svg.onpointerdown = e => {
    const r = svg.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, P = draft.quad.map(toV), D = P.map((p, i) => ({ t: 'c', i, d: Math.hypot(p[0] - x, p[1] - y) })).concat(P.map((p, i) => { const n = P[(i + 1) % 4]; return { t: 'e', i, d: Math.hypot((p[0] + n[0]) / 2 - x, (p[1] + n[1]) / 2 - y) + 8 }; })).sort((a, b) => a.d - b.d)[0];
    if (D.d > 48 || drag) return; e.preventDefault(); svg.setPointerCapture(e.pointerId); drag = { ...D, x, y, P, id: e.pointerId }; if (D.t === 'c') magnify(draft.quad[D.i]);
  };
  svg.onpointermove = e => {
    if (!drag || e.pointerId !== drag.id) return; const r = svg.getBoundingClientRect(), dx = e.clientX - r.left - drag.x, dy = e.clientY - r.top - drag.y;
    for (const i of drag.t === 'c' ? [drag.i] : [drag.i, (drag.i + 1) % 4]) draft.quad = draft.quad.map((q, k) => k === i ? fromV(drag.P[i][0] + dx, drag.P[i][1] + dy) : q);
    draw(); if (drag.t === 'c') magnify(draft.quad[drag.i]);
  };
  svg.onpointerup = svg.onpointercancel = () => { drag = null; lup.hidden = true; };
  on('#au', () => busy('Đang tìm viền giấy…', async () => { const q = await im.detect(draft.canvas); if (q) { draft.quad = q; draw(); } else toast('Không thấy rõ viền giấy, hãy kéo các góc bằng tay'); }));
  on('#fu', () => { draft.quad = im.FULL; draw(); }); on('#ro', () => { draft.rot = (draft.rot + 1) % 4; layout(); });
  on('#bk', () => { im.free(draft.canvas); nav.back(); }); on('#rt', () => { const c = draft.canvas; nav.retake(); if (nav.retakeLabel !== 'Chọn lại') im.free(c); });
  on('#go', () => nav.next ? nav.next() : filterScreen(draft, ctx, { back: () => corners(draft, ctx, nav) }));
  addEventListener('resize', layout); layout();
}

/* ---------- 4. Bộ lọc ---------- */
async function filterScreen(draft, ctx, nav) {
  const doc = ctx.docId ? await db.get('docs', ctx.docId) : null, idx = draft.id || ctx.replace ? doc.pages.indexOf(draft.id || ctx.replace) + 1 : (doc?.pages.length || 0) + 1;
  let dead = false, running = false, again = false; const small = im.shrink(draft.canvas, 1500), tiny = im.shrink(small, 420);
  const s = screen(`${head('Bộ lọc', `Trang ${idx}`, ib('bk', 'back', 'Quay lại'), ib('ro', 'rot', 'Xoay trang'))}<div class="pv"></div>
    <div class="pan"><div class="fs">${FILTERS.map(([k, n]) => `<button data-k="${k}"><span></span>${n}</button>`).join('')}</div>
    <label class="br">${ic('sun', 22)}Độ sáng<input type="range" id="lv" min="0" max="100" value="${draft.bright}"></label>
    <div class="row">${doc && doc.pages.length > (draft.id || ctx.replace ? 1 : 0) ? '<button class="big line" id="all" style="font-size:14px">Áp dụng mọi trang</button>' : ''}<button class="big" id="sv">Lưu trang</button></div></div>`, 'soft', () => { dead = true; im.free(small); im.free(tiny); });
  const mark = () => $$('.fs button', s).forEach(b => { const o = b.dataset.k === draft.filter; b.classList.toggle('on', o); b.setAttribute('aria-pressed', o); });
  const show = async () => { // chỉ dựng bản mới nhất khi người dùng kéo nhanh
    if (running) { again = true; return; } running = true;
    try { do { again = false; const c = await im.render(small, draft, 1200); if (dead) return im.free(c); const pv = $('.pv', s); im.free($('canvas', pv)); pv.replaceChildren(c); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Xem trước trang'); } while (again); }
    catch (e) { console.error(e); toast('Không dựng được ảnh xem trước'); } finally { running = false; }
  };
  const thumbs = async () => { for (const [k] of FILTERS) { const c = await im.render(tiny, { ...draft, filter: k, bright: 50 }, 170).catch(() => null); if (dead || !c) return; $(`[data-k="${k}"] span`, s)?.replaceChildren(c); } };
  $('.fs', s).onclick = e => { const b = e.target.closest('[data-k]'); if (b) { draft.filter = b.dataset.k; mark(); show(); } };
  $('#lv').oninput = e => { draft.bright = +e.target.value; show(); };
  on('#ro', () => { draft.rot = (draft.rot + 1) % 4; show().then(thumbs); }); on('#bk', () => nav.back());
  const save = (everyone) => busy('Đang lưu trang…', async say => {
    const isNew = !draft.id && !ctx.replace; await store(draft, ctx); if (draft.kind !== 'id') pref.set('filter', draft.filter);
    if (everyone) {
      const d = await db.get('docs', ctx.docId), rest = d.pages.filter(p => p !== (draft.id || ctx.replace)).slice(0, isNew ? -1 : undefined); let n = 0;
      for (const id of rest) { say(`Đang áp dụng ${++n}/${rest.length}`); await redo(id, { filter: draft.filter, bright: draft.bright }); }
    }
    im.free(draft.canvas); pages(ctx.docId);
  });
  on('#sv', () => save(false)); on('#all', () => save(true)); mark(); await show(); if (!dead) thumbs();
}
/* Dựng lại một trang đã lưu từ ảnh gốc với thiết lập mới */
async function openPage(id) {
  const [p, b] = await Promise.all([db.get('pages', id), db.blob(id, 'orig')]); if (!p || !b) throw new Error('Không tìm thấy ảnh gốc của trang này');
  const img = await im.loadBlob(b); return { ...p, thumb: undefined, saved: true, canvas: im.shrink(img, im.MAX_ORIG) };
}
async function redo(id, change) {
  const d = await openPage(id); Object.assign(d, change);
  try { const out = await im.render(d.canvas, d), proc = await im.toBlob(out, .9), t = im.shrink(out, im.THUMB), thumb = await im.toBlob(t, .8); const { canvas, saved, ...page } = d; await db.savePage({ ...page, rot: ((d.rot % 4) + 4) % 4, w: out.width, h: out.height, thumb }, { proc }); im.free(out); im.free(t); }
  finally { im.free(d.canvas); }
}

/* ---------- 5. Các trang ---------- */
async function pages(docId, sel = new Set()) {
  const doc = await db.get('docs', docId); if (!doc) return home();
  const list = await Promise.all(doc.pages.map(id => db.get('pages', id))); sel = new Set([...sel].filter(i => doc.pages.includes(i)));
  const top = $('.scr[data-doc]')?.dataset.doc === docId ? $('.pages')?.scrollTop || 0 : 0;
  const s = screen(`${head(doc.name, `${doc.pages.length} trang`, ib('bk', 'back', 'Quay lại'), ib('mo', 'more', 'Tùy chọn tài liệu'))}
    <div class="body pages">${list.map((p, i) => `<button class="pg" data-p="${esc(doc.pages[i])}"><span class="th">${p ? `<img alt="Trang ${i + 1}" src="${url(p.thumb)}">` : ''}</span><b>${i + 1}</b></button>`).join('')}<button class="pg add" id="add"><span class="th">${ic('plus', 30)}Thêm trang</span></button></div>
    <p class="hint note">Chạm để chọn, giữ và kéo để đổi thứ tự</p>
    <div class="pan" style="padding:8px 16px var(--d);gap:8px"><div class="tools" style="padding:0">${[['vw', 'eye', 'Xem'], ['ed', 'pen', 'Sửa'], ['rt', 'cam', 'Chụp lại'], ['ro', 'rot', 'Xoay'], ['de', 'trash', 'Xóa']].map(([k, i, t]) => `<button id="${k}">${ic(i)}${t}</button>`).join('')}</div><div class="row"><button class="big" id="ex">${ic('share')}Xuất và chia sẻ</button></div></div>`, 'soft');
  s.dataset.doc = docId; const grid = $('.pages', s); grid.scrollTop = top;
  const one = () => [...sel][0], paint = () => { $$('[data-p]', s).forEach((b, i) => { const o = sel.has(b.dataset.p); b.classList.toggle('on', o); b.setAttribute('aria-pressed', o); $('b', b).textContent = i + 1; }); $('#vw').disabled = $('#ed').disabled = $('#rt').disabled = sel.size !== 1; $('#ro').disabled = $('#de').disabled = !sel.size; $('#ex').disabled = !doc.pages.length; };
  paint();
  // kéo để đổi thứ tự
  let hold = 0, dragEl = null, moved = false, sx = 0, sy = 0, edge = 0;
  const endDrag = async () => { clearTimeout(hold); cancelAnimationFrame(edge); edge = 0; if (!dragEl) return; dragEl.classList.remove('drag'); dragEl = null; moved = true; setTimeout(() => { moved = false; }, 60); const ids = $$('[data-p]', grid).map(b => b.dataset.p); if (ids.join() !== doc.pages.join()) { doc.pages = ids; doc.updated = Date.now(); paint(); await busy('Đang lưu…', () => db.put('docs', doc)); } };
  const over = (x, y) => { const t = document.elementFromPoint(x, y)?.closest('[data-p]'); if (t && t !== dragEl && t.parentNode === grid) { const a = [...grid.children]; a.indexOf(t) > a.indexOf(dragEl) ? t.after(dragEl) : t.before(dragEl); } };
  grid.onpointerdown = e => { const b = e.target.closest('[data-p]'); if (!b || !e.isPrimary) return; sx = e.clientX; sy = e.clientY; clearTimeout(hold); hold = setTimeout(() => { dragEl = b; b.classList.add('drag'); navigator.vibrate?.(20); }, 350); };
  grid.onpointermove = e => {
    if (!dragEl) { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 9) clearTimeout(hold); return; }
    const x = e.clientX, y = e.clientY; over(x, y); cancelAnimationFrame(edge); const r = grid.getBoundingClientRect(), v = y < r.top + 50 ? -7 : y > r.bottom - 50 ? 7 : 0;
    if (v) { const go = () => { if (!dragEl) return; grid.scrollTop += v; over(x, y); edge = requestAnimationFrame(go); }; edge = requestAnimationFrame(go); }
  };
  grid.onpointerup = grid.onpointercancel = grid.onpointerleave = endDrag; grid.addEventListener('touchmove', e => { if (dragEl) e.preventDefault(); }, { passive: false }); grid.oncontextmenu = e => e.preventDefault();
  grid.onclick = e => { const b = e.target.closest('[data-p]'); if (!b || moved || dragEl) return; const id = b.dataset.p; sel.has(id) ? sel.delete(id) : sel.add(id); paint(); };
  on('#bk', home); on('#add', async () => { const v = await menu('Thêm trang', [['c', 'cam', 'Chụp bằng camera'], ['i', 'img', 'Nhập ảnh hoặc PDF']]); if (v === 'c') camera({ mode: 'multi', docId }); else if (v === 'i') importFiles({ docId }); });
  on('#ex', () => exportDoc(docId)); on('#vw', () => viewer(one()));
  on('#ed', () => busy('Đang mở trang…', async () => { const id = one(), d = await openPage(id); corners(d, { docId }, { back: () => pages(docId, new Set([id])), retake: () => retake(id) }); }));
  const retake = id => camera({ mode: 'one', docId, replace: id }); on('#rt', () => retake(one()));
  on('#ro', () => busy('Đang xoay…', async say => { let n = 0; for (const id of sel) { if (sel.size > 1) say(`Đang xoay ${++n}/${sel.size}`); await redo(id, { rot: (await db.get('pages', id)).rot + 1 }); } doc.updated = Date.now(); await db.put('docs', doc); await pages(docId, sel); }));
  on('#de', async () => {
    const n = sel.size; if (n === doc.pages.length) { if (await confirmBox('Xóa cả tài liệu?', 'Bạn đang chọn mọi trang. Tài liệu sẽ bị xóa hẳn, không khôi phục được.', 'Xóa')) { await busy('Đang xóa…', () => db.removeDoc(doc)); home(); } return; }
    if (await confirmBox(`Xóa ${n} trang?`, 'Trang đã xóa không khôi phục được.', 'Xóa')) { const ids = [...sel]; doc.pages = doc.pages.filter(p => !sel.has(p)); doc.updated = Date.now(); await busy('Đang xóa…', () => db.removePages(doc, ids)); pages(docId); }
  });
  on('#mo', async () => {
    const i = sel.size === 1 ? doc.pages.indexOf(one()) : -1, v = await docMenu(doc, () => pages(docId, sel), [sel.size && sel.size < doc.pages.length && ['sp', 'split', `Tách ${sel.size} trang đã chọn thành tài liệu mới`], i > 0 && ['lt', 'left', 'Chuyển trang lên trước'], i >= 0 && i < doc.pages.length - 1 && ['gt', 'right', 'Chuyển trang ra sau']]);
    if (v === 'sp') { const n = await prompt('Tên tài liệu mới', `${doc.name} (tách)`, 'Tách'); if (!n) return; const d = newDoc(n, doc.folder); d.pages = doc.pages.filter(p => sel.has(p)); doc.pages = doc.pages.filter(p => !sel.has(p)); doc.updated = Date.now(); await busy('Đang tách…', () => db.putDocs([doc, d])); toast(`Đã tách ${d.pages.length} trang`); pages(d.id); }
    else if (v === 'lt' || v === 'gt') { const j = v === 'lt' ? i - 1 : i + 1; [doc.pages[i], doc.pages[j]] = [doc.pages[j], doc.pages[i]]; doc.updated = Date.now(); await db.put('docs', doc); pages(docId, sel); }
  });
}
async function viewer(id) {
  const b = await db.blob(id, 'proc'); if (!b) return toast('Không mở được trang'); const u = URL.createObjectURL(b), d = document.createElement('div'); d.className = 'view';
  d.innerHTML = `<header class="head"><button class="ib" aria-label="Đóng">${ic('x')}</button><div><span>Chạm vào trang để phóng to hoặc thu nhỏ</span></div><i class="ib"></i></header><div class="sc"><img alt="Trang tài liệu" src="${u}"></div>`; document.body.append(d);
  $('button', d).onclick = () => { d.remove(); URL.revokeObjectURL(u); }; $('button', d).focus();
  $('img', d).onclick = e => { const r = e.target.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height, sc = $('.sc', d); if (d.classList.toggle('z')) { sc.scrollLeft = e.target.offsetWidth * fx - sc.clientWidth / 2; sc.scrollTop = e.target.offsetHeight * fy - sc.clientHeight / 2; } };
}

/* ---------- 6. Xuất và chia sẻ ---------- */
async function exportDoc(docId) {
  const doc = await db.get('docs', docId), first = await db.get('pages', doc.pages[0]); let files = null, job = 0; const o = { type: 'pdf', paper: pref.get('paper', 'a4'), size: pref.get('size', 'mid') };
  const seg = (k, items) => `<div class="seg" data-g="${k}">${items.map(([v, t]) => `<button data-s="${v}">${t}</button>`).join('')}</div>`;
  const s = screen(`${head('Xuất và chia sẻ', '', ib('bk', 'back', 'Quay lại'))}<div class="body"><div class="out"><span class="th"><img alt="" src="${url(first?.thumb)}"></span><div class="tx"><b></b><span id="inf"></span><button id="rn">Đổi tên</button></div></div>
    <div class="fld">Định dạng${seg('type', [['pdf', 'PDF'], ['jpg', 'Ảnh JPG']])}</div><div class="fld" id="pa">Khổ giấy${seg('paper', [['a4', 'A4'], ['fit', 'Vừa khít trang']])}</div><div class="fld">Dung lượng${seg('size', [['low', 'Nhỏ'], ['mid', 'Vừa'], ['max', 'Nét nhất']])}</div></div>
    <footer class="foot col">${iOS ? '<p class="note"><b>Chia sẻ</b> để gửi Zalo, Mail, AirDrop. <b>Lưu vào Tệp</b> để cất trong iPhone hoặc iCloud.</p>' : ''}<div class="row"><button class="big" id="sh">${ic('share')}Chia sẻ</button></div><div class="row"><button class="big line" id="dl" style="flex:1">${ic('file', 22)}Lưu vào Tệp</button></div></footer>`, '', () => { job = -1; });
  // chuẩn bị file trước: iOS chỉ cho mở bảng chia sẻ ngay trong cú chạm
  const build = async () => {
    const me = ++job; files = null; paint(); const SZ = { low: [1240, .55], mid: [1754, .75] }[o.size], out = []; $('#inf').textContent = 'Đang chuẩn bị file…';
    try {
      for (const [i, id] of doc.pages.entries()) {
        if (doc.pages.length > 3) $('#inf').textContent = `Đang chuẩn bị trang ${i + 1}/${doc.pages.length}…`;
        const [p, b] = await Promise.all([db.get('pages', id), db.blob(id, 'proc')]); if (me !== job) return; if (!p || !b) throw new Error('Thiếu dữ liệu trang ' + (i + 1));
        if (!SZ || Math.max(p.w, p.h) <= SZ[0] && b.size < 2e5) { out.push({ blob: b, w: p.w, h: p.h }); continue; }
        const c = im.shrink(await im.loadBlob(b), SZ[0]), nb = await im.toBlob(c, SZ[1]); out.push(nb.size < b.size ? { blob: nb, w: c.width, h: c.height } : { blob: b, w: p.w, h: p.h }); im.free(c); if (me !== job) return;
      }
      const n = fname(doc.name);
      files = o.type === 'pdf' ? [new File([makePdf(out, doc.name, o.paper)], n + '.pdf', { type: 'application/pdf' })] : out.map((x, i) => new File([x.blob], out.length > 1 ? `${n} - ${p2(i + 1)}.jpg` : n + '.jpg', { type: 'image/jpeg' }));
      $('#inf').textContent = `${doc.pages.length} trang, ${mb(files.reduce((a, f) => a + f.size, 0))}`; paint();
    } catch (e) { if (me === job) { console.error(e); $('#inf').textContent = 'Chưa tạo được file'; toast(e.message, 5000); } }
  };
  const paint = () => { $('.out b', s).textContent = `${doc.name}.${o.type}`; $('#pa').hidden = o.type !== 'pdf'; $$('[data-s]', s).forEach(b => { const x = o[b.parentNode.dataset.g] === b.dataset.s; b.classList.toggle('on', x); b.setAttribute('aria-pressed', x); }); $('#sh').disabled = $('#dl').disabled = !files; };
  $('.body', s).onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; const g = b.parentNode.dataset.g; if (o[g] === b.dataset.s) return; o[g] = b.dataset.s; if (g !== 'type') pref.set(g, o[g]); build(); };
  on('#sh', () => share(files)); on('#dl', () => iOS ? saveIOS(files) : download(files)); on('#bk', () => pages(docId)); on('#rn', async () => { if (await rename(doc)) build(); }); build();
}
/* iOS không cho web app chọn sẵn thư mục, nên đưa hai cách lưu kèm chỉ dẫn. Gọi share/tải ngay trong cú chạm. */
const saveIOS = files => sheet(`<h2>Lưu vào đâu?</h2>
  ${files.length === 1 ? `<button class="big" id="s1">${ic('file', 22)}Tải thẳng về máy</button><p class="note" style="margin:8px 0 18px">Không phải chọn thư mục. Nếu iPhone hỏi, bấm <b>Tải về</b>. File nằm trong app Tệp, thư mục <b>Tải về</b>.</p>` : ''}
  <button class="big line" id="s2" style="width:100%">${ic('folder', 22)}Tự chọn thư mục</button>
  <ol class="note how"><li>Trong bảng hiện ra, chọn <b>Lưu vào Tệp</b>.</li><li>Nếu đang ở sẵn trong một thư mục, bấm <b>‹</b> ở góc trên bên trái đến khi thấy danh sách <b>Vị trí</b>.</li><li>Chọn <b>Trên iPhone</b> hoặc <b>iCloud Drive</b>.</li><li>Muốn tạo thư mục: bấm <b>•••</b> ở phía trên, chọn <b>Thư mục mới</b>.</li><li>Bấm <b>Lưu</b>.</li></ol>
  <div class="row"><button class="big line" style="flex:1" data-v="">Đóng</button></div>`, d => {
  on('#s1', () => { download(files, 'Đã gửi lệnh tải. Mở app Tệp, thư mục Tải về để xem'); d.close(); }, d);
  on('#s2', async () => { if (await share(files)) d.close(); }, d);
});
async function share(files) {
  if (!(iOS || /Android/.test(navigator.userAgent)) || !navigator.canShare?.({ files })) { download(files); return true; }
  try { await navigator.share({ files }); return true; } catch (e) { if (e.name !== 'AbortError') { console.error(e); toast('Không mở được bảng chia sẻ, hãy thử lại'); } return false; }
}
function download(files, msg = 'Đã lưu vào mục Tải về') { files.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }, i * 250)); toast(msg, 5000); }

/* ---------- Cài đặt, thư mục, sao lưu ---------- */
async function settings() {
  const [fs, docs, est] = await Promise.all([db.all('folders'), db.all('docs'), navigator.storage?.estimate?.().catch(() => null)]); fs.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  const last = +pref.get('backup', 0);
  screen(`${head('Cài đặt', '', ib('bk', 'back', 'Quay lại'))}<div class="body set"><h2>Sao lưu</h2><p class="note">Tài liệu chỉ nằm trong máy này. Nếu xóa app, tài liệu mất theo, nên hãy sao lưu định kỳ. ${last ? `Lần gần nhất: ${when(last)}.` : 'Bạn chưa sao lưu lần nào.'}</p>
    <button class="big" id="bu">Sao lưu toàn bộ</button><button class="big line" id="rs" style="width:100%">Khôi phục từ tệp sao lưu</button>
    <h2>Thư mục</h2>${fs.map(f => `<div class="it"><span>${esc(f.name)} (${docs.filter(d => d.folder === f.id).length})</span><button class="ib" data-r="${esc(f.id)}" aria-label="Đổi tên ${esc(f.name)}">${ic('pen', 22)}</button><button class="ib" data-d="${esc(f.id)}" aria-label="Xóa ${esc(f.name)}">${ic('trash', 22)}</button></div>`).join('') || '<p class="note">Chưa có thư mục. Bấm dấu + ở trang chủ để tạo.</p>'}
    <h2>Bộ nhớ</h2><p class="note">${docs.length} tài liệu, ${docs.reduce((a, d) => a + d.pages.length, 0)} trang${est?.usage ? `, đang dùng khoảng ${mb(est.usage)}` : ''}.</p><h2>Riêng tư</h2><p class="note">(M) Scan xử lý ảnh ngay trên máy, không gửi tài liệu đi đâu và không có tài khoản.</p></div>`);
  on('#bk', home); on('#bu', () => backup(docs, fs)); on('#rs', restore);
  $('.set').onclick = async e => {
    const r = e.target.closest('[data-r]'), d = e.target.closest('[data-d]');
    if (r) { const f = fs.find(x => x.id === r.dataset.r), n = await prompt('Đổi tên thư mục', f.name); if (n) { await db.put('folders', { ...f, name: n }); settings(); } }
    if (d) { const f = fs.find(x => x.id === d.dataset.d); if (await confirmBox(`Xóa thư mục "${f.name}"?`, 'Tài liệu bên trong được giữ lại, chỉ bỏ ra khỏi thư mục.', 'Xóa thư mục')) { await busy('Đang xóa…', () => db.removeFolder(f.id, docs.filter(x => x.folder === f.id))); settings(); } }
  };
}
async function backup(docs, folders) {
  if (!docs.length) return toast('Chưa có tài liệu để sao lưu');
  const file = await busy('Đang sao lưu…', async say => {
    const z = new ZipWriter(), meta = [], ids = docs.flatMap(d => d.pages); let n = 0;
    for (const id of ids) {
      say(`Đang sao lưu trang ${++n}/${ids.length}`); const p = await db.get('pages', id); if (!p) continue; const { thumb, ...m } = p; meta.push(m);
      for (const k of ['orig', 'proc']) { const b = await db.blob(id, k); if (b) await z.add(`${id}/${k}.jpg`, b); } if (thumb) await z.add(`${id}/thumb.jpg`, thumb);
    }
    await z.add('scanvn.json', new Blob([JSON.stringify({ app: 'ScanVN', v: 1, at: Date.now(), docs, folders, pages: meta })]));
    const d = new Date(); return new File([z.finish()], `(M) Scan sao luu ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.zip`, { type: 'application/zip' });
  });
  if (!file) return;
  if (await sheet(`<h2>Bản sao lưu đã sẵn sàng</h2><p>${esc(file.name)}, ${mb(file.size)}. Hãy lưu vào Tệp, iCloud Drive hoặc gửi sang máy khác.</p><div class="row"><button class="big line" style="flex:1" data-v="">Hủy</button><button class="big" id="bs">Lưu bản sao</button></div>`, d => { on('#bs', async () => { if (await share([file])) { d.result = () => '1'; d.close(); } }, d); }) === '1') { pref.set('backup', Date.now()); settings(); }
}
async function restore() {
  const [f] = await pickFile('.zip,application/zip', false); if (!f) return;
  const r = await busy('Đang đọc tệp sao lưu…', async say => {
    const z = await readZip(f), j = z.get('scanvn.json'); if (!j) throw new Error('Đây không phải tệp sao lưu (M) Scan');
    const m = JSON.parse(await (await j('application/json')).text()); if (m.app !== 'ScanVN' || m.v !== 1 || ![m.docs, m.pages, m.folders].every(Array.isArray)) throw new Error('Tệp sao lưu không đúng định dạng');
    const num = (v, d = 0) => Number.isFinite(v) ? v : d, id = v => typeof v === 'string' && /^[a-z0-9]{6,60}$/.test(v), have = new Map((await db.all('docs')).map(d => [d.id, d])), metas = new Map(m.pages.filter(p => id(p?.id)).map(p => [p.id, p])), owned = new Map([...have.values()].flatMap(d => d.pages.map(p => [p, d.id]))); let n = 0, skip = 0, k = 0; const total = metas.size;
    for (const x of m.folders) if (id(x?.id)) await db.put('folders', { id: x.id, name: String(x.name).slice(0, 120) });
    for (const x of m.docs) {
      if (!id(x?.id) || !Array.isArray(x.pages)) continue; const cur = have.get(x.id); if (cur && cur.updated >= num(x.updated)) { skip++; continue; }
      // tài liệu đã đổi trên máy: giữ bản đang có, nhập bản sao lưu với mã mới để không ghi đè
      const doc = { id: cur ? db.uid() : x.id, name: String(x.name).slice(0, 160), folder: id(x.folder) ? x.folder : null, created: num(x.created, Date.now()), updated: num(x.updated, Date.now()), pages: [] }; if (cur) doc.name += ' (sao lưu)';
      for (const pid of x.pages) {
        const p = metas.get(pid); say(`Đang khôi phục trang ${++k}/${total}`); if (!p || !z.has(`${pid}/proc.jpg`)) continue; const nid = owned.has(pid) ? db.uid() : pid, rd = async t => z.has(`${pid}/${t}.jpg`) ? await z.get(`${pid}/${t}.jpg`)('image/jpeg') : null, proc = await rd('proc'), orig = await rd('orig') || proc, thumb = await rd('thumb') || proc;
        const q = Array.isArray(p.quad) && p.quad.length === 4 && p.quad.every(a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite)) ? p.quad.map(a => a.map(c01)) : im.FULL; doc.pages.push(nid);
        await db.savePage({ id: nid, quad: q, rot: num(p.rot) & 3, filter: FILTERS.some(a => a[0] === p.filter) ? p.filter : 'goc', bright: Math.min(100, Math.max(0, num(p.bright, 50))), kind: p.kind === 'id' ? 'id' : null, w: num(p.w, 1240), h: num(p.h, 1754), thumb }, { orig, proc }, doc);
      }
      if (doc.pages.length) n++;
    }
    return { n, skip };
  });
  if (r) { toast(`Đã khôi phục ${r.n} tài liệu${r.skip ? `, bỏ qua ${r.skip} tài liệu đã có` : ''}`, 5000); home(); }
}

/* ---------- Khởi động ---------- */
addEventListener('unhandledrejection', e => { console.error(e.reason); toast('Có lỗi xảy ra, hãy thử lại'); });
for (const t of ['gesturestart']) document.addEventListener(t, e => e.preventDefault());
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Chưa bật được chế độ không mạng', e));
home().catch(e => { console.error(e); app.innerHTML = '<p class="boot">Không mở được bộ nhớ của app. Hãy tắt chế độ duyệt riêng tư rồi mở lại.</p>'; });
