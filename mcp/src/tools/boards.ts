import { z } from 'zod';
import type { BoardDetail, BoardEntry, BoardEntryStatus, Circle, ManaClient } from '../client.js';
import type { ToolModule } from '../shared.js';
import { CIRCLE_COLOR_KEYS, guard, resolveEvent, spaceLabel } from '../shared.js';

// 仲間ボード: 一緒に回る仲間と、サークルごとの担当・買えた・完売を共有する。
// ボードの状態は全員に見える。自分の買い物リストへの反映は sync_board_with_my_list で行い、
// 他人の買い物リストは書き換えない（API もそうなっている）。

const STATUS_NAMES: Record<BoardEntryStatus, string> = { pending: 'まだ', bought: '買えた', soldout: '完売' };

const statusField = z.enum(['pending', 'bought', 'soldout'])
  .describe('pending=まだ / bought=買えた / soldout=完売');

function inviteUrl(code: string, baseUrl: string) {
  return `${baseUrl}/shopping/boards?code=${encodeURIComponent(code)}`;
}

function formatCode(code: string) {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** ボード ID、またはボード名（部分一致）から 1 件に決める */
async function resolveBoard(client: ManaClient, ref: string): Promise<BoardDetail> {
  const boards = await client.listBoards();
  const byId = boards.find(b => b.id === ref);
  if (byId) return client.getBoard(byId.id);
  const needle = ref.normalize('NFKC').toLowerCase();
  const matches = boards.filter(b => b.name.normalize('NFKC').toLowerCase().includes(needle));
  if (matches.length === 1) return client.getBoard(matches[0].id);
  if (matches.length === 0) {
    throw new Error(
      `「${ref}」に一致する仲間ボードが見つかりません。参加中: ${boards.map(b => b.name).join(' / ') || '(なし)'}`,
    );
  }
  throw new Error(`「${ref}」に複数のボードが一致します。ID で指定してください: ${matches.map(b => `${b.name} (${b.id})`).join(' / ')}`);
}

/** 担当の指定（'me' / ニックネーム / メンバー ID）からメンバー ID に */
function resolveMember(board: BoardDetail, ref: string): string {
  if (ref === 'me' || ref === '自分') return board.me;
  const byId = board.members.find(m => m.id === ref);
  if (byId) return byId.id;
  const needle = ref.normalize('NFKC').toLowerCase();
  const exact = board.members.filter(m => m.nickname.normalize('NFKC').toLowerCase() === needle);
  const partial = exact.length ? exact : board.members.filter(m => m.nickname.normalize('NFKC').toLowerCase().includes(needle));
  if (partial.length === 1) return partial[0].id;
  throw new Error(
    partial.length === 0
      ? `「${ref}」というメンバーはいません。メンバー: ${board.members.map(m => m.nickname).join(' / ')}`
      : `「${ref}」に複数のメンバーが一致します: ${partial.map(m => m.nickname).join(' / ')}`,
  );
}

function entrySpace(e: Pick<BoardEntry, 'hall' | 'block' | 'number'>) {
  const bn = e.block && e.number ? `${e.block}-${e.number}` : `${e.block}${e.number}`;
  return [e.hall, bn].filter(Boolean).join(' ');
}

/** サークルの指定（エントリー ID / サークル名 / スペース表記）から 1 件に */
function resolveEntry(board: BoardDetail, ref: string): BoardEntry {
  const byId = board.entries.find(e => e.id === ref);
  if (byId) return byId;
  const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s"「」-]/g, '');
  const needle = norm(ref);
  const exact = board.entries.filter(e => norm(e.name) === needle || norm(entrySpace(e)) === needle);
  const list = exact.length ? exact : board.entries.filter(e => norm(e.name).includes(needle) || norm(entrySpace(e)).includes(needle));
  if (list.length === 1) return list[0];
  throw new Error(
    list.length === 0
      ? `「${ref}」に一致するサークルがボードにありません。`
      : `「${ref}」に複数のサークルが一致します。ID で指定してください: ${list.map(e => `${e.name}（${entrySpace(e)}）${e.id}`).join(' / ')}`,
  );
}

function boardView(board: BoardDetail, baseUrl: string, entries = board.entries) {
  const names = new Map(board.members.map(m => [m.id, m.nickname]));
  return {
    id: board.id,
    name: board.name,
    date: board.date,
    isOwner: board.isOwner,
    code: formatCode(board.code),
    inviteUrl: inviteUrl(board.code, baseUrl),
    members: board.members.map(m => {
      const mine = board.entries.filter(e => e.assigneeId === m.id);
      return {
        id: m.id,
        nickname: m.nickname,
        isMe: m.id === board.me,
        isOwner: m.isOwner,
        assigned: mine.length,
        done: mine.filter(e => e.status !== 'pending').length,
      };
    }),
    progress: {
      total: board.entries.length,
      bought: board.entries.filter(e => e.status === 'bought').length,
      soldout: board.entries.filter(e => e.status === 'soldout').length,
    },
    entries: entries.map(e => ({
      id: e.id,
      name: e.name,
      author: e.author || null,
      location: entrySpace(e) || null,
      day: e.day,
      note: e.note,
      status: e.status,
      statusName: STATUS_NAMES[e.status],
      assignee: e.assigneeId ? names.get(e.assigneeId) ?? null : null,
      updatedBy: e.status !== 'pending' && e.updatedById ? names.get(e.updatedById) ?? '抜けたメンバー' : null,
      updatedAt: new Date(e.updatedAt).toISOString(),
      fromMyList: !!e.sourceCircleId,
    })),
  };
}

export function registerBoardToolsWith(baseUrl: string): ToolModule {
  return (server, client) => {
    server.registerTool(
      'list_boards',
      {
        title: '仲間ボード一覧',
        description: '参加している仲間ボード（仲間と担当・買えた・完売を共有するボード）を一覧する。',
        inputSchema: {},
      },
      async () => guard(async () => (await client.listBoards()).map(b => ({
        id: b.id,
        name: b.name,
        date: b.date,
        isOwner: b.isOwner,
        members: b.memberCount,
        circles: b.entryCount,
        bought: b.boughtCount,
        soldout: b.soldoutCount,
        updatedAt: new Date(b.updatedAt).toISOString(),
      }))),
    );

    server.registerTool(
      'get_board',
      {
        title: '仲間ボードを見る',
        description:
          '仲間ボードのメンバー（担当数・片付いた数）、進み具合、サークルごとの状態・担当・最後に変えた人を返す。' +
          '「自分の担当でまだのもの」なら assignee="me", status="pending"。',
        inputSchema: {
          board: z.string().describe('ボードの ID または名前（部分一致可）'),
          status: statusField.optional().describe('この状態だけに絞る'),
          assignee: z.string().optional().describe('担当で絞る。"me"=自分 / "none"=担当なし / ニックネーム'),
          day: z.number().int().min(1).max(31).optional().describe('この日（N 日目）だけに絞る'),
        },
      },
      async ({ board: ref, status, assignee, day }) => guard(async () => {
        const board = await resolveBoard(client, ref);
        let entries = board.entries;
        if (status) entries = entries.filter(e => e.status === status);
        if (assignee === 'none') entries = entries.filter(e => !e.assigneeId);
        else if (assignee) {
          const id = resolveMember(board, assignee);
          entries = entries.filter(e => e.assigneeId === id);
        }
        if (day) entries = entries.filter(e => e.day === day);
        return boardView(board, baseUrl, entries);
      }),
    );

    server.registerTool(
      'create_board',
      {
        title: '仲間ボードを作る',
        description:
          '仲間ボードを作り、参加コードと招待 URL を返す。仲間には参加コードか招待 URL を渡してもらう。' +
          '作ったあと add_circles_to_board で自分の買い物リストからサークルを入れられる。',
        inputSchema: {
          name: z.string().min(1).max(60).describe('ボード名（例: C107 みんなで回る）'),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('開催日 YYYY-MM-DD'),
          nickname: z.string().max(30).optional().describe('ボードでの自分の名前（省略時はアカウントの表示名）'),
        },
      },
      async ({ name, date, nickname }) => guard(async () => {
        const board = await client.createBoard({ name, date, nickname });
        return { id: board.id, name: board.name, code: formatCode(board.code), inviteUrl: inviteUrl(board.code, baseUrl) };
      }),
    );

    server.registerTool(
      'join_board',
      {
        title: '仲間ボードに参加',
        description: '参加コード（ABCD-2345 の形、大文字小文字やハイフンは問わない）か招待 URL で仲間ボードに参加する。',
        inputSchema: {
          code: z.string().min(8).describe('参加コード、または招待 URL'),
          nickname: z.string().max(30).optional().describe('ボードでの自分の名前'),
        },
      },
      async ({ code, nickname }) => guard(async () => {
        const fromUrl = /[?&]code=([^&#\s]+)/.exec(code)?.[1];
        const board = await client.joinBoard(fromUrl ? decodeURIComponent(fromUrl) : code, nickname);
        return boardView(board, baseUrl);
      }),
    );

    server.registerTool(
      'add_circles_to_board',
      {
        title: '仲間ボードにサークルを追加',
        description:
          '仲間ボードにサークルを追加する。event を指定すると自分の買い物リストから取り込む' +
          '（既定は「まだ買っていない」サークル。色・日程・ID で絞れる。同じサークルは二度入らない）。' +
          'circles を指定すると手入力で追加する。',
        inputSchema: {
          board: z.string().describe('ボードの ID または名前'),
          event: z.string().optional().describe('取り込む買い物リストの即売会（ID または名前）'),
          circleIds: z.array(z.string()).optional().describe('取り込むサークルの ID（list_circles で調べる）'),
          color: z.enum(CIRCLE_COLOR_KEYS).optional().describe('この色のサークルだけを取り込む'),
          day: z.number().int().min(1).max(31).optional().describe('この日（N 日目）のサークルだけを取り込む'),
          includeBought: z.boolean().optional().describe('買えた・完売のサークルも取り込む（既定 false）'),
          circles: z.array(z.object({
            name: z.string().min(1),
            author: z.string().optional(),
            hall: z.string().optional(),
            block: z.string().optional(),
            number: z.string().optional(),
            day: z.number().int().min(1).max(31).optional(),
            note: z.string().max(200).optional().describe('メモ（例: 新刊2冊）'),
          })).optional().describe('手入力で追加するサークル'),
        },
      },
      async ({ board: ref, event, circleIds, color, day, includeBought, circles }) => guard(async () => {
        const board = await resolveBoard(client, ref);
        const inputs: Parameters<ManaClient['addBoardEntries']>[1] = [];
        if (event || circleIds?.length) {
          const all = await client.listCircles();
          let picked: Circle[];
          if (circleIds?.length) {
            const set = new Set(circleIds);
            picked = all.filter(c => set.has(c.id));
          } else {
            const target = await resolveEvent(client, event!);
            picked = all.filter(c => c.eventId === target.id);
            if (!includeBought) picked = picked.filter(c => c.status === 'pending');
          }
          if (color) picked = picked.filter(c => c.color === color);
          if (day) picked = picked.filter(c => c.day === day);
          inputs.push(...picked.map(c => ({
            name: c.name, author: c.author, hall: c.hall, block: c.block, number: c.number, day: c.day ?? null, sourceCircleId: c.id,
          })));
        }
        if (circles?.length) inputs.push(...circles);
        if (inputs.length === 0) throw new Error('追加するサークルがありません。event か circleIds か circles を指定してください。');
        const r = await client.addBoardEntries(board.id, inputs);
        return { added: r.added, skipped: r.skipped, total: r.board.entries.length };
      }),
    );

    server.registerTool(
      'set_board_status',
      {
        title: '仲間ボードの状態を変える',
        description:
          '仲間ボードのサークルを「買えた」「完売」「まだ」にする（全メンバーに見える）。複数まとめて変えられる。' +
          '自分の買い物リストにも反映したいときは、続けて sync_board_with_my_list を呼ぶ。',
        inputSchema: {
          board: z.string().describe('ボードの ID または名前'),
          circles: z.array(z.string()).min(1).describe('サークルの指定（ID・サークル名・スペース表記「東7 ポ-12a」）'),
          status: statusField,
        },
      },
      async ({ board: ref, circles, status }) => guard(async () => {
        let board = await resolveBoard(client, ref);
        const targets = circles.map(c => resolveEntry(board, c));
        for (const t of targets) board = await client.updateBoardEntry(board.id, t.id, { status });
        return { updated: targets.map(t => ({ name: t.name, location: entrySpace(t) || null, status: STATUS_NAMES[status] })) };
      }),
    );

    server.registerTool(
      'assign_board_circles',
      {
        title: '仲間ボードの担当を決める',
        description: '仲間ボードのサークルに担当（買いに行く人）を割り当てる。assignee に null を渡すと担当なしに戻す。',
        inputSchema: {
          board: z.string().describe('ボードの ID または名前'),
          circles: z.array(z.string()).min(1).describe('サークルの指定（ID・サークル名・スペース表記）'),
          assignee: z.string().nullable().describe('"me"=自分 / ニックネーム / null=担当なし'),
        },
      },
      async ({ board: ref, circles, assignee }) => guard(async () => {
        let board = await resolveBoard(client, ref);
        const assigneeId = assignee === null ? null : resolveMember(board, assignee);
        const targets = circles.map(c => resolveEntry(board, c));
        for (const t of targets) board = await client.updateBoardEntry(board.id, t.id, { assigneeId });
        const who = assigneeId ? board.members.find(m => m.id === assigneeId)?.nickname : null;
        return { assignee: who ?? '担当なし', circles: targets.map(t => t.name) };
      }),
    );

    server.registerTool(
      'sync_board_with_my_list',
      {
        title: '仲間ボードと自分の買い物リストをそろえる',
        description:
          '自分の買い物リストから追加したサークルについて、ボードと自分のリストの食い違いをそろえる。' +
          'to_list: ボードで買えた/完売 → 自分のリストへ。to_board: 自分のリストで買えた/完売 → ボードへ。' +
          'どちらも「まだ」の側だけを進める（買えた・完売を「まだ」に戻すことはしない）。dryRun で確認だけもできる。',
        inputSchema: {
          board: z.string().describe('ボードの ID または名前'),
          direction: z.enum(['to_list', 'to_board', 'both']).optional().describe('既定 both'),
          dryRun: z.boolean().optional().describe('true なら変えずに一覧だけ返す'),
        },
      },
      async ({ board: ref, direction = 'both', dryRun }) => guard(async () => {
        const board = await resolveBoard(client, ref);
        const circles = new Map((await client.listCircles()).map(c => [c.id, c]));
        const toList: { entry: BoardEntry; circle: Circle }[] = [];
        const toBoard: { entry: BoardEntry; circle: Circle }[] = [];
        for (const entry of board.entries) {
          const circle = entry.sourceCircleId ? circles.get(entry.sourceCircleId) : undefined;
          if (!circle) continue;
          if (entry.status !== 'pending' && circle.status === 'pending') toList.push({ entry, circle });
          else if (entry.status === 'pending' && circle.status !== 'pending') toBoard.push({ entry, circle });
        }
        const doList = direction !== 'to_board' ? toList : [];
        const doBoard = direction !== 'to_list' ? toBoard : [];
        if (!dryRun) {
          for (const { entry, circle } of doList) await client.updateCircle(circle.id, { status: entry.status });
          for (const { entry, circle } of doBoard) await client.updateBoardEntry(board.id, entry.id, { status: circle.status });
        }
        const row = ({ entry, circle }: { entry: BoardEntry; circle: Circle }, to: BoardEntryStatus) => ({
          name: circle.name, location: spaceLabel(circle) || null, to: STATUS_NAMES[to],
        });
        return {
          dryRun: !!dryRun,
          toMyList: doList.map(x => row(x, x.entry.status)),
          toBoard: doBoard.map(x => row(x, x.circle.status)),
        };
      }),
    );

    server.registerTool(
      'leave_board',
      {
        title: '仲間ボードから抜ける',
        description:
          '仲間ボードから抜ける。自分の担当は「担当なし」に戻る。もう一度入るには参加コードが要るので、' +
          '実行前にユーザーに確認すること。作った人は抜けられない（ボードの削除はアプリから）。',
        inputSchema: { board: z.string().describe('ボードの ID または名前') },
      },
      async ({ board: ref }) => guard(async () => {
        const board = await resolveBoard(client, ref);
        if (board.isOwner) throw new Error('ボードを作った人は抜けられません。不要ならアプリからボードを消してください。');
        await client.leaveBoard(board.id, board.me);
        return { left: board.name };
      }),
    );
  };
}
