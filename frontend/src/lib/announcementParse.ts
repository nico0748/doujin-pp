// ============================================================
// X（旧 Twitter）の参加告知ポストからサークル情報を読み取る
//
//   【C107】12/31(水) 2日目 東"ポ"12a「夜更かし工房」にて
//   新刊『星の地図』B5/24P/500円、既刊『月の庭』300円 頒布します！
//   https://x.com/yofukashi/status/1234567890
//
// から、スペース（ホール・ブロック・番号）・日程・サークル名・頒布物（タイトル・価格・新刊/既刊）・
// X のアカウントを取り出す。どれも推定なので、画面で確かめて直してから登録する。
// ============================================================

export interface AnnouncementItem {
  title: string;
  price: number | null;
  /** CircleItem.type と同じ値（'shinkan' / 'kikan'、それ以外は 'グッズ' などの自由記述） */
  type: string;
}

export interface AnnouncementParse {
  name: string;
  hall: string;
  block: string;
  number: string;
  /** 何日目（書かれた N日目 か、日付・曜日と開催日から計算） */
  day: number | null;
  /** 本文中の曜日・日付（日程を決められなかったときの手がかり） */
  dayHint: string | null;
  /** C107 / コミックマーケット107 など */
  event: string | null;
  /** 投稿者のプロフィール URL（https://x.com/<id>） */
  xUrl: string | null;
  handle: string | null;
  items: AnnouncementItem[];
}

const BLOCK = '[A-Za-zァ-ヺぁ-ゖ]';
const QUOTE_OPEN = '["“”\'「『]?';
const QUOTE_CLOSE = '["“”\'」』]?';
const DASH = '[-‐‑‒–—―ー－−]';

// 東7 / 東 / 東地区 / 東7ホール + "ポ" / ポ / ポブロック + 12 + a/b/ab
const SPACE_WITH_HALL = new RegExp(
  `(東|西|南|北)\\s*(\\d{0,2})\\s*(?:ホール|地区)?\\s*${QUOTE_OPEN}(${BLOCK})${QUOTE_CLOSE}\\s*(?:ブロック)?\\s*${DASH}?\\s*(\\d{1,3})\\s*([ab]{1,2})?(?![0-9])`,
  'i',
);
// ホールなし: A-01a（ハイフン必須）
const SPACE_BARE = new RegExp(`(?<![A-Za-z0-9])(${BLOCK})${DASH}(\\d{1,3})([ab]{1,2})?(?![0-9A-Za-z])`, 'i');

const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土'];

/** 本文を読む。eventDate（YYYY-MM-DD）があれば日付・曜日から何日目かを計算する */
export function parseAnnouncement(text: string, eventDate?: string | null): AnnouncementParse {
  const n = text.normalize('NFKC');

  // ── スペース ──
  let hall = '';
  let block = '';
  let number = '';
  let spaceEnd = -1;
  let spaceStart = -1;
  const m1 = SPACE_WITH_HALL.exec(n);
  if (m1) {
    hall = `${m1[1]}${m1[2] ?? ''}`;
    block = m1[3];
    number = `${m1[4].padStart(2, '0')}${(m1[5] ?? '').toLowerCase()}`;
    spaceStart = m1.index;
    spaceEnd = m1.index + m1[0].length;
  } else {
    const m2 = SPACE_BARE.exec(n);
    if (m2) {
      block = m2[1];
      number = `${m2[2].padStart(2, '0')}${(m2[3] ?? '').toLowerCase()}`;
      spaceStart = m2.index;
      spaceEnd = m2.index + m2[0].length;
    }
  }

  // ── 日程 ──
  let day: number | null = null;
  let dayHint: string | null = null;
  const dm = /(\d)\s*日目/.exec(n);
  if (dm) day = Number(dm[1]);
  const dateM = /(?:(\d{4})[/.-])?(\d{1,2})[/月](\d{1,2})日?\s*(?:[(（]\s*([日月火水木金土])\s*[)）])?/.exec(n);
  const wdM = /([日月火水木金土])曜日?/.exec(n);
  if (dateM) dayHint = dateM[0].trim();
  else if (wdM) dayHint = wdM[0];
  if (day == null && eventDate) {
    const start = new Date(`${eventDate}T00:00:00`);
    if (!Number.isNaN(start.getTime())) {
      if (dateM) {
        const y = dateM[1] ? Number(dateM[1]) : start.getFullYear();
        let d = new Date(y, Number(dateM[2]) - 1, Number(dateM[3]));
        // 年をまたぐ（12/31 開始で 1/1 の告知など）
        if (!dateM[1] && d.getTime() < start.getTime() - 180 * 864e5) d = new Date(y + 1, d.getMonth(), d.getDate());
        const diff = Math.round((d.getTime() - start.getTime()) / 864e5);
        if (diff >= 0 && diff < 7) day = diff + 1;
      } else if (wdM) {
        const diff = (WEEKDAY.indexOf(wdM[1]) - start.getDay() + 7) % 7;
        if (diff < 4) day = diff + 1;
      }
    }
  }

  // ── 即売会 ──
  const ev = /(?:C|コミケ|コミックマーケット)\s?(\d{2,3})/i.exec(n);
  const event = ev ? `C${ev[1]}` : null;

  // ── X のアカウント ──
  const url = /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:\/status\/\d+)?/i.exec(n);
  const at = /(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{1,15})/.exec(n);
  const handle = url?.[1] ?? at?.[1] ?? null;
  const xUrl = handle && !['home', 'i', 'intent', 'search', 'hashtag'].includes(handle.toLowerCase()) ? `https://x.com/${handle}` : null;

  // ── サークル名 ──
  const name = guessName(n, spaceStart, spaceEnd);

  // ── 頒布物 ──
  const items = parseItems(n, name);

  return { name, hall, block, number, day, dayHint, event, xUrl, handle: xUrl ? handle : null, items };
}

