import * as XLSX from 'xlsx';
import type { Circle, CircleItem } from '../types';

// ---- Column header mapping (Japanese and English) ----
export type CircleRow = Pick<Circle, 'name' | 'author' | 'hall' | 'block' | 'number' | 'status' | 'xUrl' | 'day' | 'priority'>;

const HEADER_MAP: Record<string, keyof CircleRow> = {
  'サークル名': 'name', 'circle': 'name', 'name': 'name',
  '作者名':     'author', 'author': 'author',
  'ホール':     'hall',   'hall': 'hall',
  'ブロック':   'block',  'block': 'block',
  'スペース番号': 'number', 'スペース': 'number', 'number': 'number', 'space': 'number',
  'ステータス': 'status', 'status': 'status',
  'X(Twitter)': 'xUrl', 'x': 'xUrl', 'twitter': 'xUrl', 'xurl': 'xUrl',
  '参加日': 'day', '日程': 'day', 'day': 'day',
  '重要度': 'priority', 'priority': 'priority',
};

/** "2" / "2日目" / "２日目" / "Day2" → 2。読めなければ null */
export function parseDay(text: string): number | null {
  const m = /(\d+)/.exec(String(text ?? '').normalize('NFKC'));
  if (!m) return null;
  const d = Number(m[1]);
  return d >= 1 && d <= 31 ? d : null;
}

const PRIORITY_WORDS: Record<string, number> = {
  '金': 3, 'gold': 3, '銀': 2, 'silver': 2, '銅': 1, 'bronze': 1, '無印': 0, 'なし': 0, 'none': 0,
};

/** "金" / "gold" / "3" → 3。読めなければ 0（無印） */
export function parsePriority(text: string): number {
  const s = String(text ?? '').normalize('NFKC').trim().toLowerCase();
  if (s in PRIORITY_WORDS) return PRIORITY_WORDS[s];
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 0;
}

const PRIORITY_NAMES = ['無印', '銅', '銀', '金'];

const VALID_STATUSES = new Set<string>(['pending', 'bought', 'soldout']);

const TEMPLATE_HEADERS = ['サークル名', '作者名', 'ホール', 'ブロック', 'スペース番号', 'ステータス', 'X(Twitter)', '参加日', '重要度'];
const TEMPLATE_EXAMPLE = ['例：TYPE-MOON', '武内崇', '東1', 'A', '01a', 'pending', 'https://x.com/example', '1', '金'];
const STATUS_NOTE = ['※ステータスは pending / bought / soldout のいずれか。省略すると pending になります。参加日は 1・2…（省略可）、重要度は 金 / 銀 / 銅 / 無印（省略すると無印）。'];

// ---- Parser ----
export function parseCirclesFile(buffer: ArrayBuffer): CircleRow[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' }) as string[][];
  return rowsToCircles(rows);
}

/** 1 行目が見出しの表として読めるか（「サークル名」列があるか） */
export function hasCircleHeader(cells: string[]): boolean {
  return cells.some(h => HEADER_MAP[String(h).trim().toLowerCase()] === 'name');
}

/**
 * 見出し行つきの表（ファイル・貼り付けた CSV/TSV 共通）をサークルの行にする。
 * requireHall=false なら「ホール」列がなくてもよい（貼り付けで既定のホールを補うとき）。
 */
