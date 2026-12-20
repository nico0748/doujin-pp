# backend/src/routes/

API エンドポイントをリソースごとに分割した Express ルーターを格納するディレクトリ。

全ルーターは `authenticate` ミドルウェア通過後に実行される。`(req as any).uid` でログインユーザーの Firebase UID を取得し、自分のデータのみを操作する。

## ファイル

### `books.ts` — `/api/books`

書籍データの CRUD。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | ログインユーザーの書籍一覧を `createdAt` 降順で取得 |
| POST | `/` | 書籍を新規作成（`userId` を自動付与） |
| PUT | `/:id` | 書籍を更新（所有者チェックあり） |
| DELETE | `/:id` | 書籍を削除（所有者チェックあり） |

---

### `events.ts` — `/api/events`

同人即売会イベントの CRUD。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | ログインユーザーのイベント一覧 |
| POST | `/` | イベントを新規作成 |
| PUT | `/:id` | イベントを更新 |
| DELETE | `/:id` | イベントを削除（関連サークルも Cascade 削除） |

---

### `circles.ts` — `/api/circles`

即売会サークルの CRUD。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | ログインユーザーのサークル一覧 |
| POST | `/` | サークルを新規作成 |
| POST | `/bulk` | サークルを一括作成（CSV インポート用） |
| PUT | `/:id` | サークルを更新（ステータス・座標等） |
| DELETE | `/:id` | サークルを削除 |

---

### `circleItems.ts` — `/api/circle-items`

サークル内の個別頒布アイテムの CRUD。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | ログインユーザーの全アイテム一覧 |
| POST | `/` | アイテムを新規作成 |
| PUT | `/:id` | アイテムのステータスを更新 |
| DELETE | `/:id` | アイテムを削除 |

---

### `venueMaps.ts` — `/api/venue-maps`

会場マップ画像データの CRUD。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | ログインユーザーのマップ一覧 |
| POST | `/` | マップを新規作成（`imageDataUrl` または `imageUrl` を保存） |
| PUT | `/:id` | マップを更新 |
| DELETE | `/:id` | マップを削除 |

---

### `distributions.ts` — `/api/distributions`

自家頒布物（在庫・販売数管理）の CRUD。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | ログインユーザーの頒布物一覧 |
| POST | `/` | 頒布物を新規作成 |
| PUT | `/:id` | 頒布物を更新（在庫・販売数等） |
| DELETE | `/:id` | 頒布物を削除 |

---

### `boards.ts` — `/api/boards`

仲間ボード。招待コードで参加したメンバー同士で、サークルごとの担当・買えた・完売を共有する。
メンバーでないボードは 404。他のメンバーには Firebase の uid ではなく `BoardMember.id` だけを返す。
他人の買い物リスト（Circle）は書き換えない（自分のリストへの反映はクライアントが各自の権限で行う）。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | 参加しているボード一覧（人数・件数・買えた/完売の数） |
| POST | `/` | ボードを作る（作った人がメンバーになる。1 人 10 件まで） |
| POST | `/join` | 参加コードで参加（大文字小文字・ハイフン・O/0 の打ち間違いを吸収。10 分 20 回まで） |
| GET | `/:id` | ボードの中身（メンバー・サークル） |
| PATCH | `/:id` | 名前・開催日を変える（作った人のみ） |
| DELETE | `/:id` | ボードを消す（作った人のみ） |
| POST | `/:id/code` | 参加コードを作り直す（作った人のみ） |
| PATCH | `/:id/me` | 自分のニックネームを変える |
| DELETE | `/:id/members/:memberId` | 自分が抜ける / 作った人がメンバーを外す（担当は外れる） |
| POST | `/:id/entries` | サークルを追加（`entries` 配列、1 回 200 件・1 ボード 500 件まで。元 Circle は自分のものだけ、二重追加しない） |
| PATCH | `/:id/entries/:entryId` | 状態（pending / bought / soldout）・担当・メモを変える |
| DELETE | `/:id/entries/:entryId` | サークルを外す（追加した人か作った人） |

---

### `feedback.ts` — `/api/feedback` と `/api/admin/feedback`

アプリ内フィードバック。ログイン中の人が不具合・要望を送り、管理者が管理画面で見る。

| メソッド | パス | 説明 |
|---|---|---|
| POST | `/api/feedback` | 送る（`category` bug / request / other、`message` 2000 字まで、`pagePath`、`imageDataUrl` は PNG / JPEG / WebP の data URL で約 1MB まで。10 分 5 件まで、不正な入力は回数に数えない） |
| GET | `/api/admin/feedback` | 一覧（`?status=new\|seen\|done`、新しい順 200 件、状態ごとの件数つき。管理者のみ） |
| PATCH | `/api/admin/feedback/:id` | 状態を変える（管理者のみ） |
| DELETE | `/api/admin/feedback/:id` | 消す（管理者のみ） |

---

### `usage.ts` — `/api/admin/usage`

管理画面「利用状況」タブ用の集計（管理者のみ、`admin.ts` から `/usage` にマウント）。新しい行動ログは取らず、今あるテーブル（Circle / DoujinEvent / VenueMap / Board / ApiKey / Feedback など）から数える。数え方の純関数は `lib/usageStats.ts`。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/api/admin/usage` | 全体の数、直近 7 / 30 日に使った人（サークル・即売会・会場マップの更新、仲間ボードの参加・更新のどれか）、機能ごとの利用人数、日ごとの新規ユーザー・新規サークル（日本時間で直近 30 日）、開催日の一覧（新しい順 24 件） |
| GET | `/api/admin/usage/spaces` | `?date=開催日&min=2` 開催日ごとに、同じスペースを登録した人数の多い順 100 件。表記ゆれ（`東7` / `東7ホール`、全角半角、大文字小文字）はそろえ、同じ人の重複は 1 人。`min` は 2〜1000（既定 2）で、1 人だけのスペースは出さない |

---

### `sync.ts` — `/api/sync`

データのインポート・エクスポート用エンドポイント。

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/export` | 全書籍データを JSON でエクスポート |
| POST | `/import` | 書籍データを JSON から一括インポート（`upsert` で重複対応） |
