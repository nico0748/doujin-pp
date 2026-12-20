// アプリ内フィードバック。利用者は送るだけ、管理者は一覧・状態変更・削除。

import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../prisma';
import { feedbackStatus, parseFeedback } from '../lib/feedback';

const toFeedback = (f: {
  id: string; userId: string; category: string; message: string; pagePath: string | null;
  imageDataUrl: string | null; userAgent: string | null; appVersion: string | null; status: string;
  createdAt: Date; updatedAt: Date;
}, user?: { displayName: string | null; email: string | null } | null) => ({
  id: f.id,
  userId: f.userId,
  userName: user?.displayName ?? null,
  userEmail: user?.email ?? null,
  category: f.category,
  message: f.message,
  pagePath: f.pagePath,
  imageDataUrl: f.imageDataUrl,
  userAgent: f.userAgent,
  appVersion: f.appVersion,
  status: f.status,
  createdAt: f.createdAt.getTime(),
  updatedAt: f.updatedAt.getTime(),
});

// ── 利用者: 送る ─────────────────────────────────────────────
export const feedbackRouter = Router();

// 連投・大量の画像で DB を埋められないように。保存まで行ったものだけ数える
// （入力ミスで弾かれた分は DB に書かないので数えない）
const sendRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  skipFailedRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `feedback:${req.uid ?? 'anon'}`,
  message: { error: 'too_many_requests' },
});

feedbackRouter.post('/', sendRateLimit, async (req, res) => {
  const parsed = parseFeedback(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const ua = req.headers['user-agent'];
  const created = await prisma.feedback.create({
    data: {
      ...parsed.data,
      userId: req.uid as string,
      userAgent: typeof ua === 'string' ? ua.slice(0, 300) : null,
    },
    select: { id: true, createdAt: true },
  });
  res.status(201).json({ id: created.id, createdAt: created.createdAt.getTime() });
});

// ── 管理者 ──────────────────────────────────────────────────
export const adminFeedbackRouter = Router();

adminFeedbackRouter.get('/', async (req, res) => {
  const status = feedbackStatus(req.query.status);
  const items = await prisma.feedback.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const users = await prisma.user.findMany({
    where: { firebaseUid: { in: [...new Set(items.map(i => i.userId))] } },
    select: { firebaseUid: true, displayName: true, email: true },
  });
  const byUid = new Map(users.map(u => [u.firebaseUid, u]));
  const counts = await prisma.feedback.groupBy({ by: ['status'], _count: { _all: true } });
  res.json({
    items: items.map(i => toFeedback(i, byUid.get(i.userId))),
    counts: Object.fromEntries(counts.map(c => [c.status, c._count._all])),
  });
});

adminFeedbackRouter.patch('/:id', async (req, res) => {
  const status = feedbackStatus(req.body?.status);
  if (!status) {
    res.status(400).json({ error: 'invalid_status' });
    return;
  }
  const found = await prisma.feedback.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!found) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const updated = await prisma.feedback.update({ where: { id: found.id }, data: { status } });
  res.json(toFeedback(updated));
});

adminFeedbackRouter.delete('/:id', async (req, res) => {
  const found = await prisma.feedback.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!found) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  await prisma.feedback.delete({ where: { id: found.id } });
  res.status(204).end();
});
