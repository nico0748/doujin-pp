// ============================================================
// 自分のサークル（サークル参加するときの情報）
//
// DoujinEvent.myCircle に保存する。ここでは
//   - X の参加告知ポストの文章
//   - 告知画像（1200×675、X のタイムラインでそのまま見える 16:9）
// を作る。文章は announcementParse.ts で読み戻せる書式にしてあるので、
// 告知を見た人が同人++の「X告知から」でそのまま買い物リストに入れられる。
// ============================================================

import type { DoujinEvent } from '../types';

export type MyCircleItemType = 'shinkan' | 'kikan' | 'goods' | 'other';

export interface MyCircleItem {
  type: MyCircleItemType;
  title: string;
  /** 判型・ページ数など（B5/24P） */
  spec: string | null;
  price: number | null;
}

export type MyCircleTheme = 'emerald' | 'sky' | 'rose' | 'amber' | 'violet' | 'zinc';

export interface MyCircle {
  name: string;
  penName: string | null;
  /** 東7 / 西 / 南1 など。東西南北なら「東"ポ"12a」の書式で告知する */
  hall: string | null;
  block: string | null;
  /** 12a / 34ab */
  number: string | null;
  /** 何日目 */
  day: number | null;
  /** サークルカット（data:image/jpeg;base64,…） */
  cutImage: string | null;
  items: MyCircleItem[];
  /** ひとこと（告知の最後に添える） */
  message: string | null;
  /** 空白区切り。# は付いていなくてもよい */
  hashtags: string | null;
  theme: MyCircleTheme;
}

export const MY_CIRCLE_ITEM_TYPES: { key: MyCircleItemType; label: string }[] = [
  { key: 'shinkan', label: '新刊' },
  { key: 'kikan', label: '既刊' },
  { key: 'goods', label: 'グッズ' },
  { key: 'other', label: 'その他' },
];

export interface ThemeColors {
  key: MyCircleTheme;
  label: string;
  /** 見出し・スペース番号 */
  accent: string;
  /** 背景 */
  bg: string;
  /** 帯・バッジの薄い色 */
  soft: string;
  ink: string;
  sub: string;
}

export const MY_CIRCLE_THEMES: ThemeColors[] = [
  { key: 'emerald', label: 'みどり', accent: '#047857', bg: '#f0fdf4', soft: '#d1fae5', ink: '#052e16', sub: '#3f6212' },
  { key: 'sky', label: 'そら', accent: '#0369a1', bg: '#f0f9ff', soft: '#e0f2fe', ink: '#082f49', sub: '#155e75' },
  { key: 'rose', label: 'ばら', accent: '#be123c', bg: '#fff1f2', soft: '#ffe4e6', ink: '#4c0519', sub: '#9f1239' },
  { key: 'amber', label: 'こはく', accent: '#b45309', bg: '#fffbeb', soft: '#fef3c7', ink: '#451a03', sub: '#92400e' },
  { key: 'violet', label: 'すみれ', accent: '#6d28d9', bg: '#f5f3ff', soft: '#ede9fe', ink: '#2e1065', sub: '#5b21b6' },
  { key: 'zinc', label: 'すみ', accent: '#fafafa', bg: '#18181b', soft: '#3f3f46', ink: '#fafafa', sub: '#a1a1aa' },
];

export function themeOf(key: string | null | undefined): ThemeColors {
  return MY_CIRCLE_THEMES.find(t => t.key === key) ?? MY_CIRCLE_THEMES[0];
}

export function emptyMyCircle(event?: Pick<DoujinEvent, 'name'> | null): MyCircle {
  const short = event ? eventShortName(event.name) : null;
  return {
    name: '',
    penName: null,
    hall: null,
    block: null,
    number: null,
    day: null,
    cutImage: null,
    items: [],
    message: null,
    hashtags: short && /^C\d+$/.test(short) ? `#${short}` : null,
    theme: 'emerald',
  };
}

/** 「コミックマーケット107」「コミケ107」→ C107。それ以外は名前のまま */
export function eventShortName(name: string): string {
  const m = /(?:コミックマーケット|コミケ|C)\s*(\d{2,3})(?!\d)/i.exec(name.normalize('NFKC'));
  return m ? `C${m[1]}` : name.trim();
}

const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土'];

