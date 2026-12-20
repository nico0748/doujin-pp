// ============================================================
// 歩行領域・スペース抽出を UI スレッドの外で走らせる Web Worker
// ============================================================

import { extractWalkGraph, graphFromWalk, type ExtractOptions } from './pipeline';
import { extractSpacesFromInk, type Island, type SpaceCell } from './spaces';
import type { WalkGraph } from './types';

export type WalkWorkerRequest =
  | {
      id: number;
      type: 'extract';
      image: { width: number; height: number; data: Uint8ClampedArray };
      options: ExtractOptions;
    }
  | {
      id: number;
      type: 'rebuild';
      walk: { width: number; height: number; data: Uint8Array };
      options: ExtractOptions;
    };

export interface WalkWorkerResult {
  width: number;
  height: number;
  walk: Uint8Array;
  graph: WalkGraph;
  /** extract のときだけ */
  spaces?: { cells: SpaceCell[]; islands: Island[] };
  stats: Record<string, number | null>;
}

export type WalkWorkerResponse =
  | { id: number; ok: true; result: WalkWorkerResult }
  | { id: number; ok: false; error: string };

const ctx = self as unknown as {
  postMessage(message: WalkWorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<WalkWorkerRequest>) => void) | null;
};

ctx.onmessage = (e) => {
  const req = e.data;
  try {
    if (req.type === 'extract') {
      const r = extractWalkGraph(req.image, req.options);
      const spaces = extractSpacesFromInk(r.ink, r.scale, req.options);
      const result: WalkWorkerResult = {
        width: r.walk.width,
        height: r.walk.height,
        walk: r.walk.data,
        graph: r.graph,
        spaces: { cells: spaces.cells, islands: spaces.islands },
        stats: { ...r.stats, cells: spaces.cells.length, islands: spaces.islands.length },
      };
      ctx.postMessage({ id: req.id, ok: true, result }, [result.walk.buffer]);
    } else {
      const r = graphFromWalk(req.walk, req.options);
      const result: WalkWorkerResult = {
        width: r.walk.width,
        height: r.walk.height,
        walk: r.walk.data,
        graph: r.graph,
        stats: r.stats,
      };
      ctx.postMessage({ id: req.id, ok: true, result }, [result.walk.buffer]);
    }
  } catch (err) {
    ctx.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
