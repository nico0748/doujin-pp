// 仲間ボードの入力の正規化と招待コード。

import crypto from 'crypto';
import { normalizeText } from './text';

/** Crockford Base32（I・L・O・U を使わない 32 文字）。読み間違えやすい文字を含まない */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 8;

export const BOARD_LIMITS = {
  /** 1 人が持てる（自分が作った）ボード */
  ownedBoards: 10,
  /** 1 人が入れるボード（自分が作ったものを含む） */
  joinedBoards: 30,
  members: 20,
  entries: 500,
  /** 1 回のリクエストで追加できる件数 */
  entriesPerRequest: 200,
} as const;

export const ENTRY_STATUSES = ['pending', 'bought', 'soldout'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export function generateBoardCode(): string {
  const bytes = crypto.randomBytes(CODE_LENGTH);
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

/** 入力されたコードを照合用にそろえる（小文字・全角・空白・ハイフン、O→0・I/L→1 の打ち間違い） */
export function normalizeBoardCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const s = input.normalize('NFKC').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s) ? s : null;
}

export function text(v: unknown, max: number): string | null {
  const t = normalizeText(v);
  return t ? t.slice(0, max) : null;
}

export function boardName(v: unknown): string | null {
  return text(v, 60);
}

export function nickname(v: unknown): string | null {
  return text(v, 30);
}

export function boardDate(v: unknown): string | null {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

export function entryStatus(v: unknown): EntryStatus | null {
  return typeof v === 'string' && (ENTRY_STATUSES as readonly string[]).includes(v) ? (v as EntryStatus) : null;
}

export interface EntryInput {
  name: string;
  author: string;
  hall: string;
  block: string;
  number: string;
  day: number | null;
  note: string | null;
  sourceCircleId: string | null;
}

/** 追加するサークル 1 件。名前がなければ null */
export function entryInput(raw: unknown): EntryInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const name = text(o.name, 80);
  if (!name) return null;
  const day = typeof o.day === 'number' && Number.isInteger(o.day) && o.day >= 1 && o.day <= 31 ? o.day : null;
  return {
    name,
    author: text(o.author, 80) ?? '',
    hall: text(o.hall, 20) ?? '',
    block: text(o.block, 8) ?? '',
    number: text(o.number, 8) ?? '',
    day,
    note: text(o.note, 200),
    sourceCircleId: typeof o.sourceCircleId === 'string' && o.sourceCircleId.length <= 64 ? o.sourceCircleId : null,
  };
}
