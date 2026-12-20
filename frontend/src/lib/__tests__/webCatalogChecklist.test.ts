import { describe, expect, it } from 'vitest';
import { checklistToRows, decodeChecklist, defaultDayMap, isChecklist, parseChecklist, splitCsvLine } from '../webCatalogChecklist';

const SAMPLE = [
  'Header,ComicMarketCD-ROMCatalog,ComicMarket107,UTF-8,Web 1.107.1',
  'Color,1,ff4a94ff,ff4a94ff,ff4a94ff',
  'Circle,100001,1,12,3,土,東,Ａ,01,110,夜更かし工房,よふかしこうぼう,星野ねこ,,https://x.com/yofukashi,,説明,メモ,10,20,1,0',
  'Circle,100002,3,40,1,日,西,あ,5,210,"しずく堂, 本店",しずくどう,雨宮,,https://example.com,,,,,,,1,,,https://twitter.com/shizuku',
  'Circle,100003,,40,1,日,南,ポ,,210,番号なし,,,,,,,,,,,',
  'UnKnown,foo',
].join('\r\n');

describe('Web カタログのお気に入り CSV', () => {
  it('Header 行で判定する', () => {
    expect(isChecklist(SAMPLE)).toBe(true);
    expect(isChecklist('\ufeff' + SAMPLE)).toBe(true);
    expect(isChecklist('サークル名,ホール\nA,東1')).toBe(false);
  });

  it('Circle 行を読み、a/b・全角ブロック・X の URL を整える', () => {
    const list = parseChecklist(SAMPLE);
    expect(list.eventName).toBe('ComicMarket107');
    expect(list.invalid).toBe(1);
    expect(list.circles).toHaveLength(2);
    expect(list.circles[0]).toMatchObject({ color: 1, weekday: '土', area: '東', block: 'A', number: '01a', name: '夜更かし工房', author: '星野ねこ', xUrl: 'https://x.com/yofukashi', url: '' });
    expect(list.circles[1]).toMatchObject({ color: 3, weekday: '日', area: '西', block: 'あ', number: '05b', name: 'しずく堂, 本店', url: 'https://example.com', xUrl: 'https://twitter.com/shizuku' });
  });

  it('曜日 → 何日目（初日が分かればその曜日から、なければ土曜始まり）', () => {
    expect(defaultDayMap(['日', '土'])).toEqual({ 土: 1, 日: 2 });
    // 2026-12-30 は水曜
    expect(defaultDayMap(['水', '木'], '2026-12-30')).toEqual({ 水: 1, 木: 2 });
    expect(defaultDayMap(['日曜日'])).toEqual({ 日曜日: 2 });
  });

  it('対応づけでホール・日程・重要度・色分けを決める', () => {
    const list = parseChecklist(SAMPLE);
    const rows = checklistToRows(list, {
      day: { 土: 1, 日: 2 },
      hall: { 東: '東7', 西: '西1' },
      color: { 1: { priority: 3, colorKey: 'red' }, 3: { priority: 0, colorKey: null } },
    });
    expect(rows[0]).toMatchObject({ hall: '東7', block: 'A', number: '01a', day: 1, priority: 3, color: 'red', status: 'pending' });
    expect(rows[1]).toMatchObject({ hall: '西1', day: 2, priority: 0, color: null });
  });

  it('引用符付きの CSV 行と文字コード', () => {
    expect(splitCsvLine('a,"b,""c""",d')).toEqual(['a', 'b,"c"', 'd']);
    const buf = new TextEncoder().encode(SAMPLE).buffer as ArrayBuffer;
    expect(decodeChecklist(buf)).toBe(SAMPLE);
  });
});
