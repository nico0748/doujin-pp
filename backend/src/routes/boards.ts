// 仲間ボード。招待コードで参加したメンバー同士で、サークルごとの
// 「担当」「買えた」「完売」を共有する。
//
// - メンバーでないボードは存在しないのと同じ 404 を返す（ID の推測で存在を確かめられないように）。
// - 他のメンバーには Firebase の uid ではなく BoardMember.id だけを見せる。
// - 自分の買い物リスト（Circle）への反映はクライアントから各自の権限で行う。ここでは他人の Circle を触らない。

import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../prisma';
import {
  BOARD_LIMITS,
  boardDate,
  boardName,
  entryInput,
  entryStatus,
  type EntryInput,
  generateBoardCode,
  nickname,
  normalizeBoardCode,
  text,
} from '../lib/board';

const router = Router();

const ms = (d: Date) => d.getTime();

// 招待コードの総当たりを防ぐ。正しいコードを知っている人が困らない程度に絞る。
const joinRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `board-join:${(req as Request).uid ?? 'anon'}`,
  message: { error: 'too_many_requests' },
});

type BoardWithAll = NonNullable<Awaited<ReturnType<typeof loadBoard>>>;

function loadBoard(id: string) {
  return prisma.board.findUnique({
    where: { id },
    include: {
      members: { orderBy: { joinedAt: 'asc' } },
      entries: { orderBy: [{ day: { sort: 'asc', nulls: 'last' } }, { hall: 'asc' }, { block: 'asc' }, { number: 'asc' }, { createdAt: 'asc' }] },
    },
  });
}

/** uid がメンバーならボードと自分の BoardMember を返す。違えば 404 を送って null */
async function requireMember(req: Request, res: Response): Promise<{ board: BoardWithAll; meId: string } | null> {
  const uid = req.uid as string;
  const board = await loadBoard(String(req.params.id));
  const me = board?.members.find(m => m.userId === uid);
  if (!board || !me) {
    res.status(404).json({ error: 'not_found' });
    return null;
  }
  return { board, meId: me.id };
}

function toDetail(board: BoardWithAll, uid: string) {
  const me = board.members.find(m => m.userId === uid)!;
  return {
    id: board.id,
    name: board.name,
    code: board.code,
    date: board.date,
    isOwner: board.ownerId === uid,
    me: me.id,
    members: board.members.map(m => ({
      id: m.id,
      nickname: m.nickname,
      isOwner: m.userId === board.ownerId,
      joinedAt: ms(m.joinedAt),
    })),
    entries: board.entries.map(e => ({
      id: e.id,
      name: e.name,
      author: e.author,
      hall: e.hall,
      block: e.block,
      number: e.number,
      day: e.day,
      note: e.note,
      status: e.status,
      assigneeId: e.assigneeId,
      addedById: e.addedById,
      updatedById: e.updatedById,
      // 元の Circle.id は追加した本人にだけ返す（他人には意味がなく、外に出す理由もない）
      sourceCircleId: e.addedById === me.id ? e.sourceCircleId : null,
      createdAt: ms(e.createdAt),
      updatedAt: ms(e.updatedAt),
    })),
    createdAt: ms(board.createdAt),
    updatedAt: ms(board.updatedAt),
  };
}

async function touch(boardId: string) {
  await prisma.board.update({ where: { id: boardId }, data: { updatedAt: new Date() } });
}

async function sendDetail(res: Response, boardId: string, uid: string, status = 200) {
  const board = await loadBoard(boardId);
  if (!board) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  res.status(status).json(toDetail(board, uid));
}

async function uniqueCode(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = generateBoardCode();
    if (!(await prisma.board.findUnique({ where: { code }, select: { id: true } }))) return code;
  }
  throw new Error('could not allocate a board code');
}

function defaultNickname(req: Request): string {
  return nickname(req.user?.displayName) ?? 'メンバー';
}

// ── 一覧・作成・参加 ─────────────────────────────────────────