/** 開催日（1日目）と何日目から「12/31(水)」を作る */
export function dayDateLabel(eventDate: string | null | undefined, day: number | null | undefined): string | null {
  if (!eventDate || !day) return null;
  const start = new Date(`${eventDate}T00:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day - 1);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAY[d.getDay()]})`;
}

const COMPASS_HALL = /^(東|西|南|北)\d{0,2}$/;

/** 東"ポ"12a / 西1 あ-01 / A-01a */
export function spaceLabel(mc: Pick<MyCircle, 'hall' | 'block' | 'number'>): string {
  const hall = (mc.hall ?? '').normalize('NFKC').replace(/\s|ホール|地区/g, '');
  const block = (mc.block ?? '').trim();
  const number = (mc.number ?? '').normalize('NFKC').trim();
  if (!block && !number) return hall;
  if (COMPASS_HALL.test(hall) && block) return `${hall}"${block}"${number}`;
  const bn = block && number ? `${block}-${number}` : `${block}${number}`;
  return hall ? `${hall} ${bn}` : bn;
}

function typeLabel(t: MyCircleItemType): string {
  return MY_CIRCLE_ITEM_TYPES.find(x => x.key === t && t !== 'other')?.label ?? '';
}

function priceLabel(price: number | null): string {
  if (price == null) return '';
  return price === 0 ? '無料' : `${price.toLocaleString('ja-JP')}円`;
}

export function normalizeHashtags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(/[\s,、]+/).map(t => t.replace(/^[#＃]+/, '').trim()).filter(Boolean).map(t => `#${t}`))];
}

/** 頒布物 1 行（新刊『星の地図』B5/24P 500円） */
export function itemLine(it: MyCircleItem): string {
  const parts = [`${typeLabel(it.type)}『${it.title}』`];
  if (it.spec) parts.push(it.spec);
  const p = priceLabel(it.price);
  if (p) parts.push(p);
  return parts.join(' ').replace('』 ', '』');
}

/**
 * X の参加告知の文章。
 *   【C107】12/31(水) 2日目 東"ポ"12a「夜更かし工房」にて参加します！
 *   新刊『星の地図』B5/24P 500円
 *   #C107
 */
export function buildAnnouncementText(mc: MyCircle, event: Pick<DoujinEvent, 'name' | 'date'>): string {
  const head: string[] = [`【${eventShortName(event.name)}】`];
  const date = dayDateLabel(event.date, mc.day);
  const when = [date, mc.day ? `${mc.day}日目` : null].filter(Boolean).join(' ');
  if (when) head.push(`${when} `);
  const space = spaceLabel(mc);
  if (space) head.push(space);
  head.push(`「${mc.name}」にて参加します！`);
  const lines = [head.join('')];
  for (const it of mc.items) if (it.title) lines.push(itemLine(it));
  if (mc.message) lines.push('', mc.message);
  const tags = normalizeHashtags(mc.hashtags);
  if (tags.length > 0) lines.push('', tags.join(' '));
  return lines.join('\n');
}

/**
 * X の文字数（weighted length）。日本語などは 1 文字 2、URL は 23 として数える。
 * 上限は 280（日本語だけなら 140 文字）。
 */
export function xWeightedLength(text: string): number {
  let n = 0;
  const withoutUrls = text.replace(/https?:\/\/\S+/g, () => {
    n += 23;
    return '';
  });
  for (const ch of withoutUrls.normalize('NFC')) {
    const c = ch.codePointAt(0) ?? 0;
    const light = c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037);
    n += light ? 1 : 2;
  }
  return n;
}

export const X_MAX_WEIGHTED = 280;

// ── 告知画像 ─────────────────────────────────────────────────────

export const IMAGE_WIDTH = 1200;
export const IMAGE_HEIGHT = 675;

const FONT = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", Meiryo, sans-serif';

function font(size: number, weight = 400): string {
  return `${weight} ${size}px ${FONT}`;
}

/** 幅に収まるまで文字を小さくし、それでも入らなければ末尾を … にする */
function fitText(
  ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, minSize: number, weight = 400,
): { text: string; size: number } {
  let s = size;
  ctx.font = font(s, weight);
  while (s > minSize && ctx.measureText(text).width > maxWidth) {
    s -= 2;
    ctx.font = font(s, weight);
  }
  if (ctx.measureText(text).width <= maxWidth) return { text, size: s };
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop();
  return { text: `${chars.join('')}…`, size: s };
}

/** 折り返して最大 maxLines 行。あふれた行は … で切る */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let cur = '';
    for (const ch of [...para]) {
      if (ctx.measureText(cur + ch).width > maxWidth && cur) {
        lines.push(cur);
        cur = ch;
      } else cur += ch;
    }
    lines.push(cur);
  }
  if (lines.length <= maxLines) return lines;
  const out = lines.slice(0, maxLines);
  let last = out[maxLines - 1];
  while (last.length > 0 && ctx.measureText(`${last}…`).width > maxWidth) last = [...last].slice(0, -1).join('');
  out[maxLines - 1] = `${last}…`;
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** サークルカットの枠（コミケのカットと同じ縦長の比率 211:300） */
export const CUT_BOX = { x: 56, y: 56, w: 395, h: 563 };

/**
 * 告知画像を描く（1200×675）。cut は読み込み済みのサークルカット画像。
 * ctx はちょうど IMAGE_WIDTH × IMAGE_HEIGHT のキャンバスのもの。
 */
export function drawAnnouncementImage(
  ctx: CanvasRenderingContext2D,
  mc: MyCircle,
  event: Pick<DoujinEvent, 'name' | 'date'>,
  cut: CanvasImageSource | null,
): void {
  const t = themeOf(mc.theme);
  const dark = t.key === 'zinc';
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // 背景と右下の大きな円（飾り）
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  ctx.fillStyle = t.soft;
  ctx.beginPath();
  ctx.arc(IMAGE_WIDTH + 40, IMAGE_HEIGHT + 60, 330, 0, Math.PI * 2);
  ctx.fill();

  // ── 左: サークルカット ──
  const { x: cx, y: cy, w: cw, h: ch } = CUT_BOX;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = dark ? '#27272a' : '#ffffff';
  roundRect(ctx, cx - 10, cy - 10, cw + 20, ch + 20, 14);
  ctx.fill();
  ctx.restore();
  if (cut) {
    const iw = (cut as HTMLImageElement).naturalWidth || (cut as HTMLCanvasElement).width;
    const ih = (cut as HTMLImageElement).naturalHeight || (cut as HTMLCanvasElement).height;
    const s = Math.min(cw / iw, ch / ih);
    const dw = iw * s;
    const dh = ih * s;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx, cy, cw, ch);
    ctx.drawImage(cut, cx + (cw - dw) / 2, cy + (ch - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = t.soft;
    ctx.fillRect(cx, cy, cw, ch);
    ctx.fillStyle = t.accent;
    ctx.textAlign = 'center';
    const nm = fitText(ctx, mc.name || 'サークル名', cw - 48, 52, 24, 800);
    ctx.font = font(nm.size, 800);
    ctx.fillText(nm.text, cx + cw / 2, cy + ch / 2);
    ctx.font = font(20, 500);
    ctx.fillStyle = t.sub;
    ctx.fillText('サークルカット未設定', cx + cw / 2, cy + ch / 2 + 44);
    ctx.textAlign = 'left';
  }

  // ── 右 ──
  const rx = 512;
  const rw = IMAGE_WIDTH - rx - 56;
  let y = 96;

  // 即売会バッジ + 日程
  const short = eventShortName(event.name);
  const badge = fitText(ctx, short, 260, 28, 18, 800);
  ctx.font = font(badge.size, 800);
  const bw = ctx.measureText(badge.text).width + 32;
  ctx.fillStyle = t.accent;
  roundRect(ctx, rx, y - 34, bw, 46, 23);
  ctx.fill();
  ctx.fillStyle = dark ? '#18181b' : '#ffffff';
  ctx.fillText(badge.text, rx + 16, y - 1);
  const date = dayDateLabel(event.date, mc.day);
  const when = [date, mc.day ? `${mc.day}日目` : null].filter(Boolean).join('  ');
  if (when) {
    ctx.fillStyle = t.ink;
    const w = fitText(ctx, when, rw - bw - 20, 30, 18, 700);
    ctx.font = font(w.size, 700);
    ctx.fillText(w.text, rx + bw + 18, y);
  }

  // スペース
  y += 118;
  const space = spaceLabel(mc).replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
  if (space) {
    ctx.fillStyle = t.accent;
    const sp = fitText(ctx, space, rw, 104, 48, 900);
    ctx.font = font(sp.size, 900);
    ctx.fillText(sp.text, rx - 4, y);
  } else {
    ctx.fillStyle = t.sub;
    ctx.font = font(36, 700);
    ctx.fillText('スペース未定', rx, y - 20);
  }

  // サークル名・ペンネーム
  y += 78;
  ctx.fillStyle = t.ink;
  const nm = fitText(ctx, mc.name || 'サークル名', rw, 52, 28, 800);
  ctx.font = font(nm.size, 800);
  ctx.fillText(nm.text, rx, y);
  if (mc.penName) {
    y += 40;
    ctx.fillStyle = t.sub;
    const pn = fitText(ctx, mc.penName, rw, 26, 18, 500);
    ctx.font = font(pn.size, 500);
    ctx.fillText(pn.text, rx, y);
  }

  // 頒布物
  y += 26;
  ctx.fillStyle = t.soft;
  ctx.fillRect(rx, y, rw, 3);
  y += 14;
  const footer = (mc.message ? 34 : 0) + (normalizeHashtags(mc.hashtags).length > 0 ? 34 : 0);
  const listBottom = IMAGE_HEIGHT - 56 - footer;
  const rowH = 54;
  const items = mc.items.filter(it => it.title);
  const fit = Math.max(0, Math.floor((listBottom - y) / rowH));
  const shown = items.length > fit ? items.slice(0, Math.max(0, fit - 1)) : items;
  const badgeOf = (it: MyCircleItem) => (it.type === 'shinkan' ? 'NEW' : typeLabel(it.type) || '頒布');
  // バッジの幅をそろえてタイトルの頭を合わせる
  ctx.font = font(18, 800);
  const lw = Math.max(64, ...shown.map(it => ctx.measureText(badgeOf(it)).width + 20));
  for (const it of shown) {
    const mid = y + rowH / 2;
    // 種別バッジ
    const label = badgeOf(it);
    ctx.font = font(18, 800);
    ctx.fillStyle = it.type === 'shinkan' ? t.accent : t.soft;
    roundRect(ctx, rx, mid - 15, lw, 30, 8);
    ctx.fill();
    ctx.fillStyle = it.type === 'shinkan' ? (dark ? '#18181b' : '#ffffff') : t.ink;
    ctx.textAlign = 'center';
    ctx.fillText(label, rx + lw / 2, mid + 7);
    ctx.textAlign = 'left';
    // 価格（右寄せ）
    const price = priceLabel(it.price);
    ctx.font = font(28, 800);
    const pw = price ? ctx.measureText(price).width : 0;
    if (price) {
      ctx.fillStyle = t.accent;
      ctx.textAlign = 'right';
      ctx.fillText(price, rx + rw, mid + 10);
      ctx.textAlign = 'left';
    }
    // タイトル + 仕様
    const tx = rx + lw + 14;
    const avail = rw - lw - 14 - (pw ? pw + 18 : 0);
    const title = fitText(ctx, it.title, avail, 30, 20, 700);
    ctx.font = font(title.size, 700);
    ctx.fillStyle = t.ink;
    ctx.fillText(title.text, tx, mid + 10);
    if (it.spec) {
      const used = ctx.measureText(title.text).width + 12;
      if (avail - used > 60) {
        const sp = fitText(ctx, it.spec, avail - used, 20, 14, 500);
        ctx.font = font(sp.size, 500);
        ctx.fillStyle = t.sub;
        ctx.fillText(sp.text, tx + used, mid + 10);
      }
    }
    y += rowH;
  }
  if (shown.length < items.length) {
    ctx.font = font(22, 700);
    ctx.fillStyle = t.sub;
    ctx.fillText(`ほか ${items.length - shown.length} 点`, rx, y + 32);
    y += rowH;
  }

  // ひとこと・ハッシュタグ
  let fy = IMAGE_HEIGHT - 56;
  const tags = normalizeHashtags(mc.hashtags);
  if (tags.length > 0) {
    ctx.fillStyle = t.accent;
    const tg = fitText(ctx, tags.join(' '), rw, 24, 16, 700);
    ctx.font = font(tg.size, 700);
    ctx.fillText(tg.text, rx, fy);
    fy -= 34;
  }
  if (mc.message) {
    ctx.fillStyle = t.ink;
    ctx.font = font(22, 500);
    const [line] = wrapText(ctx, mc.message.replace(/\n+/g, ' '), rw, 1);
    ctx.fillText(line, rx, fy);
  }

  ctx.restore();
}

/** 画像ファイルを縦横 maxSide px 以内の JPEG data URL にする（DB に入れる大きさに抑える） */
export async function fileToCutDataUrl(file: Blob, maxSide = 640, quality = 0.86): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s));
    const h = Math.max(1, Math.round(img.naturalHeight * s));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas が使えません');
    // 透過 PNG の背景を白にする（JPEG にすると黒くなるため）
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像を読み込めませんでした'));
    img.src = src;
  });
}

/** 保存前の整形（空の頒布物を落とす・数値をそろえる） */
export function cleanMyCircle(mc: MyCircle): MyCircle {
  const str = (s: string | null) => (s && s.trim() ? s.trim() : null);
  return {
    ...mc,
    name: mc.name.trim(),
    penName: str(mc.penName),
    hall: str(mc.hall),
    block: str(mc.block),
    number: str(mc.number),
    message: str(mc.message),
    hashtags: str(mc.hashtags),
    items: mc.items
      .filter(it => it.title.trim())
      .map(it => ({ ...it, title: it.title.trim(), spec: str(it.spec), price: it.price != null && Number.isFinite(it.price) ? it.price : null })),
  };
}
