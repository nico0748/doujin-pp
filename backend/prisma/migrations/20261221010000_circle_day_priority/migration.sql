-- サークルの参加日（1 日目 = 1）と重要度（0 = 無印, 1 = 銅, 2 = 銀, 3 = 金）。
-- 既存のサークルは日程未設定・無印として扱う。
ALTER TABLE "Circle" ADD COLUMN "day" INTEGER;
ALTER TABLE "Circle" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;