/** 「サークル名」の推定。スペースのすぐ後ろ（前）の「」、「サークル」の後ろの「」、スペースの後ろの語の順に探す */
function guessName(n: string, spaceStart: number, spaceEnd: number): string {
  const brackets = [...n.matchAll(/「([^「」\n]{1,40})」/g)].map(m => ({ text: m[1].trim(), index: m.index ?? 0 }));
  const isItemWord = (s: string) => /新刊|既刊|無配|ペーパー|グッズ/.test(s);

  const labeled = /サークル(?:名)?\s*[:：]?\s*「([^「」\n]{1,40})」/.exec(n) ?? /サークル(?:名)?\s*[:：]\s*([^\s、。,!！]{1,40})/.exec(n);
  if (labeled) return labeled[1].trim();

  if (spaceEnd >= 0) {
    const near = brackets.find(b => b.index >= spaceEnd && b.index - spaceEnd <= 6 && !isItemWord(b.text))
      ?? brackets.find(b => b.index + b.text.length + 2 <= spaceStart && spaceStart - (b.index + b.text.length + 2) <= 6 && !isItemWord(b.text));
    if (near) return near.text;
  }
  const first = brackets.find(b => !isItemWord(b.text));
  if (first) return first.text;

  if (spaceEnd >= 0) {
    // 東ポ12a 夜更かし工房 にて…
    const after = /^\s*[「"]?([^\s「」"、。,!！()（）【】#@]{1,30}?)[」"]?\s*(?:にて|で|に|の|、|。|\s|$)/.exec(n.slice(spaceEnd));
    if (after && !/^(にて|で|に|の|新刊|既刊|頒布|参加|サークル)$/.test(after[1])) return after[1];
  }
  return '';
}

function typeNear(context: string): string | null {
  if (/既刊/.test(context)) return 'kikan';
  if (/新刊|新作/.test(context)) return 'shinkan';
  if (/グッズ|アクスタ|缶バッジ|ステッカー|アクキー|タペストリー/.test(context)) return 'グッズ';
  return null;
}

/** 『タイトル』と、その後ろの価格（500円 / ¥500 / 500yen）・前の 新刊/既刊 */
function parseItems(n: string, circleName: string): AnnouncementItem[] {
  const items: AnnouncementItem[] = [];
  const re = /『([^『』\n]{1,60})』/g;
  const titles = [...n.matchAll(re)];
  titles.forEach((m, i) => {
    const title = m[1].trim();
    if (!title || title === circleName) return;
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const next = titles[i + 1]?.index ?? n.length;
    const after = n.slice(end, Math.min(next, end + 40));
    const before = n.slice(Math.max(0, start - 12), start);
    const pm = /(?:¥|￥)\s*([\d,]{2,6})|([\d,]{2,6})\s*(?:円|yen)/i.exec(after);
    const price = pm ? Number((pm[1] ?? pm[2]).replace(/,/g, '')) : null;
    items.push({ title, price: price != null && Number.isFinite(price) ? price : null, type: typeNear(before) ?? typeNear(after.slice(0, 8)) ?? 'shinkan' });
  });

  // 『』がなく「新刊：タイトル 500円」と書かれている場合
  if (items.length === 0) {
    const lm = /(新刊|既刊)\s*[:：]?\s*([^\s、。,!！/／]{1,40})(?:[^\n]{0,30}?(?:¥|￥)\s*([\d,]{2,6})|[^\n]{0,30}?([\d,]{2,6})\s*円)?/.exec(n);
    if (lm && !/^(です|あります|出ます|頒布|予定|なし)/.test(lm[2])) {
      const p = lm[3] ?? lm[4];
      items.push({ title: lm[2], price: p ? Number(p.replace(/,/g, '')) : null, type: lm[1] === '既刊' ? 'kikan' : 'shinkan' });
    }
  }
  return items;
}
