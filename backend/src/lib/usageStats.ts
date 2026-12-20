/**
 * 管理画面「利用状況」の集計で使う純粋関数。
 *
 * 新しく行動ログは取らず、既存のテーブル（サークル・即売会・マップ・ボードなど）から数える。
 * スペースごとの登録人数は、同じ日に同じスペースを登録した人数（uid の重複なし）。
 * 人によって「東7」「東7ホール」「東７」のように書き方が違うので、比べる前にそろえる。
 */

export type SpaceRow = {
  userId: string | null;
  day: number | null;
  hall: string;
  block: string;
  number: string;
  name: string;
};

export type RankedSpace = {
  day: number | null;
  hall: string;
  block: string;
  number: string;
  /** 登録した人数（同じ人が同じスペースを 2 回入れても 1） */
  users: number;
  /** いちばん多く使われているサークル名 */
  name: string;
};

const QUOTES = /["'“”‘’「」『』]/g;
const SPACES = /\s+/g;

/** 全角半角・空白・引用符をそろえる。比較用のキーで、表示には元の書き方を使う。 */
function base(s: string): string {
  return s.normalize('NFKC').replace(QUOTES, '').replace(SPACES, '');
}

export function normalizeHall(hall: string): string {
  return base(hall).replace(/ホール$/u, '').toLowerCase();
}

export function normalizeBlock(block: string): string {
  return base(block);
}

export function normalizeNumber(num: string): string {
  return base(num).toLowerCase();
}

export function spaceKey(row: Pick<SpaceRow, 'day' | 'hall' | 'block' | 'number'>): string {
  return [row.day ?? '', normalizeHall(row.hall), normalizeBlock(row.block), normalizeNumber(row.number)].join('|');
}

function mostCommon(counts: Map<string, number>): string {
  let best = '';
  let bestN = -1;
  for (const [value, n] of counts) {
    if (n > bestN || (n === bestN && value < best)) {
      best = value;
      bestN = n;
    }
  }
  return best;
}

/**
 * スペースごとに登録人数を数え、多い順に並べる。
 * ブロックも番号も空のサークル（スペース未定）は数えない。
 * minUsers 未満のスペースは出さない（1 人だけの登録から個人の買い物リストが透けないように）。
 */
export function rankSpaces(
  rows: SpaceRow[],
  opts: { minUsers?: number; limit?: number } = {},
): RankedSpace[] {
  const minUsers = Math.max(1, opts.minUsers ?? 2);
  const limit = Math.max(1, opts.limit ?? 100);
  type Acc = {
    first: SpaceRow;
    users: Set<string>;
    names: Map<string, number>;
    labels: Map<string, number>;
  };
  const groups = new Map<string, Acc>();
  for (const row of rows) {
    if (!row.userId) continue;
    if (!normalizeBlock(row.block) && !normalizeNumber(row.number)) continue;
    const key = spaceKey(row);
    let acc = groups.get(key);
    if (!acc) {
      acc = { first: row, users: new Set(), names: new Map(), labels: new Map() };
      groups.set(key, acc);
    }
    acc.users.add(row.userId);
    const name = row.name.trim();
    if (name) acc.names.set(name, (acc.names.get(name) ?? 0) + 1);
    const label = [row.hall.trim(), row.block.trim(), row.number.trim()].join('\u0000');
    acc.labels.set(label, (acc.labels.get(label) ?? 0) + 1);
  }
  const out: RankedSpace[] = [];
  for (const acc of groups.values()) {
    if (acc.users.size < minUsers) continue;
    const [hall, block, number] = mostCommon(acc.labels).split('\u0000');
    out.push({
      day: acc.first.day,
      hall,
      block,
      number,
      users: acc.users.size,
      name: mostCommon(acc.names),
    });
  }
  out.sort(
    (a, b) =>
      b.users - a.users ||
      (a.day ?? 0) - (b.day ?? 0) ||
      normalizeHall(a.hall).localeCompare(normalizeHall(b.hall), 'ja') ||
      normalizeBlock(a.block).localeCompare(normalizeBlock(b.block), 'ja') ||
      normalizeNumber(a.number).localeCompare(normalizeNumber(b.number), 'ja', { numeric: true }),
  );
  return out.slice(0, limit);
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 日本時間での日付（YYYY-MM-DD） */
export function jstDay(date: Date): string {
  return new Date(date.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 日本時間で今日を含む直近 days 日の 0 時（UTC の Date） */
export function jstWindowStart(now: Date, days: number): Date {
  const today = jstDay(now);
  const startOfToday = new Date(`${today}T00:00:00+09:00`);
  return new Date(startOfToday.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
}

/** 抜けている日を 0 で埋めて、古い順に days 日分並べる。 */
export function fillDays<K extends string>(
  now: Date,
  days: number,
  series: Record<K, Array<{ day: string; n: number }>>,
): Array<{ date: string } & Record<K, number>> {
  const start = jstWindowStart(now, days);
  const keys = Object.keys(series) as K[];
  const lookup = new Map<K, Map<string, number>>();
  for (const k of keys) lookup.set(k, new Map(series[k].map((r) => [r.day, r.n])));
  const out: Array<{ date: string } & Record<K, number>> = [];
  for (let i = 0; i < days; i++) {
    const date = jstDay(new Date(start.getTime() + i * 24 * 60 * 60 * 1000));
    const row = { date } as { date: string } & Record<K, number>;
    for (const k of keys) (row as Record<K, number>)[k] = lookup.get(k)!.get(date) ?? 0;
    out.push(row);
  }
  return out;
}

/** $queryRaw の COUNT は bigint で返るので number にそろえる。 */
export function toNumber(v: unknown): number {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return 0;
}
