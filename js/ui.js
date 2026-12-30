/* Biểu tượng, hộp thoại, thông báo */
const IC = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>', cam: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.6"/>',
  img: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 17l5-5 4 4 3-3 6 5"/><circle cx="15.5" cy="9" r="1.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  rot: '<path d="M19 12a7 7 0 1 1-2.5-5.3"/><path d="M16 2.5v4.7h-4.6"/>', full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  auto: '<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3"/><path d="M8 12.5l3 3 5-6"/>', gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  share: '<path d="M12 15V3M8 7l4-4 4 4M6 11H4v10h16V11h-2"/>', file: '<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', pen: '<path d="M4 20l1-5L16 4l4 4L9 19z"/>',
  folder: '<path d="M3 6h7l2 2h9v11H3z"/>', merge: '<path d="M6 3v5c0 4 6 4 6 8v5M18 3v5c0 4-6 4-6 8"/>', split: '<path d="M12 21v-6c0-4-6-4-6-8V3M12 15c0-4 6-4 6-8V3"/>', eye: '<path d="M2 12c5-8 15-8 20 0-5 8-15 8-20 0z"/><circle cx="12" cy="12" r="3"/>',
  left: '<path d="M20 12H5M11 6l-6 6 6 6"/>', right: '<path d="M4 12h15M13 6l6 6-6 6"/>'
};
export const ic = (n, s = 24) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[n]}</svg>`;
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
let tt;
export function toast(msg, ms = 3200) { const t = $('#toast'); t.replaceChildren(Object.assign(document.createElement('span'), { textContent: msg })); clearTimeout(tt); tt = setTimeout(() => t.replaceChildren(), ms); }
let depth = 0;
export async function busy(label, fn) {
  const b = $('#busy'), p = $('p', b); p.textContent = label; depth++; b.hidden = false;
  try { return await fn(s => { p.textContent = s; }); }
  catch (e) { console.error(e); toast(e.name === 'QuotaExceededError' ? 'Máy hết chỗ lưu. Hãy xóa bớt tài liệu hoặc giải phóng bộ nhớ.' : e.message || 'Có lỗi xảy ra', 5000); return undefined; }
  finally { if (!--depth) b.hidden = true; }
}
/* html đã được esc; trả về giá trị data-v của nút bấm, hoặc null khi đóng */
export function sheet(html, setup) {
  return new Promise(ok => {
    const d = document.createElement('dialog'); d.innerHTML = html; document.body.append(d); let val = null;
    d.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { val = b.dataset.v; d.close(); } else if (e.target === d && e.clientY < d.getBoundingClientRect().top) d.close(); });
    d.addEventListener('close', () => { ok(d.result ? d.result(val) : val); d.remove(); });
    d.showModal(); setup?.(d);
  });
}
export const menu = (title, items) => sheet(`<h2>${esc(title)}</h2><div class="menu">${items.filter(Boolean).map(([v, i, t, red]) => `<button data-v="${esc(v)}" class="${red ? 'rd' : ''}">${ic(i)}<span>${esc(t)}</span></button>`).join('')}</div><div class="row"><button class="big line" style="flex:1" data-v="">Đóng</button></div>`);
export const confirmBox = async (title, text, yes, red = true) => await sheet(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="big line" style="flex:1" data-v="">Hủy</button><button class="big ${red ? 'red' : ''}" data-v="1">${esc(yes)}</button></div>`) === '1';
export const prompt = (title, value = '', yes = 'Lưu') => sheet(`<h2 id="pt">${esc(title)}</h2><input type="text" aria-labelledby="pt" maxlength="120" autocomplete="off" enterkeyhint="done" value="${esc(value)}"><div class="row"><button class="big line" style="flex:1" data-v="">Hủy</button><button class="big" data-v="1">${esc(yes)}</button></div>`, d => {
  const i = $('input', d); d.result = v => v ? i.value.trim() || null : null; i.focus(); i.select(); i.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('[data-v="1"]', d).click(); } });
});
