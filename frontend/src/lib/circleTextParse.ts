// ============================================================
// まとめて登録: 貼り付けたテキストからサークルを読み取る
//
//   1. 1 行目に「サークル名」などの見出しがあれば CSV / TSV の表として読む
//   2. なければ 1 行 1 サークルとして読む。行の中から
//        日程（2日目 / Day2）・重要度（金 / 【銀】 / ★★）・X の URL・ホール（東7 / 西1ホール）・
//        スペース（A-01a / 東ア12b / ポ-34ab）を取り出し、残りをサークル名と作家名にする
//        （「名前 / 作家」「名前（作家）」「名前<TAB>作家」）
// ============================================================

import { hasCircleHeader, parseDay, parsePriority, rowsToCircles, type CircleRow } from './circlesCsv';

export interface ParseDefaults {
  /** ホールが書かれていない行に入れるホール */
  hall?: string;
  day?: number | null;
  priority?: number;
}

export interface ParsedLine {
  /** 1 始まりの行番号（表のときはデータ行の番号） */
  line: number;
  raw: string;
  row: CircleRow | null;
  /** 登録はできるが確かめてほしいこと */
  warnings: string[];
  /** 登録できない理由 */
  error?: string;
}

export interface ParseResult {
  kind: 'table' | 'lines';
  lines: ParsedLine[];
}

const DASH = '[-‐‑‒–—―ー－−]';
const DIGIT = '[0-9０-９]';
const HALL_RE = new RegExp(`^((?:東|西|南|北)${DIGIT}{0,2})(?:ホール)?$|^([A-Za-zＡ-Ｚａ-ｚ0-9０-９]{1,3})ホール$`);
// [ホール] ブロック [-] 番号 [a|b|ab]
const SPACE_RE = new RegExp(
  `^(?:((?:東|西|南|北)${DIGIT}{0,2}))?` +
  `([A-Za-zＡ-Ｚａ-ｚぁ-ゖァ-ヺ])` +
  `${DASH}?` +
  `(${DIGIT}{1,3})` +
  `([abａｂ]{1,2}|[ABＡＢ]{1,2})?$`,
);
const DAY_RE = /^(?:[(（[【]?)(?:(\d+|[０-９]+)日目|day\s*(\d+))(?:[)）\]】]?)$/i;
const PRIORITY_RE = /^[[【(（]?(金|銀|銅|無印)[\]】)）]?$/;
const STARS_RE = /^[★☆]{1,3}$/;
const URL_RE = /^https?:\/\/\S+$/i;

/** 貼り付けたテキストを読む */
export function parseCircleText(text: string, defaults: ParseDefaults = {}): ParseResult {
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n');
  const firstIdx = rawLines.findIndex(l => l.trim() !== '');
  if (firstIdx >= 0) {
    const delimiter = rawLines[firstIdx].includes('\t') ? '\t' : ',';
    const header = splitDelimited(rawLines[firstIdx], delimiter);
    if (hasCircleHeader(header)) return parseTable(rawLines.slice(firstIdx).join('\n'), delimiter, defaults);
  }

  const lines: ParsedLine[] = [];
  rawLines.forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith('#') || t.startsWith('//')) return;
    lines.push(parseLine(raw, i + 1, defaults));
  });
  return { kind: 'lines', lines };
}

function parseTable(text: string, delimiter: string, defaults: ParseDefaults): ParseResult {
  const table = parseDelimited(text, delimiter);
  let rows: CircleRow[];
  try {
    rows = rowsToCircles(table, { requireHall: false });
  } catch (e) {
    return { kind: 'table', lines: [{ line: 1, raw: table[0]?.join(delimiter) ?? '', row: null, warnings: [], error: e instanceof Error ? e.message : '表を読めませんでした' }] };
  }
  return {
    kind: 'table',
    lines: rows.map((r, i) => {
      const row = applyDefaults(r, defaults, { day: r.day != null, priority: (r.priority ?? 0) > 0 });
      return { line: i + 1, raw: [r.hall, r.block, r.number, r.name].filter(Boolean).join(' '), row, warnings: warningsOf(row) };
    }),
  };
}

