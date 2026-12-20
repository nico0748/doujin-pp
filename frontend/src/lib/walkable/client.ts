// ============================================================
// Web Worker の呼び出し口（UI 側から使う）
// ============================================================

import type { ExtractOptions } from './pipeline';
import type { WalkWorkerRequest, WalkWorkerResponse, WalkWorkerResult } from './worker';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (r: WalkWorkerResult) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<WalkWorkerResponse>) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    if (e.data.ok) p.resolve(e.data.result);
    else p.reject(new Error(e.data.error));
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || '抽出処理でエラーが起きました'));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

type RequestBody = WalkWorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

function call(body: RequestBody, transfer: Transferable[]): Promise<WalkWorkerResult> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...body, id }, transfer);
  });
}

/** 画像から歩行領域・通路グラフ・スペースを抽出する */
export function extractInWorker(image: ImageData, options: ExtractOptions): Promise<WalkWorkerResult> {
  const data = new Uint8ClampedArray(image.data); // 呼び出し側の ImageData を手放さないよう複製して渡す
  return call(
    { type: 'extract', image: { width: image.width, height: image.height, data }, options },
    [data.buffer],
  );
}

/** 手で修正した歩行領域から通路グラフを作り直す */
export function rebuildInWorker(
  walk: { width: number; height: number; data: Uint8Array },
  options: ExtractOptions,
): Promise<WalkWorkerResult> {
  const data = new Uint8Array(walk.data);
  return call({ type: 'rebuild', walk: { width: walk.width, height: walk.height, data }, options }, [data.buffer]);
}

/** 画像の dataURL を、長辺 maxSide 以下の ImageData にする */
export async function dataUrlToImageData(dataUrl: string, maxSide: number): Promise<ImageData> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('マップ画像を読み込めませんでした'));
    el.src = dataUrl;
  });
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}
