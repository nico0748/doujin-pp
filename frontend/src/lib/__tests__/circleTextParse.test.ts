import { describe, expect, it } from 'vitest';
import { importableRows, parseCircleText, parseDelimited, parseLine, splitNameAuthor } from '../circleTextParse';

describe('1 行 1 サークル', () => {
  it('ホール・ブロック・番号・名前・作家を読む', () => {
    const r = parseLine('東7 A-01a 夜更かし工房 / 星野ねこ', 1).row!;
    expect(r).toMatchObject({ hall: '東7', block: 'A', number: '01a', name: '夜更かし工房', author: '星野ねこ' });
  });

  it('ホールとブロックが続けて書かれた形（東ア12b）と全角', () => {
    expect(parseLine('東ア１２ｂ　しずく堂（雨宮）', 1).row).toMatchObject({ hall: '東', block: 'ア', number: '12b', name: 'しずく堂', author: '雨宮' });
    expect(parseLine('西2 あ-34ab 青い鳥', 1).row).toMatchObject({ hall: '西2', block: 'あ', number: '34ab', name: '青い鳥' });
  });

  it('日程・重要度・X の URL をどこに書いても拾う', () => {
    const r = parseLine('2日目 【金】 南1 ポ-03a ねこまんま https://x.com/neko', 1).row!;
    expect(r).toMatchObject({ day: 2, priority: 3, hall: '南1', block: 'ポ', number: '03a', name: 'ねこまんま', xUrl: 'https://x.com/neko' });
    expect(parseLine('Day1 ★★ B-10 星屑ノート', 1).row).toMatchObject({ day: 1, priority: 2, block: 'B', number: '10' });
  });

  it('名前の後ろのスペースは、ハイフンか a/b があるときだけ拾う', () => {
    expect(parseLine('白昼夢 C-20a', 1).row).toMatchObject({ name: '白昼夢', block: 'C', number: '20a' });
    expect(parseLine('サークルC107', 1).row).toMatchObject({ name: 'サークルC107', block: '' });
  });

  it('タブ区切りは 名前<TAB>作家', () => {
    expect(parseLine('A-05b\tサークル\t作家さん', 1).row).toMatchObject({ block: 'A', number: '05b', name: 'サークル', author: '作家さん' });
  });

  it('既定値で補い、スペース番号がなければ注意を出す', () => {
    const p = parseLine('名前だけのサークル', 1, { hall: '東1', day: 2, priority: 1 });
    expect(p.row).toMatchObject({ hall: '東1', day: 2, priority: 1 });
    expect(p.warnings).toEqual(['スペース番号なし']);
    // 行に書いてあれば既定値より優先
    expect(parseLine('1日目 銅 西1 A-01 x', 1, { hall: '東1', day: 2, priority: 3 }).row).toMatchObject({ hall: '西1', day: 1, priority: 1 });
  });

  it('名前がない行はエラー、空行とコメントは飛ばす', () => {
    const res = parseCircleText('# メモ\n\nA-01a\n東1 B-02 ある\n');
    expect(res.kind).toBe('lines');
    expect(res.lines.map(l => [l.line, l.error ?? 'ok'])).toEqual([[3, 'サークル名が見つかりません'], [4, 'ok']]);
    expect(importableRows(res)).toHaveLength(1);
  });

  it('名前と作家の分け方', () => {
    expect(splitNameAuthor('A / B')).toEqual({ name: 'A', author: 'B' });
    expect(splitNameAuthor('Type/Moon')).toEqual({ name: 'Type', author: 'Moon' });
    expect(splitNameAuthor('名前（作家）')).toEqual({ name: '名前', author: '作家' });
    expect(splitNameAuthor('名前')).toEqual({ name: '名前', author: '' });
  });
});

describe('CSV / TSV の貼り付け', () => {
  it('見出しがあれば表として読み、ホールがなければ既定値', () => {
    const res = parseCircleText('サークル名,ブロック,スペース番号,重要度\n"あ,い",A,01a,金\nう,B,02,\n', { hall: '東3' });
    expect(res.kind).toBe('table');
    expect(importableRows(res)).toEqual([
      expect.objectContaining({ name: 'あ,い', block: 'A', number: '01a', priority: 3, hall: '東3' }),
      expect.objectContaining({ name: 'う', block: 'B', number: '02', priority: 0, hall: '東3' }),
    ]);
  });

  it('タブ区切り（スプレッドシートからのコピー）', () => {
    const res = parseCircleText('ホール\tブロック\tスペース番号\tサークル名\n東1\tA\t01a\tX\n');
    expect(importableRows(res)).toEqual([expect.objectContaining({ hall: '東1', name: 'X' })]);
  });

  it('引用符と改行を含むセル', () => {
    expect(parseDelimited('a,"b ""c""\nd"\n1,2', ',')).toEqual([['a', 'b "c"\nd'], ['1', '2']]);
  });
});
