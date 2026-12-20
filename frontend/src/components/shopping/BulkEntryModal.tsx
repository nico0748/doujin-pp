import React, { useMemo, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { AlertTriangle, Check, ChevronDown, FileUp, XCircle } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { DayPriorityFields } from './DayPriorityFields';
import { DAY_OPTIONS, PRIORITY_LEVELS, dayLabel, priorityLevel } from '../../lib/circlePriority';
import { CIRCLE_COLORS, type CircleColorKey } from '../../lib/circleColors';
import {
  checklistToRows, decodeChecklist, defaultDayMap, isChecklist, parseChecklist,
  type ChecklistCircle, type ChecklistMapping, type ImportCircleRow,
} from '../../lib/webCatalogChecklist';
import { parseCircleText, type CircleRow, type ParsedLine } from '../../lib/circleTextParse';
import type { Circle, DoujinEvent } from '../../types';

interface Props {
  event: DoujinEvent;
  /** この即売会に登録済みのサークル（重複の判定に使う） */
  existing: Circle[];
  onSubmit: (rows: ImportCircleRow[]) => Promise<void>;
  onClose: () => void;
}

const PLACEHOLDER = `東7 A-01a 夜更かし工房 / 星野ねこ
2日目 金 西1 あ-23b しずく堂（雨宮）
B-10 星屑ノート https://x.com/example`;

function dupKey(c: Pick<Circle, 'hall' | 'block' | 'number'>): string | null {
  if (!c.block || !c.number) return null;
  return `${c.hall.normalize('NFKC')}|${c.block.normalize('NFKC')}|${c.number.normalize('NFKC').toLowerCase()}`;
}

/**
 * まとめて登録。1 行 1 サークルのテキスト、または見出し付きの CSV / TSV（表計算ソフトからのコピー）を
 * 貼り付けると、その場で読み取り結果を見せてから登録する。
 */
export const BulkEntryModal: React.FC<Props> = ({ event, existing, onSubmit, onClose }) => {
  const [text, setText] = useState('');
  const [hall, setHall] = useState('');
  const [day, setDay] = useState<number | null>(null);
  const [priority, setPriority] = useState(0);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const halls = useMemo(() => [...new Set(existing.map(c => c.hall).filter(Boolean))], [existing]);
  const fileRef = useRef<HTMLInputElement>(null);

  // Web カタログのお気に入り CSV（ファイルでも貼り付けでも）
  const checklist = useMemo(() => (isChecklist(text) ? parseChecklist(text) : null), [text]);
  const [overrides, setOverrides] = useState<{
    day: Record<string, number | null>;
    hall: Record<string, string>;
    color: ChecklistMapping['color'];
  }>({ day: {}, hall: {}, color: {} });
  const clInfo = useMemo(() => {
    if (!checklist) return null;
    const circles = checklist.circles;
    const count = <K extends string | number>(key: (c: ChecklistCircle) => K) => {
      const m = new Map<K, number>();
      for (const c of circles) m.set(key(c), (m.get(key(c)) ?? 0) + 1);
      return m;
    };
    return {
      weekdays: count(c => c.weekday),
      areas: count(c => c.area),
      colors: new Map([...count(c => c.color).entries()].sort((a, b) => a[0] - b[0])),
      defaultDays: defaultDayMap(checklist.circles.map(c => c.weekday), event.date),
    };
  }, [checklist, event.date]);
  const mapping: ChecklistMapping | null = clInfo && {
    day: { ...clInfo.defaultDays, ...overrides.day },
    hall: Object.fromEntries([...clInfo.areas.keys()].map(a => [a, overrides.hall[a] ?? a])),
    color: Object.fromEntries([...clInfo.colors.keys()].map(c => [c, overrides.color[c] ?? { priority: 0, colorKey: null }])),
  };

  const result = useMemo(() => {
    if (checklist && mapping) {
      const rows = checklistToRows(checklist, mapping);
      const lines: ParsedLine[] = rows.map((row, i) => ({ line: i + 1, raw: row.name, row, warnings: [] }));
      if (checklist.invalid > 0) {
        lines.push({ line: rows.length + 1, raw: `スペース番号のない行 ${checklist.invalid} 件`, row: null, warnings: [], error: '読み込めません' });
      }
      return { kind: 'checklist' as const, lines };
    }
    return parseCircleText(text, { hall, day, priority });
    // mapping は overrides と clInfo から決まる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, hall, day, priority, checklist, clInfo, overrides]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const decoded = decodeChecklist(await file.arrayBuffer());
    setOverrides({ day: {}, hall: {}, color: {} });
    setText(decoded);
  };

  const existingKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const c of existing) {
      const k = dupKey(c);
      if (k) keys.add(k);
      keys.add(`name|${c.name.trim()}`);
    }
    return keys;
  }, [existing]);
  const isDuplicate = (r: CircleRow) => {
    const k = dupKey(r);
    return (k != null && existingKeys.has(k)) || existingKeys.has(`name|${r.name.trim()}`);
  };

  const readable = result.lines.filter(l => l.row);
  const duplicates = readable.filter(l => isDuplicate(l.row!));
  const toAdd = readable.filter(l => !(skipDuplicates && isDuplicate(l.row!))).map(l => l.row as ImportCircleRow);
  const errors = result.lines.filter(l => l.error);

  const handleSubmit = async () => {
    if (toAdd.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(toAdd);
    } catch (e) {
      setError(e instanceof Error ? e.message : '登録できませんでした');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog label="まとめて登録" onClose={onClose} className="max-w-lg p-5 max-h-[92dvh] flex flex-col">
      <div className="mb-3">
        <h2 className="text-lg font-bold text-zinc-100">まとめて登録</h2>
        <p className="text-xs text-zinc-500">{event.name} に 1 行 1 サークルで追加します。表計算ソフトの表（見出し付き）を貼り付けても読み込めます。</p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={7}
          aria-label="サークルの一覧"
          className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 font-mono placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
        />

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300"
          >
            <FileUp className="w-3.5 h-3.5" />
            Webカタログのお気に入り CSV を読み込む
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
          {text && (
            <button type="button" onClick={() => setText('')} className="ml-auto text-xs text-zinc-500 hover:text-zinc-300">
              クリア
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowHelp(v => !v)}
          className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300"
          aria-expanded={showHelp}
        >
          <ChevronDown className={clsx('w-3.5 h-3.5 transition-transform', showHelp && 'rotate-180')} />
          書き方
        </button>
        {showHelp && (
          <ul className="text-xs text-zinc-400 space-y-1 bg-zinc-800/50 rounded-lg p-3 leading-relaxed">
            <li>・スペースは <code>A-01a</code>・<code>東ア12b</code>・<code>西2 あ-34ab</code> のように書けます（ホールは省略可）。</li>
            <li>・作家名は <code>名前 / 作家</code> か <code>名前（作家）</code>、タブ区切りなら 2 つ目の欄。</li>
            <li>・<code>2日目</code> / <code>Day2</code> で日程、<code>金</code>・<code>【銀】</code>・<code>★★</code> で重要度、X の URL も行のどこに書いても拾います。</li>
            <li>・空行と <code>#</code> で始まる行は飛ばします。</li>
            <li>・コミケ Webカタログのお気に入り CSV（DVD-ROM カタログのチェックリスト形式）は、ファイルでも中身の貼り付けでも読み込めます。</li>
            <li>・表を貼るときは 1 行目に「サークル名」「ホール」「ブロック」「スペース番号」などの見出しを付けてください。</li>
          </ul>
        )}

        {checklist && clInfo && mapping && (
          <div className="space-y-3 rounded-lg border border-emerald-900 bg-emerald-950/20 p-3">
            <div className="text-xs text-emerald-300">
              Webカタログのお気に入り{checklist.eventName ? `（${checklist.eventName}）` : ''}を {checklist.circles.length} 件読み取りました。対応を確かめてください。
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-zinc-500">曜日 → 日程</div>
              {[...clInfo.weekdays.entries()].map(([w, n]) => (
                <label key={w} className="flex items-center gap-2 text-sm">
                  <span className="w-16 text-zinc-300">{w || '（なし）'}</span>
                  <span className="w-12 text-xs text-zinc-500">{n} 件</span>
                  <select
                    value={mapping.day[w] ?? ''}
                    onChange={e => setOverrides(o => ({ ...o, day: { ...o.day, [w]: e.target.value ? Number(e.target.value) : null } }))}
                    className="bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-sm text-zinc-100"
                  >
                    <option value="">日程なし</option>
                    {DAY_OPTIONS.map(d => <option key={d} value={d}>{d}日目</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-zinc-500">地区 → ホール（会場マップのホール名に合わせると位置が引けます）</div>
              {[...clInfo.areas.entries()].map(([a, n]) => (
                <label key={a} className="flex items-center gap-2 text-sm">
                  <span className="w-16 text-zinc-300">{a || '（なし）'}</span>
                  <span className="w-12 text-xs text-zinc-500">{n} 件</span>
                  <input
                    value={mapping.hall[a] ?? ''}
                    onChange={e => setOverrides(o => ({ ...o, hall: { ...o.hall, [a]: e.target.value } }))}
                    list="bulk-entry-halls"
                    className="flex-1 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-sm text-zinc-100"
                  />
                </label>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-zinc-500">お気に入りの色 → 重要度・色分け</div>
              {[...clInfo.colors.entries()].map(([c, n]) => {
                const cm = mapping.color[c];
                const setColor = (next: Partial<{ priority: number; colorKey: CircleColorKey | null }>) =>
                  setOverrides(o => ({ ...o, color: { ...o.color, [c]: { ...cm, ...next } } }));
                return (
                  <div key={c} className="flex items-center gap-2 text-sm flex-wrap">
                    <span className="w-16 text-zinc-300">{c ? `色 ${c}` : '色なし'}</span>
                    <span className="w-12 text-xs text-zinc-500">{n} 件</span>
                    <select
                      value={cm.priority}
                      onChange={e => setColor({ priority: Number(e.target.value) })}
                      aria-label={`色 ${c} の重要度`}
                      className="bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-sm text-zinc-100"
                    >
                      {PRIORITY_LEVELS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                    <select
                      value={cm.colorKey ?? ''}
                      onChange={e => setColor({ colorKey: (e.target.value || null) as CircleColorKey | null })}
                      aria-label={`色 ${c} の色分け`}
                      className="bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-sm text-zinc-100"
                    >
                      <option value="">色分けなし</option>
                      {CIRCLE_COLORS.map(col => <option key={col.key} value={col.key}>{col.name}</option>)}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className={clsx('space-y-2 rounded-lg border border-zinc-800 p-3', checklist && 'hidden')}>
          <div className="text-xs text-zinc-500">書かれていない行に入れる値</div>
          <label className="flex items-center gap-3">
            <span className="text-sm text-zinc-400 w-12">ホール</span>
            <input
              value={hall}
              onChange={e => setHall(e.target.value)}
              list="bulk-entry-halls"
              placeholder="例: 東7"
              className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm text-zinc-100"
            />
            <datalist id="bulk-entry-halls">
              {halls.map(h => <option key={h} value={h} />)}
            </datalist>
          </label>
          <DayPriorityFields day={day} priority={priority} onDayChange={setDay} onPriorityChange={setPriority} />
        </div>

        {result.lines.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
              <span className="text-zinc-400">
                {result.kind === 'checklist' ? 'Webカタログから' : result.kind === 'table' ? '表として読み取り' : '1 行 1 サークルとして読み取り'}：
                <span className="text-emerald-400"> 登録 {toAdd.length} 件</span>
                {errors.length > 0 && <span className="text-red-400"> ・読めない行 {errors.length}</span>}
              </span>
              {duplicates.length > 0 && (
                <label className="flex items-center gap-1.5 text-zinc-400">
                  <input type="checkbox" checked={skipDuplicates} onChange={e => setSkipDuplicates(e.target.checked)} />
                  登録済み {duplicates.length} 件を飛ばす
                </label>
              )}
            </div>
            <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 max-h-64 overflow-y-auto">
              {result.lines.map(l => (
                <PreviewRow key={`${l.line}-${l.raw}`} line={l} duplicate={!!l.row && isDuplicate(l.row)} skipped={!!l.row && skipDuplicates && isDuplicate(l.row)} />
              ))}
            </ul>
          </div>
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>

      <div className="flex gap-2 pt-3">
        <Button type="button" variant="outline" className="flex-1" onClick={onClose}>キャンセル</Button>
        <Button type="button" className="flex-1" onClick={handleSubmit} disabled={submitting || toAdd.length === 0}>
          {submitting ? '登録中…' : `${toAdd.length} 件を登録`}
        </Button>
      </div>
    </Dialog>
  );
};

const PreviewRow: React.FC<{ line: ParsedLine; duplicate: boolean; skipped: boolean }> = ({ line, duplicate, skipped }) => {
  const r = line.row;
  if (!r) {
    return (
      <li className="flex items-start gap-2 px-3 py-2 text-xs">
        <XCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="text-zinc-500 truncate">{line.line} 行目: {line.raw}</div>
          <div className="text-red-400">{line.error}</div>
        </div>
      </li>
    );
  }
  const p = priorityLevel(r.priority);
  const space = [r.hall, [r.block, r.number].filter(Boolean).join('-')].filter(Boolean).join(' ');
  const notes = [...line.warnings, ...(duplicate ? ['登録済み'] : [])];
  return (
    <li className={clsx('flex items-start gap-2 px-3 py-2 text-xs', skipped && 'opacity-40')}>
      {notes.length > 0
        ? <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
        : <Check className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0 mt-0.5" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          {space && <span className="font-mono text-zinc-300">{space}</span>}
          <span className="text-zinc-100">{r.name}</span>
          {r.author && <span className="text-zinc-500">/ {r.author}</span>}
          {r.day != null && <span className="text-zinc-500">{dayLabel(r.day)}</span>}
          {p.hex && <span className="px-1 rounded text-[10px] font-bold" style={{ backgroundColor: `${p.hex}33`, color: p.hex }}>{p.label}</span>}
          {r.xUrl && <span className="text-sky-500">X</span>}
        </div>
        {notes.length > 0 && <div className="text-amber-400">{notes.join('・')}{skipped ? '（飛ばします）' : ''}</div>}
      </div>
    </li>
  );
};
