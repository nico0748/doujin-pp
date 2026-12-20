import { describe, expect, it } from 'vitest';
import { parseAnnouncement } from '../announcementParse';

describe('X の告知ポスト', () => {
  it('よくある告知文からスペース・日程・名前・頒布物・アカウントを読む', () => {
    const p = parseAnnouncement(`【C107】12/31(水) 2日目 東"ポ"12a「夜更かし工房」にて
新刊『星の地図』B5/24P/500円、既刊『月の庭』300円 頒布します！
https://x.com/yofukashi/status/1234567890`);
    expect(p).toMatchObject({ hall: '東', block: 'ポ', number: '12a', day: 2, name: '夜更かし工房', event: 'C107', xUrl: 'https://x.com/yofukashi' });
    expect(p.items).toEqual([
      { title: '星の地図', price: 500, type: 'shinkan' },
      { title: '月の庭', price: 300, type: 'kikan' },
    ]);
  });

  it('全角・ホール番号・地区とブロックの書き方', () => {
    expect(parseAnnouncement('冬コミ 東７ホール Ａ−０１ｂ でお待ちしてます').block).toBe('A');
    expect(parseAnnouncement('冬コミ 東７ホール Ａ−０１ｂ でお待ちしてます')).toMatchObject({ hall: '東7', number: '01b' });
    expect(parseAnnouncement('西地区 “あ” ブロック 34ab 「しずく堂」')).toMatchObject({ hall: '西', block: 'あ', number: '34ab', name: 'しずく堂' });
    expect(parseAnnouncement('スペースは B-7 です')).toMatchObject({ hall: '', block: 'B', number: '07' });
  });

  it('日付・曜日と開催日から何日目かを出す', () => {
    // 2026-12-30（水）開始
    expect(parseAnnouncement('12/31 東A01a 参加します', '2026-12-30').day).toBe(2);
    expect(parseAnnouncement('木曜日 東A01a', '2026-12-30')).toMatchObject({ day: 2, dayHint: '木曜日' });
    expect(parseAnnouncement('1/1 東A01a', '2026-12-31').day).toBe(2);
    expect(parseAnnouncement('日曜 東A01a').day).toBeNull();
  });

  it('サークル名: 「サークル名：」の書き方、スペースの後ろの語', () => {
    expect(parseAnnouncement('サークル名：白昼夢\n東ポ-03a').name).toBe('白昼夢');
    expect(parseAnnouncement('日曜 南f-21 星屑ノート にて新刊出ます').name).toBe('星屑ノート');
    // 「新刊」を含むかっこは名前にしない
    expect(parseAnnouncement('「新刊あります」東A-01 「ねこまんま」').name).toBe('ねこまんま');
  });

  it('『』がない新刊の書き方、価格の書き方', () => {
    expect(parseAnnouncement('新刊：夏の終わり ¥1,000 東A01').items).toEqual([{ title: '夏の終わり', price: 1000, type: 'shinkan' }]);
    expect(parseAnnouncement('グッズ『アクスタ』1500円').items[0]).toMatchObject({ title: 'アクスタ', price: 1500, type: 'グッズ' });
  });

  it('@ID からアカウント、読めないときは空', () => {
    expect(parseAnnouncement('お品書き @neko_maru 東A01a').xUrl).toBe('https://x.com/neko_maru');
    const empty = parseAnnouncement('よろしくお願いします');
    expect(empty).toMatchObject({ name: '', block: '', number: '', day: null, xUrl: null, items: [] });
  });
});
