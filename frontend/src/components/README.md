# src/components/

再利用可能な React コンポーネントを役割ごとに分類して格納するディレクトリ。

## ディレクトリ構成

```
components/
├── ui/       # 汎用 UI プリミティブ（ボタン・インプット）
├── layout/   # ページレイアウト・サイドバー
├── books/    # 書籍機能に特化したコンポーネント
├── map/      # 会場マップ関連コンポーネント
└── admin/    # 管理画面（/admin）のタブ
```

## ファイル（直下）

### `Onboarding.tsx`

初回アクセス時に表示するオンボーディング画面。アプリの主要機能をスライド形式で紹介する。
完了後 `localStorage` に `ONBOARDING_KEY` を保存し、以降は表示しない。

**使用箇所:** `src/App.tsx`（`AuthGate` 内）

---

## サブディレクトリ

### [ui/](ui/README.md)
特定のビジネスロジックを持たない汎用 UI コンポーネント。

| コンポーネント | 説明 |
|---|---|
| `Button` | バリアント・サイズ・ローディング状態を持つボタン |
| `Input` | Tailwind スタイルのテキスト入力フィールド |

### [layout/](layout/README.md)
アプリ全体のページ構造とナビゲーションを制御するコンポーネント。

| コンポーネント | 説明 |
|---|---|
| `AppLayout` | サイドバー＋メインコンテンツのアプリレイアウト全体 |
| `PageSidebar` | ナビゲーション・ユーザー情報・ログアウト |

### [books/](books/README.md)
書籍管理機能の中核をなすコンポーネント群。

| コンポーネント | 説明 |
|---|---|
| `BookList` | 書籍一覧・検索・フィルタリング・ソートのメインページ |
| `BookItem` | 個別書籍カード表示 |
| `BookForm` | 書籍の新規追加・編集フォーム |
| `BookDetailModal` | 書籍詳細表示モーダル（閲覧・編集・削除） |
| `BarcodeScanner` | カメラを使った ISBN バーコードスキャナー |

### [map/](map/README.md)
会場マップ関連コンポーネント。

| コンポーネント | 説明 |
|---|---|
| `WalkableEditor` | 会場マップ画像から通路・スペースを抽出・手修正する歩行領域エディタ |
| `TemplateImportModal` | 公式テンプレートデータのインポートモーダル |

### admin/
管理画面（`pages/AdminPage.tsx`）のタブのうち、大きいものを分けて置く。

| コンポーネント | 説明 |
|---|---|
| `UsageTab` | 「利用状況」タブ。登録ユーザー数・直近 7 / 30 日に使った人・機能ごとの利用人数・日ごとの推移（直近 30 日）・開催日ごとのスペース別登録人数。`/api/admin/usage` を読むだけで、新しい行動ログは取らない。グラフの色は `index.css` の `.viz-root` 変数（ダーク / ライトで別の色） |

## コンポーネント間の主な関係

```
AppLayout
└── PageSidebar     ← ナビゲーション
└── (children)      ← AnimatedRoutes
    └── BookList
        ├── BookForm        ← 新規追加モード
        ├── BookItem[]
        │   └── BookDetailModal
        │       └── BookForm  ← 編集モード
        └── BarcodeScanner
    └── MapPage
        ├── WalkableEditor
        └── TemplateImportModal
```
