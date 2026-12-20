import { describe, expect, it } from 'vitest';
import {
  buildAnnouncementText,
  cleanMyCircle,
  dayDateLabel,
  emptyMyCircle,
  eventShortName,
  normalizeHashtags,
  spaceLabel,
  xWeightedLength,
  type MyCircle,
} from '../myCircle';
import { parseAnnouncement } from '../announcementParse';

const event = { name: 'コミックマーケット107', date: '2025-12-30' };

function circle(over: Partial<MyCircle> = {}): MyCircle {
  return {
    ...emptyMyCircle(event),
    name: '夜更かし工房',
    penName: 'ねむ',
    hall: '東7',
    block: 'ポ',
    number: '12a',
    day: 2,
    items: [
      { type: 'shinkan', title: '星の地図', spec: 'B5/24P', price: 500 },
      { type: 'kikan', title: '月', spec: null, price: 300 },
      { type: 'goods', title: 'アクスタ', spec: null, price: 1000 },
    ],
    ...over,
  };
}

describe('自分のサークル', () => {
  it('即売会の略称と日付ラベル', () => {
    expect(eventShortName('コミックマーケット107')).toBe('C107');
    expect(eventShortName('コミケ１０６')).toBe('C106');
    expect(eventShortName('C105')).toBe('C105');
    expect(eventShortName('COMITIA154')).toBe('COMITIA154');
    expect(dayDateLabel('2025-12-30', 1)).toBe('12/30(火)');
    expect(dayDateLabel('2025-12-30', 2)).toBe('12/31(水)');
    expect(dayDateLabel('2025-12-31', 2)).toBe('1/1(木)');
    expect(dayDateLabel(null, 2)).toBeNull();
    expect(emptyMyCircle(event).hashtags).toBe('#C107');
    expect(emptyMyCircle({ name: 'COMITIA154' }).hashtags).toBeNull();
  });

  it('スペースの書き方', () => {
    expect(spaceLabel({ hall: '東7', block: 'ポ', number: '12a' })).toBe('東7"ポ"12a');
    expect(spaceLabel({ hall: '東７ホール', block: 'ポ', number: '12a' })).toBe('東7"ポ"12a');
    expect(spaceLabel({ hall: '展示棟', block: 'A', number: '01' })).toBe('展示棟 A-01');
    expect(spaceLabel({ hall: null, block: 'あ', number: '23b' })).toBe('あ-23b');
    expect(spaceLabel({ hall: null, block: null, number: null })).toBe('');
  });

  it('告知文を作る', () => {
    expect(buildAnnouncementText(circle({ message: '遊びに来てね' }), event)).toBe([
      '【C107】12/31(水) 2日目 東7"ポ"12a「夜更かし工房」にて参加します！',
      '新刊『星の地図』B5/24P 500円',
      '既刊『月』300円',
      'グッズ『アクスタ』1,000円',
      '',
      '遊びに来てね',
      '',
      '#C107',
    ].join('\n'));
    // 日程・スペース未定でも崩れない
    expect(buildAnnouncementText(circle({ day: null, hall: null, block: null, number: null, items: [], hashtags: null }), event))
      .toBe('【C107】「夜更かし工房」にて参加します！');
  });

  it('作った告知文は「X告知から」でそのまま読み戻せる', () => {
    const text = buildAnnouncementText(circle(), event);
    const p = parseAnnouncement(text, event.date);
    expect(p.name).toBe('夜更かし工房');
    expect(p.hall).toBe('東7');
    expect(p.block).toBe('ポ');
    expect(p.number).toBe('12a');
    expect(p.day).toBe(2);
    expect(p.event).toBe('C107');
    expect(p.items).toEqual([
      { title: '星の地図', price: 500, type: 'shinkan' },
      { title: '月', price: 300, type: 'kikan' },
      { title: 'アクスタ', price: 1000, type: 'グッズ' },
    ]);

    // ホールなし（A-01）の書式でも読める
    const bare = parseAnnouncement(buildAnnouncementText(circle({ hall: null, block: 'A', number: '01a' }), event), event.date);
    expect([bare.block, bare.number, bare.name]).toEqual(['A', '01a', '夜更かし工房']);
  });

  it('ハッシュタグと X の文字数', () => {
    expect(normalizeHashtags('C107 ＃夜更かし工房, #C107')).toEqual(['#C107', '#夜更かし工房']);
    expect(xWeightedLength('abc')).toBe(3);
    expect(xWeightedLength('あいう')).toBe(6);
    expect(xWeightedLength('見て https://example.com/very/long/path')).toBe(4 + 1 + 23);
  });

  it('保存前に空の頒布物を落とす', () => {
    const c = cleanMyCircle(circle({ penName: '  ', items: [{ type: 'shinkan', title: ' ', spec: null, price: null }, { type: 'kikan', title: ' 本 ', spec: ' ', price: 200 }] }));
    expect(c.penName).toBeNull();
    expect(c.items).toEqual([{ type: 'kikan', title: '本', spec: null, price: 200 }]);
  });
});
