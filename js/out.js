/* Tạo PDF từ ảnh JPEG và đọc/ghi tệp sao lưu (ZIP không nén). */
const enc = new TextEncoder();
const utf16 = s => 'FEFF' + Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
/* pages: [{blob,w,h}], paper: 'a4' | 'fit' */
export function makePdf(pages, title, paper) {
  const parts = [], off = []; let len = 0;
  const w = d => { if (typeof d === 'string') d = enc.encode(d); parts.push(d); len += d.size ?? d.byteLength; };
  const obj = (n, ...body) => { off[n] = len; w(`${n} 0 obj\n`); body.forEach(w); w('\nendobj\n'); };
  w('%PDF-1.4\n'); w(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}]>>`);
  const d = new Date(), p2 = n => String(n).padStart(2, '0');
  obj(3, `<</Title<${utf16(title)}>/Creator((M) Scan)/CreationDate(D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())})>>`);
  pages.forEach((p, i) => {
    const n = 4 + i * 3; let W, H, x = 0, y = 0, iw, ih;
    if (paper === 'a4') {
      [W, H] = p.w > p.h ? [841.89, 595.28] : [595.28, 841.89];
      const s = Math.min(W / p.w, H / p.h); iw = p.w * s; ih = p.h * s; x = (W - iw) / 2; y = (H - ih) / 2;
    } else { const s = 841.89 / Math.max(p.w, p.h); iw = W = p.w * s; ih = H = p.h * s; }
    const f = v => v.toFixed(2), c = `q ${f(iw)} 0 0 ${f(ih)} ${f(x)} ${f(y)} cm /I Do Q`;
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(W)} ${f(H)}]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`);
    obj(n + 1, `<</Length ${c.length}>>stream\n${c}\nendstream`);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.blob.size}>>stream\n`, p.blob, '\nendstream');
  });
  const xref = len, total = 4 + pages.length * 3;
  w(`xref\n0 ${total}\n0000000000 65535 f \n`); for (let i = 1; i < total; i++) w(String(off[i]).padStart(10, '0') + ' 00000 n \n');
  w(`trailer<</Size ${total}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = u => { let c = -1; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
export class ZipWriter {
  parts = []; dir = []; len = 0;
  async add(name, blob) {
    const nm = enc.encode(name), c = crc(new Uint8Array(await blob.arrayBuffer())), h = new DataView(new ArrayBuffer(30));
    if (this.len + blob.size > 3.9e9) throw new Error('Dữ liệu quá lớn cho một tệp sao lưu');
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, c, true); h.setUint32(18, blob.size, true); h.setUint32(22, blob.size, true); h.setUint16(26, nm.length, true);
    this.dir.push({ nm, c, size: blob.size, off: this.len }); this.parts.push(h.buffer, nm, blob); this.len += 30 + nm.length + blob.size;
  }
  finish() {
    let n = 0; const out = [...this.parts];
    for (const e of this.dir) {
      const h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true); h.setUint16(6, 20, true); h.setUint16(8, 0x800, true); h.setUint16(14, 33, true); h.setUint32(16, e.c, true); h.setUint32(20, e.size, true); h.setUint32(24, e.size, true); h.setUint16(28, e.nm.length, true); h.setUint32(42, e.off, true);
      out.push(h.buffer, e.nm); n += 46 + e.nm.length;
    }
    const h = new DataView(new ArrayBuffer(22)); h.setUint32(0, 0x06054b50, true); h.setUint16(8, this.dir.length, true); h.setUint16(10, this.dir.length, true); h.setUint32(12, n, true); h.setUint32(16, this.len, true);
    return new Blob([...out, h.buffer], { type: 'application/zip' });
  }
}
/* Trả về Map tên -> hàm đọc Blob */
export async function readZip(file) {
  const tail = file.slice(Math.max(0, file.size - 65600)), t = new DataView(await tail.arrayBuffer()); let e = t.byteLength - 22;
  while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Đây không phải tệp sao lưu (M) Scan');
  const n = t.getUint16(e + 10, true), size = t.getUint32(e + 12, true), off = t.getUint32(e + 16, true), d = new DataView(await file.slice(off, off + size).arrayBuffer()), out = new Map();
  for (let i = 0, p = 0; i < n; i++) {
    if (d.getUint32(p, true) !== 0x02014b50) throw new Error('Tệp sao lưu bị hỏng');
    const method = d.getUint16(p + 10, true), c = d.getUint32(p + 16, true), sz = d.getUint32(p + 24, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), lo = d.getUint32(p + 42, true);
    if (method) throw new Error('Tệp sao lưu đã bị nén lại, hãy dùng tệp gốc');
    const name = new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, nl));
    out.set(name, async type => {
      const h = new DataView(await file.slice(lo, lo + 30).arrayBuffer()), s = lo + 30 + h.getUint16(26, true) + h.getUint16(28, true), b = await file.slice(s, s + sz).arrayBuffer();
      if (b.byteLength !== sz || crc(new Uint8Array(b)) !== c) throw new Error('Tệp sao lưu bị hỏng');
      return new Blob([b], { type });
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}