router.get('/', async (req, res) => {
  const uid = req.uid as string;
  const memberships = await prisma.boardMember.findMany({
    where: { userId: uid },
    include: {
      board: {
        include: {
          _count: { select: { members: true, entries: true } },
          entries: { select: { status: true } },
        },
      },
    },
  });
  const list = memberships
    .map(({ board }) => ({
      id: board.id,
      name: board.name,
      date: board.date,
      isOwner: board.ownerId === uid,
      memberCount: board._count.members,
      entryCount: board._count.entries,
      boughtCount: board.entries.filter(e => e.status === 'bought').length,
      soldoutCount: board.entries.filter(e => e.status === 'soldout').length,
      updatedAt: ms(board.updatedAt),
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  res.json(list);
});

router.post('/', async (req, res) => {
  const uid = req.uid as string;
  const name = boardName(req.body?.name);
  if (!name) {
    res.status(400).json({ error: 'name_required' });
    return;
  }
  const [owned, joined] = await Promise.all([
    prisma.board.count({ where: { ownerId: uid } }),
    prisma.boardMember.count({ where: { userId: uid } }),
  ]);
  if (owned >= BOARD_LIMITS.ownedBoards || joined >= BOARD_LIMITS.joinedBoards) {
    res.status(409).json({ error: 'board_limit', limit: owned >= BOARD_LIMITS.ownedBoards ? BOARD_LIMITS.ownedBoards : BOARD_LIMITS.joinedBoards });
    return;
  }
  const board = await prisma.board.create({
    data: {
      code: await uniqueCode(),
      name,
      ownerId: uid,
      date: boardDate(req.body?.date),
      members: { create: { userId: uid, nickname: nickname(req.body?.nickname) ?? defaultNickname(req) } },
    },
  });
  await sendDetail(res, board.id, uid, 201);
});

router.post('/join', joinRateLimit, async (req, res) => {
  const uid = req.uid as string;
  const code = normalizeBoardCode(req.body?.code);
  const board = code ? await prisma.board.findUnique({ where: { code }, include: { _count: { select: { members: true } } } }) : null;
  if (!board) {
    res.status(404).json({ error: 'invalid_code' });
    return;
  }
  const existing = await prisma.boardMember.findUnique({ where: { boardId_userId: { boardId: board.id, userId: uid } } });
  if (!existing) {
    if (board._count.members >= BOARD_LIMITS.members) {
      res.status(409).json({ error: 'board_full', limit: BOARD_LIMITS.members });
      return;
    }
    if ((await prisma.boardMember.count({ where: { userId: uid } })) >= BOARD_LIMITS.joinedBoards) {
      res.status(409).json({ error: 'board_limit', limit: BOARD_LIMITS.joinedBoards });
      return;
    }
    await prisma.boardMember.create({
      data: { boardId: board.id, userId: uid, nickname: nickname(req.body?.nickname) ?? defaultNickname(req) },
    });
    await touch(board.id);
  }
  await sendDetail(res, board.id, uid, existing ? 200 : 201);
});

// ── ボード ───────────────────────────────────────────────

router.get('/:id', async (req, res) => {
  const found = await requireMember(req, res);
  if (!found) return;
  res.json(toDetail(found.board, req.uid as string));
});

router.patch('/:id', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  if (found.board.ownerId !== uid) {
    res.status(403).json({ error: 'owner_only' });
    return;
  }
  const data: { name?: string; date?: string | null } = {};
  if ('name' in (req.body ?? {})) {
    const name = boardName(req.body.name);
    if (!name) {
      res.status(400).json({ error: 'name_required' });
      return;
    }
    data.name = name;
  }
  if ('date' in (req.body ?? {})) data.date = boardDate(req.body.date);
  await prisma.board.update({ where: { id: found.board.id }, data });
  await sendDetail(res, found.board.id, uid);
});

router.delete('/:id', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  if (found.board.ownerId !== uid) {
    res.status(403).json({ error: 'owner_only' });
    return;
  }
  await prisma.board.delete({ where: { id: found.board.id } });
  res.status(204).end();
});

/** 招待コードを作り直す（古いコードでは参加できなくなる。参加済みのメンバーはそのまま） */
router.post('/:id/code', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  if (found.board.ownerId !== uid) {
    res.status(403).json({ error: 'owner_only' });
    return;
  }
  await prisma.board.update({ where: { id: found.board.id }, data: { code: await uniqueCode() } });
  await sendDetail(res, found.board.id, uid);
});

// ── メンバー ─────────────────────────────────────────────

router.patch('/:id/me', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  const nick = nickname(req.body?.nickname);
  if (!nick) {
    res.status(400).json({ error: 'nickname_required' });
    return;
  }
  await prisma.boardMember.update({ where: { id: found.meId }, data: { nickname: nick } });
  await touch(found.board.id);
  await sendDetail(res, found.board.id, uid);
});

