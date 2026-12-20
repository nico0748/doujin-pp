// ============================================================
// 巡回ルートの PDF（印刷して会場に持っていく用）
//
//   separate  … ホールごとの地図を 1 ページずつ（地図の縦横に合わせて用紙の向きを選ぶ）
//               ＋ 回る順のリスト（A4 縦、入りきらなければ続きのページ）
//   landscape … A4 横 1 枚に、左に地図・右にリスト。リストは文字を小さくして収め、
//               それでも入らない分は続きのページに 2 段組みで出す
//
// どちらも canvas に描いて JPEG にし、pdfWriter で PDF にまとめる。
// ============================================================

import type { Point, RouteLeg } from './walkable';
import { A4_LANDSCAPE, A4_PORTRAIT, buildPdf, canvasToJpeg, type PdfPage } from './pdfWriter';

export type PdfLayout = 'separate' | 'landscape';

export interface PdfMapSection {
  title: string;
  imageUrl: string;
  /** legs・stops の座標系 */
  width: number;
  height: number;
  legs: RouteLeg[];
  stops: { x: number; y: number; label: string; warn?: boolean }[];
  /** パーセント座標 */
  start?: Point | null;
  goal?: Point | null;
}

export interface PdfRow {
  n: number;
  hall: string;
  space: string;
  name: string;
  author: string;
  /** 重要度のラベルと色（無印は null） */
  priority: { label: string; hex: string } | null;
  day: number | null;
  /** 位置未設定 など */
  note: string;
  /** 頒布物の 1 行要約（新刊『…』¥500 / …） */
  items: string;
}

export interface RoutePdfOptions {
  title: string;
  subtitle?: string;
  layout: PdfLayout;
  sections: PdfMapSection[];
  rows: PdfRow[];
}

const DPI = 150;
const px = (pt: number) => Math.round((pt / 72) * DPI);
const PORTRAIT = { w: px(A4_PORTRAIT.widthPt), h: px(A4_PORTRAIT.heightPt) };
const LANDSCAPE = { w: px(A4_LANDSCAPE.widthPt), h: px(A4_LANDSCAPE.heightPt) };
const MARGIN = 56;
const FONT = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", Meiryo, sans-serif';
const ROUTE = '#059669';
const INK = '#18181b';
const MUTED = '#71717a';

interface Page {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  landscape: boolean;
}

function newPage(landscape: boolean): Page {
  const size = landscape ? LANDSCAPE : PORTRAIT;
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.w, size.h);
  ctx.textBaseline = 'middle';
  return { canvas, ctx, landscape };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('会場マップの画像を読み込めませんでした'));
    img.src = src;
  });
}

/** 幅に収まるよう末尾を … で切る */
export function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo)}…`;
}

function drawHeader(page: Page, title: string, subtitle?: string): number {
  const { ctx, canvas } = page;
  ctx.fillStyle = INK;
  ctx.font = `bold 34px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, title, canvas.width - MARGIN * 2), MARGIN, MARGIN + 14);
  if (subtitle) {
    ctx.fillStyle = MUTED;
    ctx.font = `20px ${FONT}`;
    ctx.fillText(fitText(ctx, subtitle, canvas.width - MARGIN * 2), MARGIN, MARGIN + 52);
  }
  return MARGIN + (subtitle ? 80 : 48);
}

interface Rect { x: number; y: number; w: number; h: number }

async function drawMap(page: Page, rect: Rect, s: PdfMapSection, label: boolean): Promise<void> {
  const { ctx } = page;
  let top = rect.y;
  if (label) {
    ctx.fillStyle = INK;
    ctx.font = `bold 26px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(fitText(ctx, s.title, rect.w), rect.x, top + 14);
    top += 36;
  }
  const img = await loadImage(s.imageUrl);
  const avail = { w: rect.w, h: rect.y + rect.h - top };
  const scale = Math.min(avail.w / img.naturalWidth, avail.h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = rect.x + (avail.w - dw) / 2;
  const dy = top;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 2;
  ctx.strokeRect(dx, dy, dw, dh);

  const gx = (x: number) => dx + (x / Math.max(1, s.width - 1)) * dw;
  const gy = (y: number) => dy + (y / Math.max(1, s.height - 1)) * dh;
  const pctX = (x: number) => dx + (x / 100) * dw;
  const pctY = (y: number) => dy + (y / 100) * dh;
  const line = Math.max(3, Math.min(dw, dh) / 260);

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [color, width] of [['#ffffff', line * 2.2], [ROUTE, line]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const leg of s.legs) {
      if (leg.points.length < 2) continue;
      ctx.beginPath();
      leg.points.forEach((p, i) => (i === 0 ? ctx.moveTo(gx(p.x), gy(p.y)) : ctx.lineTo(gx(p.x), gy(p.y))));
      ctx.stroke();
    }
  }

  const r = Math.max(11, line * 3.2);
  ctx.textAlign = 'center';
  for (const st of s.stops) {
    const x = gx(st.x);
    const y = gy(st.y);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = st.warn ? '#f59e0b' : ROUTE;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(r * (st.label.length > 2 ? 0.85 : 1.05))}px ${FONT}`;
    ctx.fillText(st.label, x, y + 1);
  }
  const flag = (p: Point, text: string, color: string) => {
    const x = pctX(p.x);
    const y = pctY(p.y);
    ctx.font = `bold ${Math.round(r * 1.1)}px ${FONT}`;
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y - r, w, r * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y + 1);
  };
  if (s.start) flag(s.start, 'S', '#047857');
  if (s.goal) flag(s.goal, 'G', '#e11d48');
}

