// ============================================================
// 画像だけの PDF を組み立てる最小の PDF ライター
//
// 文字も canvas に描いてから JPEG にするので、日本語フォントを PDF に埋め込まずに済む
// （フォント込みの PDF ライブラリは数 MB になる）。各ページ = 1 枚の JPEG を全面に敷く。
//
//   1 0 obj Catalog → 2 0 obj Pages → 各ページ: Page / Contents / Image XObject
// ============================================================

export interface PdfPage {
  /** JPEG のバイト列（DCTDecode でそのまま埋め込む） */
  jpeg: Uint8Array;
  /** JPEG の画素数 */
  pixelWidth: number;
  pixelHeight: number;
  /** 用紙の大きさ（pt, 1pt = 1/72 inch）。A4 縦は 595.28 × 841.89 */
  widthPt: number;
  heightPt: number;
}

export const A4_PORTRAIT = { widthPt: 595.28, heightPt: 841.89 };
export const A4_LANDSCAPE = { widthPt: 841.89, heightPt: 595.28 };

const enc = new TextEncoder();

export function buildPdf(pages: PdfPage[], info: { title?: string } = {}): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (id: number, body: () => void) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  // バイナリを含むことを示すコメント（4 バイト以上の 8bit 文字）
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const pageIds = pages.map((_, i) => 4 + i * 3);
  const infoId = 3;
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  obj(infoId, () => push(`<< /Producer (doujin-pp) /Title ${pdfString(info.title ?? '')} >>`));

  pages.forEach((p, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const w = fmt(p.widthPt);
    const h = fmt(p.heightPt);
    obj(pageId, () => push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] ` +
      `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    ));
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(contentId, () => {
      push(`<< /Length ${enc.encode(content).length} >>\nstream\n`);
      push(content);
      push('\nendstream');
    });
    obj(imageId, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${p.pixelWidth} /Height ${p.pixelHeight} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      );
      push(p.jpeg);
      push('\nendstream');
    });
  });

  const size = 4 + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${size}\n`);
  push('0000000000 65535 f \n');
  for (let id = 1; id < size; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${size} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

/**
 * PDF の文字列。ASCII 以外は UTF-16BE（BOM 付き）の 16 進文字列にする
 * （文書情報のタイトルを日本語で入れるため）。
 */
export function pdfString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, m => `\\${m}`)})`;
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

/** canvas → JPEG のバイト列（toDataURL は同期なので、ページ数が少ない PDF ならこれで足りる） */
export function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.9): Uint8Array {
  const url = canvas.toDataURL('image/jpeg', quality);
  const b64 = url.slice(url.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
