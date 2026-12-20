// テスト用の合成会場マップ。白地に黒線で、ホールの外壁・島（格子状のスペース）・
// 通路上の文字を描く。
import type { RgbaImage } from '../types';

export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4).fill(255);
  }

  set(x: number, y: number, v = 0): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const p = (y * this.width + x) * 4;
    this.data[p] = this.data[p + 1] = this.data[p + 2] = v;
    this.data[p + 3] = 255;
  }

  fill(x0: number, y0: number, x1: number, y1: number, v = 0): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, v);
  }

  /** 太さ t の矩形の枠 */
  outline(x0: number, y0: number, x1: number, y1: number, t = 1): void {
    this.fill(x0, y0, x1, y0 + t - 1);
    this.fill(x0, y1 - t + 1, x1, y1);
    this.fill(x0, y0, x0 + t - 1, y1);
    this.fill(x1 - t + 1, y0, x1, y1);
  }

  /** 2 列背中合わせの島。cols 個 × 2 列のスペースを格子線で区切る */
  island(x0: number, y0: number, cols: number, cellW: number, cellH: number): void {
    const x1 = x0 + cols * cellW;
    const y1 = y0 + 2 * cellH;
    this.outline(x0, y0, x1, y1);
    this.fill(x0, y0 + cellH, x1, y0 + cellH);
    for (let c = 1; c < cols; c++) this.fill(x0 + c * cellW, y0, x0 + c * cellW, y1);
    // スペースの中の文字（小さな点々）
    for (let c = 0; c < cols; c++) {
      this.fill(x0 + c * cellW + 4, y0 + 4, x0 + c * cellW + 6, y0 + 6);
      this.fill(x0 + c * cellW + 4, y0 + cellH + 4, x0 + c * cellW + 6, y0 + cellH + 6);
    }
  }

  /** 通路上の文字のかわり（「口」の形。中に小さな穴がある） */
  glyph(x: number, y: number): void {
    this.outline(x, y, x + 6, y + 8);
  }

  toImage(): RgbaImage {
    return { width: this.width, height: this.height, data: this.data };
  }
}

/**
 * 400×300 のホール。島が 3 つ横に並び、間に横通路、左右に縦通路がある。
 *   外壁: (10,10)-(390,290)
 *   島 1: x 60-340, y 60-90 / 島 2: y 130-160 / 島 3: y 200-230（各 14 列 × 2）
 */
export function hallMap(): Canvas {
  const c = new Canvas(400, 300);
  c.outline(10, 10, 390, 290, 2);
  c.island(60, 60, 14, 20, 15);
  c.island(60, 130, 14, 20, 15);
  c.island(60, 200, 14, 20, 15);
  c.glyph(150, 105);
  c.glyph(250, 175);
  c.glyph(30, 150);
  return c;
}

/**
 * 斜めの通路のある会場。左上の部屋 A と右下の部屋 B を、幅約 16px の斜めの通路でつなぐ。
 *   A: (20,20)-(150,120) / B: (250,180)-(380,280) / 通路: (140,110)→(260,190)
 */
export const DIAGONAL = { a: { x: 140, y: 110 }, b: { x: 260, y: 190 }, half: 8 };

export function diagonalMap(): Canvas {
  const c = new Canvas(400, 300);
  c.fill(0, 0, 399, 299);
  c.fill(20, 20, 150, 120, 255);
  c.fill(250, 180, 380, 280, 255);
  const { a, b, half } = DIAGONAL;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  for (let y = 0; y < 300; y++) {
    for (let x = 0; x < 400; x++) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (len * len)));
      const d = Math.hypot(x - (a.x + t * (b.x - a.x)), y - (a.y + t * (b.y - a.y)));
      if (d <= half) c.set(x, y, 255);
    }
  }
  return c;
}
