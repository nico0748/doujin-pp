import React from 'react';
import { clsx } from 'clsx';
import { DAY_OPTIONS, PRIORITY_LEVELS } from '../../lib/circlePriority';

interface Props {
  day: number | null;
  priority: number;
  onDayChange: (day: number | null) => void;
  onPriorityChange: (priority: number) => void;
}

/** サークル追加・編集で使う「参加日」と「重要度」の入力欄 */
export const DayPriorityFields: React.FC<Props> = ({ day, priority, onDayChange, onPriorityChange }) => (
  <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
    <span className="text-sm text-zinc-400">参加日</span>
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="参加日">
      {[null, ...DAY_OPTIONS].map(d => (
        <button
          key={d ?? 'none'}
          type="button"
          onClick={() => onDayChange(d)}
          aria-pressed={day === d}
          className={clsx(
            'px-2.5 py-1 text-xs rounded-full border transition-colors',
            day === d ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
          )}
        >
          {d ? `${d}日目` : '未設定'}
        </button>
      ))}
    </div>
    <span className="text-sm text-zinc-400">重要度</span>
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="重要度">
      {PRIORITY_LEVELS.map(p => (
        <button
          key={p.value}
          type="button"
          onClick={() => onPriorityChange(p.value)}
          aria-pressed={priority === p.value}
          className={clsx(
            'flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full border transition-colors',
            priority === p.value ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
          )}
        >
          {p.hex && <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.hex }} aria-hidden />}
          {p.label}
        </button>
      ))}
    </div>
    <p className="col-span-2 text-xs text-zinc-600">金・銀は巡回ルートの「重要度優先」で先に回ります。</p>
  </div>
);
