// ============================================================
// 歩行領域抽出・巡回ルートエンジンの共通型
// ============================================================

/** 2 値画像。data[i] は 1（立っている）か 0。i = y * width + x。 */
export interface BinaryImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** RGBA 画像（ImageData と同じ形。Worker やテストでも作れるように型だけ合わせる） */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface Point {
  x: number;
  y: number;
}

export type WalkNodeKind = 'junction' | 'end' | 'poi';

/** 通路の中心線グラフのノード。座標はグラフ画像（縮小後）のピクセル座標。 */
export interface WalkNode {
  id: number;
  x: number;
  y: number;
  kind: WalkNodeKind;
  /** その位置の通路の半幅（壁までの距離、px） */
  clearance: number;
}

/** 通路の中心線グラフのエッジ。path は a 側から b 側への画素列（端点を含む）。 */
export interface WalkEdge {
  id: number;
  a: number;
  b: number;
  /** 画素列に沿った長さ（px） */
  length: number;
  /** 通路幅の最小値（px, 直径） */
  minWidth: number;
  /** 通路幅の平均値（px, 直径） */
  meanWidth: number;
  path: Point[];
  /** path の各点での通路幅（px, 直径）。path と同じ長さ。 */
  widths: number[];
}

export interface WalkGraph {
  /** グラフ画像の大きさ（縮小後のピクセル） */
  width: number;
  height: number;
  nodes: WalkNode[];
  edges: WalkEdge[];
}