/** 1 行 1 サークルの行を読む */
export function parseLine(raw: string, line: number, defaults: ParseDefaults = {}): ParsedLine {
  // タブ区切りは「名前<TAB>作家」の区切りとして残す
  const cells = raw.split('\t').map(c => c.trim()).filter(Boolean);
  const head = cells[0] ?? '';
  const tailCells = cells.slice(1);

  let hall = '';
  let block = '';
  let number = '';
  let day: number | null = null;
  let priority: number | null = null;
  let xUrl: string | undefined;
  const rest: string[] = [];

  for (const token of head.split(/[\s\u3000]+/).filter(Boolean)) {
    const n = token.normalize('NFKC');
    let m: RegExpExecArray | null;
    if (!xUrl && URL_RE.test(token)) {
      xUrl = token;
    } else if (day == null && (m = DAY_RE.exec(n))) {
      day = parseDay(m[1] ?? m[2]);
    } else if (priority == null && (m = PRIORITY_RE.exec(token))) {
      priority = parsePriority(m[1]);
    } else if (priority == null && STARS_RE.test(token)) {
      priority = Math.min(3, [...token].filter(ch => ch === '★').length);
    } else if (!block && !hall && rest.length === 0 && (m = HALL_RE.exec(token))) {
      hall = (m[1] ?? `${m[2]}ホール`).normalize('NFKC');
    } else if (!block && rest.length === 0 && (m = SPACE_RE.exec(token))) {
      if (m[1]) hall = m[1].normalize('NFKC');
      block = m[2].normalize('NFKC');
      number = `${m[3].normalize('NFKC')}${(m[4] ?? '').normalize('NFKC').toLowerCase()}`;
    } else {
      rest.push(token);
    }
  }

  // 名前の後ろに書かれたスペース（「名前 A-01a」）。名前の一部と紛れないよう、
  // ハイフンか a/b が付いているものだけを拾う
  if (!block) {
    for (let i = rest.length - 1; i >= 0; i--) {
      const m = SPACE_RE.exec(rest[i]);
      if (m && (new RegExp(DASH).test(rest[i]) || m[4])) {
        if (m[1] && !hall) hall = m[1].normalize('NFKC');
        block = m[2].normalize('NFKC');
        number = `${m[3].normalize('NFKC')}${(m[4] ?? '').normalize('NFKC').toLowerCase()}`;
        rest.splice(i, 1);
        break;
      }
    }
  }

  // 残りの中の X の URL（タブの後ろなど）
  const tailText = tailCells.filter(c => {
    if (!xUrl && URL_RE.test(c)) {
      xUrl = c;
      return false;
    }
    return true;
  });

  const { name, author } = splitNameAuthor(rest.join(' '), tailText);
  if (!name) {
    return { line, raw, row: null, warnings: [], error: 'サークル名が見つかりません' };
  }
  const row = applyDefaults(
    {
      name,
      author,
      hall,
      block,
      number,
      status: 'pending',
      xUrl,
      day,
      priority: priority ?? 0,
    },
    defaults,
    { day: day != null, priority: priority != null },
  );
  return { line, raw, row, warnings: warningsOf(row) };
}

/** 「名前 / 作家」「名前（作家）」「名前<TAB>作家」 */
export function splitNameAuthor(text: string, tail: string[] = []): { name: string; author: string } {
  const t = text.trim();
  if (tail.length > 0) return { name: t || tail[0], author: (t ? tail[0] : tail[1]) ?? '' };
  const slash = /\s*[/／]\s*/.exec(t);
  if (slash && slash.index > 0) {
    return { name: t.slice(0, slash.index).trim(), author: t.slice(slash.index + slash[0].length).trim() };
  }
  const paren = /^(.+?)\s*[(（]([^()（）]+)[)）]$/.exec(t);
  if (paren) return { name: paren[1].trim(), author: paren[2].trim() };
  return { name: t, author: '' };
}

function applyDefaults(row: CircleRow, d: ParseDefaults, given: { day: boolean; priority: boolean }): CircleRow {
  return {
    ...row,
    hall: row.hall || d.hall?.trim() || '',
    day: given.day ? row.day : d.day ?? null,
    priority: given.priority ? row.priority : d.priority ?? 0,
  };
}

function warningsOf(row: CircleRow): string[] {
  const w: string[] = [];
  if (!row.block || !row.number) w.push('スペース番号なし');
  if (!row.hall) w.push('ホールなし');
  return w;
}

// ── CSV / TSV ───────────────────────────────────────────────────────

function splitDelimited(line: string, delimiter: string): string[] {
  return parseDelimited(line, delimiter)[0] ?? [];
}

/** 引用符（"…"、"" はエスケープ）に対応した区切り文字テキストの読み取り */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

/** 登録用に、読み取れた行だけを返す */
export function importableRows(result: ParseResult): CircleRow[] {
  return result.lines.flatMap(l => (l.row ? [l.row] : []));
}

export type { CircleRow };
