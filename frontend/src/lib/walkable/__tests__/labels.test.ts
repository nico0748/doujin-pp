import { describe, expect, it } from 'vitest';
import { hallMap } from './synthetic';
import { extractSpaces } from '../spaces';
import { buildSpaceIndex, normalizeBlock, parseSpaceNumber } from '../labels';

describe('スペース番号の読み取り', () => {
  it.each([
    ['12', { number: 12, half: null }],
    ['01a', { number: 1, half: 'a' }],
    ['１２ｂ', { number: 12, half: 'b' }],
    ['12-b', { number: 12, half: 'b' }],
    ['34ab', { number: 34, half: null }],
    ['A-07a', { number: 7, half: 'a' }],
  ])('%s', (text, expected) => {
    expect(parseSpaceNumber(text)).toEqual(expected);
  });

  it('数字が無ければ null', () => {
    expect(parseSpaceNumber('壁')).toBeNull();
  });

  it('ブロック名は全角を半角にし、大文字小文字は区別する', () => {
    expect(normalizeBlock(' Ａ ')).toBe('A');
    expect(normalizeBlock('a')).not.toBe(normalizeBlock('A'));
  });
});

describe('ラベルからスペースを引く', () => {
  const r = extractSpaces(hallMap().toImage(), { textMaxSizeRatio: 0.03 });
  const isl0 = r.islands[0];
  const isl1 = r.islands[1];
  const index = buildSpaceIndex(r.cells, r.islands, {
    [isl0.id]: { block: 'A', startIndex: 0, forward: true, firstNumber: 1 },
    [isl1.id]: { block: 'B', startIndex: 13, forward: false, firstNumber: 1 },
  });

  it('1 番は起点のスペース、15 番は U 字で折り返した下の列の右端', () => {
    const one = index.locate('A', '01')!;
    expect(one.cellId).toBe(isl0.cellIds[0]);
    const fifteen = index.locate('A', '15')!;
    expect(fifteen.cellId).toBe(isl0.cellIds[14]);
    const c1 = r.cells[one.cellId];
    const c15 = r.cells[fifteen.cellId];
    expect(c15.cy).toBeGreaterThan(c1.cy); // 下の列
    expect(c15.cx).toBeGreaterThan(300); // 右端
  });

  it('逆回り・途中から数えても引ける', () => {
    // B は上の列の右端（index 13）を 1 番にして逆回り → 2 番は上の列の右から 2 つ目
    const one = r.cells[index.locate('B', '1')!.cellId];
    const two = r.cells[index.locate('B', '2')!.cellId];
    expect(two.cx).toBeLessThan(one.cx);
    expect(Math.abs(two.cy - one.cy)).toBeLessThan(1);
  });

  it('a は番号の手前側、b は先の側に置かれる', () => {
    const a = index.locate('A', '03a')!;
    const b = index.locate('A', '03b')!;
    expect(a.cellId).toBe(b.cellId);
    expect(a.pin.x).toBeLessThan(b.pin.x); // 上の列は左→右に数える
    expect(a.anchor.y).toBeLessThan(r.cells[a.cellId].y0); // 入口点は上の通路側
  });

  it('ラベルの無いブロック・範囲外の番号は null', () => {
    expect(index.locate('C', '1')).toBeNull();
    expect(index.locate('A', '99')).toBeNull();
  });

  it('オーバーレイ用にスペース → 番号の対応も返す', () => {
    expect(index.numberOfCell.get(isl0.cellIds[0])).toEqual({ block: 'A', number: 1 });
    expect(index.numberOfCell.size).toBe(56);
  });
});
