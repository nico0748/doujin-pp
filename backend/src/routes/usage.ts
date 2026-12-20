import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { fillDays, jstWindowStart, rankSpaces, toNumber } from '../lib/usageStats';

/**
 * 管理画面「利用状況」。/api/admin/usage にマウントする（requireAdmin の内側）。
 *
 * 行動ログは取らず、既存のテーブルを数えるだけ。個人ごとの明細は返さない。
 */
export const adminUsageRouter = Router();

const DAY_MS = 24 * 60 * 60 * 1000;
const TREND_DAYS = 30;

async function activeUsers(since: Date): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ n: bigint }>>(Prisma.sql`
    SELECT COUNT(DISTINCT u) AS n FROM (
      SELECT "userId" AS u FROM "Circle" WHERE "updatedAt" >= ${since}
      UNION ALL SELECT "userId" FROM "DoujinEvent" WHERE "updatedAt" >= ${since}
      UNION ALL SELECT "userId" FROM "VenueMap" WHERE "updatedAt" >= ${since}
      UNION ALL SELECT "userId" FROM "BoardMember" WHERE "joinedAt" >= ${since}
      UNION ALL SELECT m."userId" FROM "BoardEntry" e
        JOIN "BoardMember" m ON m."id" = COALESCE(e."updatedById", e."addedById")
        WHERE e."updatedAt" >= ${since}
    ) t
    WHERE u IS NOT NULL
  `);
  return toNumber(rows[0]?.n);
}

adminUsageRouter.get('/', async (_req, res) => {
  const now = new Date();
  const trendStart = jstWindowStart(now, TREND_DAYS);
  const since30 = new Date(now.getTime() - 30 * DAY_MS);

  const [totals, features, active7, active30, newUsers, newCircles, spaceDates] = await Promise.all([
    Promise.all([
      prisma.user.count(),
      prisma.doujinEvent.count(),
      prisma.circle.count(),
      prisma.venueMap.count(),
      prisma.board.count(),
      prisma.feedback.count(),
    ]),
    prisma.$queryRaw<Array<Record<string, bigint>>>(Prisma.sql`
      SELECT
        (SELECT COUNT(DISTINCT "userId") FROM "Circle") AS "circles",
        (SELECT COUNT(DISTINCT "userId") FROM "Circle" WHERE "day" IS NOT NULL) AS "day",
        (SELECT COUNT(DISTINCT "userId") FROM "Circle" WHERE "priority" > 0) AS "priority",
        (SELECT COUNT(DISTINCT "userId") FROM "Circle" WHERE "mapX" IS NOT NULL) AS "pins",
        (SELECT COUNT(DISTINCT "userId") FROM "VenueMap") AS "venueMaps",
        (SELECT COUNT(DISTINCT "userId") FROM "DoujinEvent" WHERE "myCircle" IS NOT NULL) AS "myCircle",
        (SELECT COUNT(DISTINCT "userId") FROM "BoardMember") AS "boards",
        (SELECT COUNT(DISTINCT "userId") FROM "ApiKey"
          WHERE "revokedAt" IS NULL AND "lastUsedAt" >= ${since30}) AS "apiKeys",
        (SELECT COUNT(DISTINCT "userId") FROM "Feedback") AS "feedback"
    `),
    activeUsers(new Date(now.getTime() - 7 * DAY_MS)),
    activeUsers(since30),
    prisma.$queryRaw<Array<{ day: string; n: bigint }>>(Prisma.sql`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD') AS day,
             COUNT(*) AS n
      FROM "User" WHERE "createdAt" >= ${trendStart}
      GROUP BY 1
    `),
    prisma.$queryRaw<Array<{ day: string; n: bigint }>>(Prisma.sql`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD') AS day,
             COUNT(*) AS n
      FROM "Circle" WHERE "createdAt" >= ${trendStart}
      GROUP BY 1
    `),
    // 開催日ごとのまとまり。即売会は人ごとに別レコードなので、開催日でそろえて数える。
    prisma.$queryRaw<Array<{ date: string; name: string; users: bigint; circles: bigint }>>(Prisma.sql`
      SELECT e."date" AS date,
             mode() WITHIN GROUP (ORDER BY e."name") AS name,
             COUNT(DISTINCT c."userId") AS users,
             COUNT(c."id") AS circles
      FROM "DoujinEvent" e
      JOIN "Circle" c ON c."eventId" = e."id"
      WHERE e."date" IS NOT NULL AND e."date" <> ''
      GROUP BY e."date"
      ORDER BY e."date" DESC
      LIMIT 24
    `),
  ]);

  const [users, events, circles, venueMaps, boards, feedback] = totals;
  const f = features[0] ?? {};
  res.json({
    generatedAt: now.getTime(),
    totals: { users, events, circles, venueMaps, boards, feedback },
    active: { d7: active7, d30: active30 },
    features: {
      circles: toNumber(f.circles),
      day: toNumber(f.day),
      priority: toNumber(f.priority),
      pins: toNumber(f.pins),
      venueMaps: toNumber(f.venueMaps),
      myCircle: toNumber(f.myCircle),
      boards: toNumber(f.boards),
      apiKeys: toNumber(f.apiKeys),
      feedback: toNumber(f.feedback),
    },
    daily: fillDays(now, TREND_DAYS, {
      newUsers: newUsers.map((r) => ({ day: r.day, n: toNumber(r.n) })),
      newCircles: newCircles.map((r) => ({ day: r.day, n: toNumber(r.n) })),
    }),
    spaceDates: spaceDates.map((r) => ({
      date: r.date,
      name: r.name,
      users: toNumber(r.users),
      circles: toNumber(r.circles),
    })),
  });
});

const MAX_SPACE_ROWS = 200_000;

adminUsageRouter.get('/spaces', async (req, res) => {
  const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
  if (!date || date.length > 40) {
    res.status(400).json({ error: 'date を指定してください' });
    return;
  }
  const minRaw = Number(req.query.min);
  const minUsers = Number.isInteger(minRaw) && minRaw >= 2 && minRaw <= 1000 ? minRaw : 2;

  const rows = await prisma.circle.findMany({
    where: { event: { date } },
    select: { userId: true, day: true, hall: true, block: true, number: true, name: true },
    take: MAX_SPACE_ROWS,
  });
  const users = new Set(rows.map((r) => r.userId).filter((u): u is string => !!u)).size;
  res.json({
    date,
    users,
    circles: rows.length,
    truncated: rows.length >= MAX_SPACE_ROWS,
    minUsers,
    spaces: rankSpaces(rows, { minUsers, limit: 100 }),
  });
});
