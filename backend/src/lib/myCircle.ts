// 「自分のサークル」（即売会にサークル参加するときの情報）の正規化。
// DoujinEvent.myCircle（Json）に保存する前に通し、型・長さ・画像の大きさを揃える。

import { normalizeText } from './text';

export const MY_CIRCLE_MAX_ITEMS = 20;
/** サークルカットの data URL の上限（文字数）。express.json の 2MB に余裕を残す */
export const MY_CIRCLE_MAX_CUT = 900_000;

const ITEM_TYPES = new Set(['shinkan', 'kikan', 'goods', 'other']);
const THEMES = new Set(['emerald', 'sky', 'rose', 'amber', 'violet', 'zinc']);

export interface MyCircleItem {
  type: string;
  title: string;
  spec: string | null;
  price: number | null;
}

export interface MyCircle {
  name: string;
  penName: string | null;
  hall: string | null;
  block: string | null;
  number: string | null;
  day: number | null;
  cutImage: string | null;
  items: MyCircleItem[];
  message: string | null;
  hashtags: string | null;
  theme: string;
}

function text(v: unknown, max: number): string | null {
  const t = normalizeText(v);
  return t ? t.slice(0, max) : null;
}

function int(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/**
 * 不正な値は落とし、名前がなければ null（＝自分のサークルなし）にする。
 * undefined はそのまま返す（部分更新でキーを送らなかったとき）。
 */
export function normalizeMyCircle(input: unknown): MyCircle | null | undefined {
  if (input === undefined) return undefined;
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const name = text(o.name, 80);
  if (!name) return null;
  const cut = typeof o.cutImage === 'string'
    && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(o.cutImage)
    && o.cutImage.length <= MY_CIRCLE_MAX_CUT
    ? o.cutImage
    : null;
  const items = Array.isArray(o.items)
    ? o.items.slice(0, MY_CIRCLE_MAX_ITEMS).flatMap((raw): MyCircleItem[] => {
        if (!raw || typeof raw !== 'object') return [];
        const it = raw as Record<string, unknown>;
        const title = text(it.title, 80);
        if (!title) return [];
        return [{
          type: typeof it.type === 'string' && ITEM_TYPES.has(it.type) ? it.type : 'shinkan',
          title,
          spec: text(it.spec, 40),
          price: int(it.price, 0, 1_000_000),
        }];
      })
    : [];
  return {
    name,
    penName: text(o.penName, 80),
    hall: text(o.hall, 20),
    block: text(o.block, 4),
    number: text(o.number, 8),
    day: int(o.day, 1, 31),
    cutImage: cut,
    items,
    message: text(o.message, 200),
    hashtags: text(o.hashtags, 120),
    theme: typeof o.theme === 'string' && THEMES.has(o.theme) ? o.theme : 'emerald',
  };
}
