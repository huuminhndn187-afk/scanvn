/* Lưu trữ trong máy bằng IndexedDB.
   docs: {id,name,folder,created,updated,pages:[id]}  folders: {id,name}
   pages: {id,quad,rot,filter,bright,kind,w,h,thumb}  blobs: "<id>/orig", "<id>/proc" */
let dbp;
const open = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('scanvn', 1);
  r.onupgradeneeded = () => { for (const s of ['docs', 'folders', 'pages']) r.result.createObjectStore(s, { keyPath: 'id' }); r.result.createObjectStore('blobs'); };
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); };
  r.onerror = () => { dbp = null; no(r.error); };
});
const ALL = ['docs', 'folders', 'pages', 'blobs'];
async function run(mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(ALL, mode); let v;
    const res = fn(t); if (res && 'onsuccess' in res) res.onsuccess = () => { v = res.result; };
    t.oncomplete = () => ok(v); t.onabort = t.onerror = () => no(t.error || new Error('Không ghi được dữ liệu'));
  });
}
export const uid = () => Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(36).padStart(2, '0')).join('');
export const all = store => run('readonly', t => t.objectStore(store).getAll());
export const get = (store, id) => run('readonly', t => t.objectStore(store).get(id));
export const blob = (id, k) => get('blobs', `${id}/${k}`);
export const put = (store, v) => run('readwrite', t => { t.objectStore(store).put(v); });
export const del = (store, id) => run('readwrite', t => { t.objectStore(store).delete(id); });
/* Ghi trang cùng tài liệu trong một giao dịch: hỏng giữa chừng thì không mất gì */
export const savePage = (page, blobs, doc) => run('readwrite', t => {
  t.objectStore('pages').put(page);
  for (const k in blobs) if (blobs[k]) t.objectStore('blobs').put(blobs[k], `${page.id}/${k}`);
  if (doc) t.objectStore('docs').put(doc);
});
const dropPages = (t, ids) => { for (const id of ids) { t.objectStore('pages').delete(id); t.objectStore('blobs').delete(id + '/orig'); t.objectStore('blobs').delete(id + '/proc'); } };
export const removePages = (doc, ids) => run('readwrite', t => { dropPages(t, ids); t.objectStore('docs').put(doc); });
export const removeDoc = doc => run('readwrite', t => { dropPages(t, doc.pages); t.objectStore('docs').delete(doc.id); });
/* Gộp: nối trang vào target rồi bỏ vỏ các tài liệu nguồn. Tách: ghi cả hai cùng lúc */
export const putDocs = (docs, gone = []) => run('readwrite', t => { for (const d of docs) t.objectStore('docs').put(d); for (const id of gone) t.objectStore('docs').delete(id); });
export const removeFolder = (id, docs) => run('readwrite', t => { t.objectStore('folders').delete(id); for (const d of docs) t.objectStore('docs').put({ ...d, folder: null }); });
