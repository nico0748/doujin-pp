# src/lib/walkable/

会場マップ画像から「歩ける領域」を抽出し、通路の中心線グラフを作って巡回ルートを計画するエンジン。
コミケ固有の会場データには依存せず、どの即売会のマップ画像でも動く。UI からは Web Worker 経由で呼ぶ想定（外部ライブラリなし・DOM 非依存）。

## 処理の流れ

| 段階 | ファイル | アルゴリズム |
|---|---|---|
| グレースケール化・縮小 | `binarize.ts` | BT.601 輝度、面積平均＋最暗値寄せ（細線を残す） |
| 2 値化 | `binarize.ts` | 大津の方法（大域）/ Sauvola 法（局所、積分画像で O(N)） |
| 線の切れ目ふさぎ・文字除去 | `regions.ts` | クロージング、外接矩形の小さいインク成分の除去 |
| 机・スペースの塗りつぶし | `regions.ts` | 空き領域の 4 近傍連結成分のうち、最大領域に比べて小さい閉領域を障害物化 |
| 歩行領域の選択 | `regions.ts` | seed（ユーザーがタップした点）を含む連結成分 |
| 通路幅 | `distanceTransform.ts` | Felzenszwalb の厳密ユークリッド距離変換 O(N) |
| 中心線 | `skeleton.ts` | Zhang–Suen 細線化、交差数による端点・分岐点判定 |
| グラフ化 | `graph.ts` | 分岐点の塊をノードに、画素列をエッジに。ひげ刈り、次数 2 ノードの統合 |
| 最短経路 | `shortestPath.ts` | Dijkstra 法（二分ヒープ） |
| 巡回順 | `tsp.ts` | 開路 TSP。12 地点以下は Held–Karp、超えたら最近傍法／最安挿入法 → 2-opt・Or-opt |
| ルート計画 | `planRoute.ts` | 地点をグラフに差し込み → 距離行列 → 巡回順 → 区間の折れ線 |
| 経路の整形 | `smooth.ts` | 既定は縦横整形（DP で角を残し、縦横に近い線分をそろえ、斜めの線分は L 字が歩行領域に収まれば L 字に。収まらなければ斜めの通路として残す）。`pathStyle: 'free'` で見通しによる string pulling |
| 保存 | `serialize.ts` | マスクはランレングス、エッジは (x, y, 幅) の Douglas–Peucker 間引き |

## ルートの方針

- `shortest`: 距離そのもの
- `priority`: 重要度の高い層から順に開路 TSP を解き、前の層の終点から次の層を始める
- `wideAisles`: エッジに沿って `Σ 区間長 × (1 + α·max(0, W0 − 幅)/W0)` を積分した重み。狭い区間の長さだけ割増し

## スペース区切りの抽出（`spaces.ts`）

島の中の一つひとつのスペース（サークルの机）を取り出し、島ごとにまとめて番号順に並べる。

1. 前処理（2 値化・文字除去）は `preprocessInk` で歩行領域の抽出と共通
2. 空き領域の 4 近傍連結成分のうち、線で閉じた小さな領域を候補にする
3. 面積（候補の中央値の 0.25〜4 倍）・矩形らしさ（外接矩形に対する充填率 0.6 以上）・縦横比で絞り込む
4. 外接矩形が線の太さ程度のすき間で接し、面積が近いものを Union-Find で島にまとめる
5. 主成分分析で島の長軸を求め、直交方向の段差で列に分ける。1 列は長軸順、2 列は U 字（上の列を左→右、下の列を右→左）、3 列以上は重心まわりの角度順
6. 4 辺のうち通路に接している割合が最も高い辺を通路側とし（同点なら島の正面を優先）、その中点を少し外に出した点を `anchor` にする。ホールの外の余白は通路とみなさない

`numberIsland(island, { startIndex, forward, firstNumber })` で「どこを 1 番にしてどちら回りに数えるか」を決めると番号 → スペースが一意に決まり、`halfAnchor` で a / b の位置を出せる。1600×1100 の合成マップ（島 72 個・1296 スペース）で約 0.3 秒。

## 島のラベル付けとピンの自動配置（`labels.ts`）

島ごとに「ブロック名」「何番目のスペースを開始番号にするか」「数える向き」「開始番号」を `IslandLabel` として持つ。
`buildSpaceIndex(cells, islands, labels).locate('A', '12b')` でスペースを引き、ピンの位置（机の上、a/b はその半分）と
ルート計算用の入口点を返す。番号の文字列は `parseSpaceNumber` が全角・`12-b`・`A-07a` などの表記ゆれを吸収する。
ブロック名は NFKC で正規化するが、大文字と小文字は区別する（コミケでは別ブロック）。

既知の制約: 通路で 2 つに分かれた 1 ブロックを外周でまとめて数えるタイプの付番には対応していない（島ごとに開始番号を変えて続き番号にする方式のみ）。

## 座標

- グラフは縮小後の画像のピクセル座標（`ExtractResult.scale` = 縮小率）
- サークルのピン（`mapX` / `mapY`）はパーセント座標なので、`percentToGraph` / `graphToPercent` で変換する

## 使い方

```ts
import { extractWalkGraph, planRoute, percentToGraph } from './walkable';

const result = extractWalkGraph(imageData, { seed: { x: 50, y: 40 } }); // seed はパーセント座標
const g = result.graph;
const plan = planRoute(g, {
  strategy: 'shortest',
  start: percentToGraph(g, { x: 5, y: 50 }),
  stops: circles.map(c => ({ id: c.id, ...percentToGraph(g, { x: c.mapX!, y: c.mapY! }) })),
  walk: result.walk,
});
```

## テスト

`npm test`（Vitest）。`__tests__/synthetic.ts` で外壁・格子状の島・通路上の文字を描いた合成マップを作り、
抽出結果・経路・巡回順・保存形式を確かめる。1600×1100 の合成マップ（島 72 個）で抽出 約 1.4 秒、80 地点のルート計画 約 0.1 秒。
