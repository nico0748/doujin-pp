-- 会場マップ画像から抽出した歩行領域・通路グラフ・スペース区切りを保存する。
-- 未抽出のマップは NULL。
ALTER TABLE "VenueMap" ADD COLUMN "walkData" JSONB;
