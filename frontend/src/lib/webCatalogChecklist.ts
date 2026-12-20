// ============================================================
// コミケ Web カタログのお気に入り CSV（DVD-ROM カタログのチェックリスト形式）の読み込み
//
//   Header,ComicMarketCD-ROMCatalog,ComicMarket107,UTF-8,…
//   Color,1,…
//   Circle,通し番号,色,ページ,カット位置,曜日,地区,ブロック,スペース番号,ジャンル,
//          サークル名,よみ,執筆者名,発行誌名,URL,メール,補足説明,メモ,地図X,地図Y,配置,
//          スペース番号補助(0=a / 1=b),…（以降は版によって増える）
//
// 曜日（土・日…）は即売会の何日目か、地区（東・西・南）はホール名に、
// お気に入りの色は重要度と色分けに、読み込むときに対応を選べるようにする。
// ============================================================

import type { CircleRow } from './circlesCsv';
import type { CircleColorKey } from './circleColors';

export interface ChecklistCircle {
  serial: string;
  /** お気に入りの色番号（1〜）。0 や空は色なし */
  color: number;
  weekday: string;
  area: string;
  block: string;
  /** "01a" のように a/b まで含めた番号 */
  number: string;
  name: string;
  kana: string;
  author: string;
  url: string;
  memo: string;
  xUrl?: string;
}

export interface Checklist {
  /** Header 行の即売会名（ComicMarket107 など） */
  eventName: string | null;
  circles: ChecklistCircle[];
  /** Circle 行のうち読めなかった行の数 */
  invalid: number;
}

const HEADER_ID = 'ComicMarketCD-ROMCatalog';

export function isChecklist(text: string): boolean {
  const first = text.replace(/^\ufeff/, '').split(/\r?\n/, 1)[0] ?? '';
  return first.startsWith('Header,') && first.includes(HEADER_ID);
}

/**
 * ファイルの中身を文字列にする。Header 行に UTF-8 とあればそのまま、
 * そうでなければ（古い Windows 版は Shift_JIS）Shift_JIS としても読んでみる。
 */
export function decodeChecklist(buffer: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  const header = utf8.split(/\r?\n/, 1)[0] ?? '';
  if (/utf-?8/i.test(header) || !utf8.includes('\ufffd')) return utf8;
  try {
    return new TextDecoder('shift_jis').decode(buffer);
  } catch {
    return utf8;
  }
}

/** 引用符付き CSV の 1 行を分ける（チェックリストは 1 行 1 レコード） */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === ',') {
      out.push(cell);
      cell = '';
    } else {
      cell += ch;
    }
  }
  out.push(cell);
  return out;
}

const X_URL = /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/[^\s,]+/i;

export function parseChecklist(text: string): Checklist {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/);
  let eventName: string | null = null;
  const circles: ChecklistCircle[] = [];
  let invalid = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const f = splitCsvLine(line);
    if (f[0] === 'Header') {
      eventName = f[2] ? f[2].trim() : null;
      continue;
    }
    if (f[0] !== 'Circle') continue;
    const name = (f[10] ?? '').trim();
    const block = (f[7] ?? '').trim().normalize('NFKC');
    const spaceNo = (f[8] ?? '').trim().normalize('NFKC');
    if (!name || !block || !/^\d+$/.test(spaceNo)) {
      invalid++;
      continue;
    }
    const sub = (f[21] ?? '').trim();
    const half = sub === '0' ? 'a' : sub === '1' ? 'b' : '';
    const url = (f[14] ?? '').trim();
    const xUrl = [url, ...f.slice(22)].map(s => s.trim()).find(s => X_URL.test(s));
    circles.push({
      serial: (f[1] ?? '').trim(),
      color: Number((f[2] ?? '').trim()) || 0,
      weekday: (f[5] ?? '').trim(),
      area: (f[6] ?? '').trim(),
      block,
      number: `${spaceNo.padStart(2, '0')}${half}`,
      name,
      kana: (f[11] ?? '').trim(),
      author: (f[12] ?? '').trim(),
      url: url && !X_URL.test(url) ? url : '',
      memo: (f[17] ?? '').trim(),
      xUrl,
    });
  }
  return { eventName, circles, invalid };
}

// ── 対応づけ ─────────────────────────────────────────────────────

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function weekdayIndex(w: string): number {
  return WEEKDAYS.indexOf(w.trim().charAt(0));
}

/**
 * 曜日 → 何日目。即売会の初日が分かればその曜日を 1 日目として数え、
 * 分からなければ 土 → 日 → 月 … の順（週末開催が多いため）に 1, 2, … を振る。
 */
export function defaultDayMap(weekdays: string[], eventDate?: string | null): Record<string, number> {
  const uniq = [...new Set(weekdays.filter(Boolean))];
  let first = 6; // 土
  if (eventDate) {
    const d = new Date(`${eventDate}T00:00:00`);
    if (!Number.isNaN(d.getTime())) first = d.getDay();
  }
  const rank = (w: string) => {
    const i = weekdayIndex(w);
    return i < 0 ? 99 : (i - first + 7) % 7;
  };
  const sorted = uniq.sort((a, b) => rank(a) - rank(b));
  const out: Record<string, number> = {};
  sorted.forEach((w, i) => {
    out[w] = rank(w) < 7 ? rank(w) + 1 : i + 1;
  });
  return out;
}

export interface ChecklistMapping {
  /** 曜日 → 何日目（null は日程なし） */
  day: Record<string, number | null>;
  /** 地区 → ホール名 */
  hall: Record<string, string>;
  /** お気に入りの色番号 → 重要度・色分け */
  color: Record<number, { priority: number; colorKey: CircleColorKey | null }>;
}

export type ImportCircleRow = CircleRow & { color?: CircleColorKey | null };

export function checklistToRows(list: Checklist, mapping: ChecklistMapping): ImportCircleRow[] {
  return list.circles.map(c => {
    const cm = mapping.color[c.color];
    return {
      name: c.name,
      author: c.author,
      hall: mapping.hall[c.area] ?? c.area,
      block: c.block,
      number: c.number,
      status: 'pending' as const,
      xUrl: c.xUrl,
      day: c.weekday in mapping.day ? mapping.day[c.weekday] : null,
      priority: cm?.priority ?? 0,
      color: cm?.colorKey ?? null,
    };
  });
}