export function rowsToCircles(rows: string[][], options: { requireHall?: boolean } = {}): CircleRow[] {
  const { requireHall = true } = options;
  // Skip leading comment/note rows (starting with ※)
  const dataRows = rows.filter(r => !String(r[0] ?? '').startsWith('※'));
  if (dataRows.length < 2) throw new Error('データが空です');

  const rawHeaders = dataRows[0].map(h => String(h).trim().toLowerCase());
  const fieldMap = rawHeaders.map(h => HEADER_MAP[h] ?? null);

  if (!fieldMap.includes('name')) throw new Error('「サークル名」列が見つかりません');
  if (requireHall && !fieldMap.includes('hall')) throw new Error('「ホール」列が見つかりません');

  const result: CircleRow[] = [];
  for (let i = 1; i < dataRows.length; i++) {
    const cells = dataRows[i];
    const row: Partial<CircleRow> = {};
    fieldMap.forEach((field, idx) => {
      // status field validated separately below; other fields are strings
      const raw = String(cells[idx] ?? '').trim();
      if (field === 'status') row.status = raw as Circle['status'];
      else if (field === 'day') row.day = parseDay(raw);
      else if (field === 'priority') row.priority = parsePriority(raw);
      else if (field) (row as Record<string, string>)[field] = raw;
    });
    if (!row.name) continue; // skip blank rows
    result.push({
      name:   row.name,
      author: row.author ?? '',
      hall:   row.hall ?? '',
      block:  row.block ?? '',
      number: row.number ?? '',
      status: VALID_STATUSES.has(row.status ?? '') ? (row.status as Circle['status']) : 'pending',
      xUrl:   row.xUrl || undefined,
      day:    row.day ?? null,
      priority: row.priority ?? 0,
    });
  }

  if (result.length === 0) throw new Error('インポートできる行がありません');
  return result;
}

// ---- JSON import ----
export interface CirclesJsonPayload {
  circles: CircleRow[];
  circleItems?: Pick<CircleItem, 'title' | 'type' | 'price' | 'quantity'>[];
}

export function parseCirclesJson(json: string): CircleRow[] {
  const data = JSON.parse(json);
  const raw: any[] = Array.isArray(data)
    ? data
    : Array.isArray(data.circles) ? data.circles : [];
  if (raw.length === 0) throw new Error('有効なサークルデータがありません');
  return raw
    .filter(r => r.name)
    .map(r => ({
      name:   String(r.name ?? ''),
      author: String(r.author ?? ''),
      hall:   String(r.hall ?? ''),
      block:  String(r.block ?? ''),
      number: String(r.number ?? ''),
      status: VALID_STATUSES.has(r.status ?? '') ? (r.status as Circle['status']) : 'pending',
      xUrl:   r.xUrl || undefined,
      day:    r.day != null ? parseDay(String(r.day)) : null,
      priority: r.priority != null ? parsePriority(String(r.priority)) : 0,
    }));
}

// ---- Export ----
const dateStr = () => new Date().toISOString().split('T')[0];

function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
}

function circlesToRows(circles: Circle[]): Record<string, string | number>[] {
  return circles.map(c => ({
    'サークル名':   c.name,
    '作者名':       c.author,
    'ホール':       c.hall,
    'ブロック':     c.block,
    'スペース番号': c.number,
    'ステータス':   c.status,
    'X(Twitter)':  c.xUrl ?? '',
    '参加日':       c.day ?? '',
    '重要度':       PRIORITY_NAMES[c.priority ?? 0] ?? '無印',
  }));
}

export function exportCirclesJson(circles: Circle[], circleItems: CircleItem[]): void {
  const payload = { circles, circleItems };
  const json = JSON.stringify(payload, null, 2);
  downloadFile(new File([json], `shopping-list-${dateStr()}.json`, { type: 'application/json' }));
}

export function exportCirclesCsv(circles: Circle[]): void {
  const rows = circlesToRows(circles);
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  downloadFile(new File(['\uFEFF' + csv], `shopping-list-${dateStr()}.csv`, { type: 'text/csv;charset=utf-8' }));
}

export function exportCirclesExcel(circles: Circle[]): void {
  const rows = circlesToRows(circles);
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 24 }, { wch: 16 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 32 }, { wch: 8 }, { wch: 8 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '買い物リスト');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  downloadFile(
    new File([buf], `shopping-list-${dateStr()}.xlsx`, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  );
}

// ---- Template download ----
export function downloadCirclesTemplate(): void {
  const ws = XLSX.utils.aoa_to_sheet([
    TEMPLATE_HEADERS,
    TEMPLATE_EXAMPLE,
    [],
    STATUS_NOTE,
  ]);

  // Column widths
  ws['!cols'] = [
    { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 32 }, { wch: 8 }, { wch: 8 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '買い物リスト');
  XLSX.writeFile(wb, '買い物リスト_テンプレート.xlsx');
}