interface ListStyle { font: number; itemFont: number; rowGap: number }

function rowHeight(r: PdfRow, st: ListStyle): number {
  return st.font * 1.5 + (r.items ? st.itemFont * 1.4 : 0) + st.rowGap;
}

/** rect にリストを from から描けるだけ描き、次の添字を返す */
function drawList(page: Page, rect: Rect, rows: PdfRow[], from: number, st: ListStyle): number {
  const { ctx } = page;
  let y = rect.y;
  let hall: string | null = from > 0 ? rows[from - 1].hall : null;
  let i = from;
  const badge = st.font * 0.8;
  const col = {
    check: rect.x + badge * 2 + 10,
    space: rect.x + badge * 2 + 10 + st.font * 1.3,
  };
  const spaceW = st.font * 6;
  const nameX = col.space + spaceW;
  for (; i < rows.length; i++) {
    const r = rows[i];
    const headH = r.hall !== hall ? st.font * 1.7 : 0;
    if (y + headH + rowHeight(r, st) > rect.y + rect.h) break;
    if (headH) {
      hall = r.hall;
      ctx.fillStyle = INK;
      ctx.font = `bold ${Math.round(st.font * 1.05)}px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(r.hall || 'ホール未設定', rect.x, y + headH / 2);
      ctx.strokeStyle = '#e4e4e7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rect.x, y + headH - 4);
      ctx.lineTo(rect.x + rect.w, y + headH - 4);
      ctx.stroke();
      y += headH;
    }
    const cy = y + st.font * 0.75;
    // 番号（重要度の色の縁）
    ctx.beginPath();
    ctx.arc(rect.x + badge, cy, badge, 0, Math.PI * 2);
    ctx.fillStyle = r.note ? '#f59e0b' : ROUTE;
    ctx.fill();
    if (r.priority) {
      ctx.lineWidth = Math.max(3, st.font * 0.18);
      ctx.strokeStyle = r.priority.hex;
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(badge * (String(r.n).length > 2 ? 0.8 : 1))}px ${FONT}`;
    ctx.fillText(String(r.n), rect.x + badge, cy + 1);
    // チェック欄
    ctx.strokeStyle = '#a1a1aa';
    ctx.lineWidth = 2;
    const cb = st.font * 0.8;
    ctx.strokeRect(col.check, cy - cb / 2, cb, cb);
    // スペース
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.font = `bold ${st.font}px ${FONT}`;
    ctx.fillText(fitText(ctx, r.space, spaceW - 8), col.space, cy);
    // 名前・作家・重要度・日程・注意
    const tags = [r.priority?.label, r.day ? `${r.day}日目` : null, r.note || null].filter(Boolean).join(' ・ ');
    ctx.font = `${Math.round(st.font * 0.8)}px ${FONT}`;
    const tagW = tags ? ctx.measureText(tags).width + 12 : 0;
    ctx.font = `${st.font}px ${FONT}`;
    const nameText = r.author ? `${r.name} / ${r.author}` : r.name;
    ctx.fillText(fitText(ctx, nameText, rect.x + rect.w - nameX - tagW), nameX, cy);
    if (tags) {
      ctx.textAlign = 'right';
      ctx.fillStyle = r.note ? '#b45309' : MUTED;
      ctx.font = `${Math.round(st.font * 0.8)}px ${FONT}`;
      ctx.fillText(tags, rect.x + rect.w, cy);
      ctx.textAlign = 'left';
    }
    if (r.items) {
      ctx.fillStyle = MUTED;
      ctx.font = `${st.itemFont}px ${FONT}`;
      ctx.fillText(fitText(ctx, r.items, rect.x + rect.w - nameX), nameX, cy + st.font * 0.75 + st.itemFont * 0.7);
    }
    y += rowHeight(r, st);
  }
  return i;
}

function listHeight(rows: PdfRow[], st: ListStyle): number {
  let h = 0;
  let hall: string | null = null;
  for (const r of rows) {
    if (r.hall !== hall) {
      hall = r.hall;
      h += st.font * 1.7;
    }
    h += rowHeight(r, st);
  }
  return h;
}

const STYLE_NORMAL: ListStyle = { font: 26, itemFont: 19, rowGap: 14 };

function styleFor(size: number): ListStyle {
  return { font: size, itemFont: Math.round(size * 0.74), rowGap: Math.round(size * 0.45) };
}

/** PDF を作る */
export async function buildRoutePdf(opts: RoutePdfOptions): Promise<Uint8Array> {
  const pages: Page[] = [];
  const maps = opts.sections;

  if (opts.layout === 'separate') {
    for (const s of maps) {
      const img = await loadImage(s.imageUrl);
      const page = newPage(img.naturalWidth / img.naturalHeight >= 1.15);
      const top = drawHeader(page, opts.title, opts.subtitle);
      await drawMap(page, { x: MARGIN, y: top + 8, w: page.canvas.width - MARGIN * 2, h: page.canvas.height - top - MARGIN - 40 }, s, true);
      pages.push(page);
    }
    let i = 0;
    while (i < opts.rows.length || (i === 0 && opts.rows.length === 0 && pages.length === 0)) {
      const page = newPage(false);
      const top = drawHeader(page, opts.title, opts.subtitle);
      const next = drawList(page, { x: MARGIN, y: top + 12, w: page.canvas.width - MARGIN * 2, h: page.canvas.height - top - MARGIN - 52 }, opts.rows, i, STYLE_NORMAL);
      pages.push(page);
      if (next === i) break; // 1 行も入らない（起こらないはず）
      i = next;
    }
  } else {
    const page = newPage(true);
    const top = drawHeader(page, opts.title, opts.subtitle);
    const W = page.canvas.width - MARGIN * 2;
    const H = page.canvas.height - top - MARGIN - 40;
    const mapW = maps.length > 0 ? Math.round(W * 0.6) : 0;
    const gap = maps.length > 0 ? 28 : 0;
    // 地図: 縦に並べる
    const each = maps.length > 0 ? (H - (maps.length - 1) * 16) / maps.length : 0;
    for (let k = 0; k < maps.length; k++) {
      await drawMap(page, { x: MARGIN, y: top + 8 + k * (each + 16), w: mapW, h: each }, maps[k], maps.length > 1);
    }
    // リスト: 入る大きさまで文字を小さくする（下限 15px）
    const listRect = { x: MARGIN + mapW + gap, y: top + 8, w: W - mapW - gap, h: H };
    let size = 22;
    while (size > 15 && listHeight(opts.rows, styleFor(size)) > listRect.h) size -= 1;
    let i = drawList(page, listRect, opts.rows, 0, styleFor(size));
    pages.push(page);
    // 続き: 横 2 段組み
    while (i < opts.rows.length) {
      const p = newPage(true);
      const t = drawHeader(p, `${opts.title}（続き）`, opts.subtitle);
      const colW = (W - 40) / 2;
      const h = p.canvas.height - t - MARGIN - 40;
      const mid = drawList(p, { x: MARGIN, y: t + 8, w: colW, h }, opts.rows, i, styleFor(size));
      const next = drawList(p, { x: MARGIN + colW + 40, y: t + 8, w: colW, h }, opts.rows, mid, styleFor(size));
      pages.push(p);
      if (next === i) break;
      i = next;
    }
  }

  // ページ番号
  pages.forEach((p, k) => {
    p.ctx.fillStyle = MUTED;
    p.ctx.font = `18px ${FONT}`;
    p.ctx.textAlign = 'right';
    p.ctx.fillText(`${k + 1} / ${pages.length}`, p.canvas.width - MARGIN, p.canvas.height - MARGIN / 2 - 6);
  });

  const pdfPages: PdfPage[] = [];
  for (const p of pages) {
    pdfPages.push({
      jpeg: canvasToJpeg(p.canvas, 0.88),
      pixelWidth: p.canvas.width,
      pixelHeight: p.canvas.height,
      ...(p.landscape ? A4_LANDSCAPE : A4_PORTRAIT),
    });
  }
  return buildPdf(pdfPages, { title: opts.title });
}

/** 頒布物の 1 行要約 */
export function summarizeItems(items: { title: string; type: string; price: number; quantity: number }[]): string {
  const typeName = (t: string) => (t === 'shinkan' ? '新刊' : t === 'kikan' ? '既刊' : t);
  return items
    .map(it => `${typeName(it.type)}『${it.title}』${it.price ? ` ¥${it.price.toLocaleString()}` : ''}${it.quantity > 1 ? ` ×${it.quantity}` : ''}`)
    .join(' / ');
}
