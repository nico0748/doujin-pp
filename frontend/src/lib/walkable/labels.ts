// ============================================================
// 島のラベル付け（ブロック名・番号）と、サークルの配置場所の解決
//
// 島のスペースは外周を回る順に並んでいるので、
//   「どのスペースを何番にして、どちら回りに数えるか」＋「ブロック名」
// を決めれば、ブロック・番号（例: A-12b）からスペースが一意に決まる。
// ============================================================

import type { Point } from './types';
import { halfAnchor, numberIsland, type Island, type SpaceCell } from './spaces';

export interface IslandLabel {
  /** ブロック名（例: "A", "あ", "ア"）。大文字と小文字は区別する（コミケでは別ブロック） */
  block: string;
  /** firstNumber にするスペースの、island.cellIds 内での位置 */
  startIndex: number;
  /** true なら cellIds の順に数える */
  forward: boolean;
  /** startIndex のスペースの番号（既定 1）。長いブロックが通路で分かれているとき 2 つ目の島は途中の番号から始まる */
  firstNumber: number;
}

/** 島 id → ラベル */
export type IslandLabels = Record<number, IslandLabel>;

/** ブロック名の表記ゆれをそろえる（全角英数→半角、前後の空白）。大文字小文字はそのまま */
export function normalizeBlock(block: string): string {
  return block.normalize('NFKC').trim();
}

export interface SpaceNumber {
  number: number;
  /** a / b の机半分。"ab"（両方）や指定なしは null */
  half: 'a' | 'b' | null;
}

/**
 * スペース番号の文字列を読む。"12", "12a", "１２ｂ", "12-b", "12ab", "A-12a"（先頭のブロック名は無視）。
 * 数字が無ければ null。
 */
export function parseSpaceNumber(text: string): SpaceNumber | null {
  const s = text.normalize('NFKC').trim().toLowerCase();
  const m = /(\d+)\s*-?\s*(ab|a|b)?\s*$/.exec(s);
  if (!m) return null;
  const half = m[2] === 'a' ? 'a' : m[2] === 'b' ? 'b' : null;
  return { number: Number(m[1]), half };
}

export interface SpaceLocation {
  islandId: number;
  cellId: number;
  /** ピンを置く位置（a/b があればその半分の位置、なければスペースの中心） */
  pin: Point;
  /** ルート計算で使う通路側の入口点 */
  anchor: Point;
}

export interface SpaceIndex {
  locate(block: string, number: string): SpaceLocation | null;
  /** ラベル付けされた番号 → スペース（オーバーレイ表示用）。キーは cellId */
  numberOfCell: Map<number, { block: string; number: number }>;
}

export function buildSpaceIndex(cells: SpaceCell[], islands: Island[], labels: IslandLabels): SpaceIndex {
  const byKey = new Map<string, { islandId: number; cellId: number; next?: number }>();
  const numberOfCell = new Map<number, { block: string; number: number }>();

  for (const isl of islands) {
    const label = labels[isl.id];
    if (!label || !label.block.trim()) continue;
    const block = normalizeBlock(label.block);
    const numbering = numberIsland(isl, {
      startIndex: label.startIndex,
      forward: label.forward,
      firstNumber: label.firstNumber,
    });
    for (const [num, cellId] of numbering) {
      const next = numbering.get(num + 1) ?? undefined;
      byKey.set(`${block}\u0000${num}`, { islandId: isl.id, cellId, next });
      numberOfCell.set(cellId, { block, number: num });
    }
  }

  return {
    numberOfCell,
    locate(block, number) {
      const parsed = parseSpaceNumber(number);
      if (!parsed) return null;
      const hit = byKey.get(`${normalizeBlock(block)}\u0000${parsed.number}`);
      if (!hit) return null;
      const cell = cells[hit.cellId];
      // 番号の進む向きの隣のスペース（最後の番号なら手前のスペースの逆向き）
      let toward: SpaceCell | undefined = hit.next != null ? cells[hit.next] : undefined;
      if (!toward) {
        const prevKey = `${normalizeBlock(block)}\u0000${parsed.number - 1}`;
        const prev = byKey.get(prevKey);
        if (prev) {
          const p = cells[prev.cellId];
          // 手前のスペースと反対側に仮想の「次」を置く
          toward = { ...cell, cx: 2 * cell.cx - p.cx, cy: 2 * cell.cy - p.cy };
        }
      }
      const center = { x: (cell.x0 + cell.x1) / 2, y: (cell.y0 + cell.y1) / 2 };
      let pin = center;
      let anchor = cell.anchor;
      if (parsed.half) {
        anchor = halfAnchor(cell, parsed.half, toward);
        // ピンは机の上（中心と入口点の中間）に置く
        const off = { x: anchor.x - cell.anchor.x, y: anchor.y - cell.anchor.y };
        pin = { x: center.x + off.x, y: center.y + off.y };
      }
      return { islandId: hit.islandId, cellId: hit.cellId, pin, anchor };
    },
  };
}
