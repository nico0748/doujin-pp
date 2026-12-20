# src/pages/

ルーティングのターゲットとなるページレベルのコンポーネントを格納するディレクトリ。`App.tsx` の `<Route>` に直接割り当てられるコンポーネントを置く。

## ファイル

### `LoginPage.tsx`

ユーザーのログイン・新規登録ページ。Firebase Authentication を使った認証を提供する。

**ルート:** 未ログイン時に `AuthGate` が表示（`/login` への明示的なルートはなし）

**認証方式:**
- Email / Password（`signInWithEmailAndPassword` / `createUserWithEmailAndPassword`）
- Google（`signInWithPopup` + `GoogleAuthProvider`）
- X / Twitter（`signInWithPopup` + `TwitterAuthProvider`）

**ソーシャルログイン初回登録フロー:**
1. `additionalUserInfo.isNewUser === true` を検出
2. `AuthContext` の `setPendingTerms(true)` を呼び出す
3. `App.tsx` の `AuthGate` が `SocialTermsModal` → `UsernameSetupModal` を順に表示

**エクスポート:**
- `LoginPage` — メインのログインフォームコンポーネント
- `SocialTermsModal` — ソーシャルログイン初回時の利用規約同意モーダル

---

### `ToolsPage.tsx`

設定・ツールページ。左カテゴリ＋右コンテンツの 2 ペインレイアウト。

**ルート:** `/tools`

**カテゴリ:**
| カテゴリ | 内容 |
|---|---|
| パーソナライズ | テーマ（ダーク/ライト）・フォントサイズ・背景画像・アニメーション削減・マーカーサイズ |
| データ管理 | 本棚・買い物リストのインポート/エクスポート（JSON・CSV・Excel） |
| アカウント | ユーザー名インライン編集・メールアドレス表示・ログアウト |
| サポート | 利用規約・プライバシーポリシー・フィードバック（Google フォーム） |

**依存:**
- `AppSettingsContext` - テーマ等の設定変更
- `useSync` - 本棚データのインポート/エクスポート
- `useAuth` - ユーザー情報・ログアウト

---

### `MapPage.tsx`

会場マップページ。マップ画像のアップロード・サークルピン配置・マーカー表示を担う。

**ルート:** `/map`

**主な機能:**
- PDF / 画像ファイルのアップロード（Cloudflare R2 または Base64 Data URL）
- 画像の回転・クロップ
- `imageToSvg` で SVG トレースを生成
- サークルピンをマップ上にドラッグ配置
- ピンクリックでサークル詳細ポップアップ（アイテム別ステータス表示・変更）
- マーカーサイズを `AppSettings.mapMarkerSize` で制御（small/normal/large）

---

### `ShoppingListPage.tsx`

買い物リスト（即売会・サークル・アイテム管理）ページ。

**ルート:** `/shopping`

**主な機能:**
- 即売会（DoujinEvent）の作成・編集・削除
- サークルの追加・編集・削除・購入ステータス管理
- サークル内アイテム（CircleItem）の追加・個別ステータス管理
- CSV / Excel インポート・エクスポート・テンプレートダウンロード
- X（Twitter）代理購入シェア（イベント単位・サークル単位）
- 予算管理（予算入力・合計金額・残高表示）

---

### `NavModePage.tsx`

会場内ルートナビモードページ。

**ルート:** `/shopping/nav`

**主な機能:**
- 買い物リストのサークルを order（巡回順）に並べ、1 件ずつ表示
- 会場マップに、直前に回ったサークル（なければスタート）から次のサークルまでの線を表示
- 「ルート」から巡回ルート作成画面へ移動できる

---

### `RouteBuilderPage.tsx`

巡回ルート作成画面。

**ルート:** `/shopping/route?eventId=…`

**主な機能:**
- 即売会・日程で対象を絞り、方針（最短 / 重要度優先 / 広い通路優先）を選ぶ
- ホールごとに回る順番を計算（`lib/routeBuilder.ts`）。会場マップでスタート・ゴールを指定できる
- ホールごとに会場マップ上へルートの線と番号を表示（手で並べ替えると線も引き直す）。拡大表示あり
- サークル・ホールの順番を ↑↓ で手直し、テキストコピー・CSV 書き出し
- 「この順番でナビ開始」で order を保存してナビモードへ

---

### `MyCirclePage.tsx`

自分がサークル参加するときの情報と、X の参加告知を作るページ。

**ルート:** `/shopping/my-circle?eventId=…`（買い物リストの即売会カードの店アイコンから開く）

**主な機能:**
- サークル名・ペンネーム・スペース・参加日・サークルカット・頒布物・ひとこと・ハッシュタグを入力し、`DoujinEvent.myCircle` に保存
- 告知画像（1200×675）を `lib/myCircle.ts` の `drawAnnouncementImage` で canvas に描いて PNG 保存（6 色のテーマ）
- 告知文を作ってコピー・X の投稿画面を開く。X の文字数（日本語 2 文字換算）を表示
- スマホでは Web Share で画像と文章をまとめて共有
- 告知文は `lib/announcementParse.ts` で読み戻せる書式（見た人が「X告知から」で買い物リストに入れられる）

---

### `BoardsPage.tsx` / `BoardPage.tsx`

仲間ボード。一緒に回る仲間と、サークルごとの担当・買えた・完売を共有する。

**ルート:** `/shopping/boards`（一覧・作成・コードで参加。`?code=` 付きの招待リンクで参加フォームを開く）、`/shopping/boards/:id`（ボード）

**主な機能:**
- 参加コードのコピー・招待文の共有、メンバーごとの担当数と進み具合
- 「買えた」「完売」の切り替えと担当の割り当て（楽観的更新、15 秒ごとに自動更新）
- 自分の買い物リストから追加（元サークルを覚えておく）・手入力で追加
- 自分のリストとの反映（ボード → リスト、リスト → ボード。どちらも「まだ」の側だけを進める）
- 作った人はボード名変更・参加コードの作り直し・メンバーを外す・削除、メンバーは抜ける

---

### `LandingPage.tsx`

ログイン不要のアプリ紹介ページ。

**ルート:** `/about`（公開・認証不要）

**内容:**
- 機能紹介（実スクリーンショット画像使用）
- 公式テンプレートデータ（即売会・ホール JSON）のダウンロード
- FAQ

---

### `TemplatesPage.tsx`

公式テンプレートデータの閲覧・インポートページ。

**ルート:** `/templates`（公開・認証不要）

---

### `LineCallbackPage.tsx`

> **現在未使用。** LINE ソーシャルログイン用の OAuth コールバック受け取りページとして実装されたが、LINE 認証は削除済み。
