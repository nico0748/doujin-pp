import React from 'react';
import { clsx } from 'clsx';
import type { Point, RouteLeg } from '../../lib/walkable';

export interface RouteMapStop {
  id: string;
  /** 区間の座標系（width × height）での位置 */
  x: number;
  y: number;
  /** 丸の中に出す番号 */
  label: string;
  tone?: 'normal' | 'current' | 'done' | 'warn';
}

interface Props {
  imageUrl: string;
  alt: string;
  /** legs・stops の座標系（通路データの画像サイズ、なければ 101×101 = パーセント） */
  width: number;
  height: number;
  legs: RouteLeg[];
  stops: RouteMapStop[];
  /** パーセント座標 */
  start?: Point | null;
  goal?: Point | null;
  /** 強調する区間（legs の添字）。それ以外は薄く描く */
  highlightLeg?: number | null;
  className?: string;
  onImageClick?: (percent: Point) => void;
}

const TONE: Record<NonNullable<RouteMapStop['tone']>, string> = {
  normal: 'bg-emerald-600 text-white',
  current: 'bg-sky-500 text-white ring-2 ring-white scale-125',
  done: 'bg-zinc-500 text-white',
  warn: 'bg-amber-500 text-zinc-900',
};

/**
 * 会場マップ画像の上に巡回ルートを重ねて描く。
 * 線は SVG（viewBox を区間の座標系に合わせ、画像の伸縮にそのまま追従させる）、
 * 番号の丸は HTML（拡大しても読める大きさのまま）。
 */
export const RouteMapView: React.FC<Props> = ({
  imageUrl, alt, width, height, legs, stops, start, goal, highlightLeg = null, className, onImageClick,
}) => {
  const w = Math.max(1, width - 1);
  const h = Math.max(1, height - 1);
  const pct = (p: Point) => ({ left: `${(p.x / w) * 100}%`, top: `${(p.y / h) * 100}%` });

  const handleClick = onImageClick
    ? (e: React.MouseEvent<HTMLImageElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onImageClick({
          x: Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)),
          y: Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100)),
        });
      }
    : undefined;

  return (
    <div className={clsx('relative select-none', className)}>
      <img
        src={imageUrl}
        alt={alt}
        draggable={false}
        onClick={handleClick}
        className={clsx('block w-full h-auto bg-white', onImageClick && 'cursor-crosshair')}
      />
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {legs.map((leg, i) => {
          if (leg.points.length < 2) return null;
          const d = leg.points.map(p => `${p.x},${p.y}`).join(' ');
          const dim = highlightLeg != null && i !== highlightLeg;
          return (
            <g key={`${leg.from}-${leg.to}-${i}`} opacity={dim ? 0.3 : 1}>
              <polyline points={d} fill="none" stroke="white" strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              <polyline
                points={d}
                fill="none"
                stroke={highlightLeg === i ? '#0ea5e9' : '#059669'}
                strokeWidth={4}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}
      </svg>
      {stops.map(s => (
        <div
          key={s.id}
          className={clsx(
            'absolute -translate-x-1/2 -translate-y-1/2 min-w-5 h-5 px-1 rounded-full text-[10px] font-bold flex items-center justify-center shadow pointer-events-none transition-transform',
            TONE[s.tone ?? 'normal'],
          )}
          style={pct(s)}
        >
          {s.label}
        </div>
      ))}
      {start && <Flag p={{ x: (start.x / 100) * w, y: (start.y / 100) * h }} pct={pct} kind="start" />}
      {goal && <Flag p={{ x: (goal.x / 100) * w, y: (goal.y / 100) * h }} pct={pct} kind="goal" />}
    </div>
  );
};

const Flag: React.FC<{ p: Point; pct: (p: Point) => React.CSSProperties; kind: 'start' | 'goal' }> = ({ p, pct, kind }) => (
  <div
    className={clsx(
      'absolute -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded text-[10px] font-bold text-white shadow pointer-events-none',
      kind === 'start' ? 'bg-emerald-700' : 'bg-rose-600',
    )}
    style={pct(p)}
  >
    {kind === 'start' ? 'S' : 'G'}
  </div>
);