/** 自分が抜ける、または作った人がメンバーを外す。作った人自身は抜けられない（ボードを消す） */
router.delete('/:id/members/:memberId', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  const target = found.board.members.find(m => m.id === req.params.memberId);
  if (!target) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const self = target.userId === uid;
  if (target.userId === found.board.ownerId) {
    res.status(400).json({ error: 'owner_cannot_leave' });
    return;
  }
  if (!self && found.board.ownerId !== uid) {
    res.status(403).json({ error: 'owner_only' });
    return;
  }
  await prisma.$transaction([
    prisma.boardEntry.updateMany({ where: { boardId: found.board.id, assigneeId: target.id }, data: { assigneeId: null } }),
    prisma.boardMember.delete({ where: { id: target.id } }),
  ]);
  await touch(found.board.id);
  if (self) res.status(204).end();
  else await sendDetail(res, found.board.id, uid);
});

// ── サークル ─────────────────────────────────────────────

router.post('/:id/entries', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  const raw: unknown[] = Array.isArray(req.body?.entries) ? req.body.entries : [req.body];
  if (raw.length > BOARD_LIMITS.entriesPerRequest) {
    res.status(400).json({ error: 'too_many_entries', limit: BOARD_LIMITS.entriesPerRequest });
    return;
  }
  let inputs: EntryInput[] = raw.map(entryInput).filter((e): e is EntryInput => e !== null);
  if (inputs.length === 0) {
    res.status(400).json({ error: 'name_required' });
    return;
  }

  // 元の Circle は自分のものだけ受け付ける。同じサークルを二重に追加しない。
  const sourceIds = inputs.map(e => e.sourceCircleId).filter((v): v is string => !!v);
  if (sourceIds.length > 0) {
    const [own, already] = await Promise.all([
      prisma.circle.findMany({ where: { id: { in: sourceIds }, userId: uid }, select: { id: true } }),
      prisma.boardEntry.findMany({
        where: { boardId: found.board.id, addedById: found.meId, sourceCircleId: { in: sourceIds } },
        select: { sourceCircleId: true },
      }),
    ]);
    const ownSet = new Set(own.map(c => c.id));
    const dup = new Set(already.map(e => e.sourceCircleId));
    inputs = inputs
      .map(e => (e.sourceCircleId && !ownSet.has(e.sourceCircleId) ? { ...e, sourceCircleId: null } : e))
      .filter(e => !e.sourceCircleId || !dup.has(e.sourceCircleId));
  }
  const skipped = raw.length - inputs.length;

  if (found.board.entries.length + inputs.length > BOARD_LIMITS.entries) {
    res.status(409).json({ error: 'entry_limit', limit: BOARD_LIMITS.entries, current: found.board.entries.length });
    return;
  }
  if (inputs.length > 0) {
    await prisma.boardEntry.createMany({
      data: inputs.map(e => ({ ...e, boardId: found.board.id, addedById: found.meId })),
    });
    await touch(found.board.id);
  }
  const board = await loadBoard(found.board.id);
  res.status(201).json({ added: inputs.length, skipped, board: toDetail(board!, uid) });
});

router.patch('/:id/entries/:entryId', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  const entry = found.board.entries.find(e => e.id === req.params.entryId);
  if (!entry) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const body = req.body ?? {};
  const data: { status?: string; assigneeId?: string | null; note?: string | null; updatedById?: string } = {};
  if ('status' in body) {
    const status = entryStatus(body.status);
    if (!status) {
      res.status(400).json({ error: 'invalid_status' });
      return;
    }
    data.status = status;
    data.updatedById = found.meId;
  }
  if ('assigneeId' in body) {
    if (body.assigneeId !== null && !found.board.members.some(m => m.id === body.assigneeId)) {
      res.status(400).json({ error: 'invalid_assignee' });
      return;
    }
    data.assigneeId = body.assigneeId;
  }
  if ('note' in body) data.note = text(body.note, 200);
  await prisma.boardEntry.update({ where: { id: entry.id }, data });
  await touch(found.board.id);
  await sendDetail(res, found.board.id, uid);
});

router.delete('/:id/entries/:entryId', async (req, res) => {
  const uid = req.uid as string;
  const found = await requireMember(req, res);
  if (!found) return;
  const entry = found.board.entries.find(e => e.id === req.params.entryId);
  if (!entry) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  if (entry.addedById !== found.meId && found.board.ownerId !== uid) {
    res.status(403).json({ error: 'forbidden' });
    return;
  }
  await prisma.boardEntry.delete({ where: { id: entry.id } });
  await touch(found.board.id);
  await sendDetail(res, found.board.id, uid);
});

export default router;
