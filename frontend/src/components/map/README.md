# src/components/map/

会場マップ関連のコンポーネントを格納するディレクトリ。

## ファイル

### `RouteMapView.tsx`

会場マップ画像の上に巡回ルートを重ねて描くコンポーネント。線は SVG（viewBox を通路データの座標系に合わせて画像の伸縮に追従）、番号の丸・S/G は HTML で描く。`highlightLeg` で 1 区間だけ強調、`onImageClick` でタップ位置（パーセント座標）を受け取れる。

**使用箇所:** `src/pages/RouteBuilderPage.tsx`（ホールごとのルート表示・スタート/ゴール指定）、`src/pages/NavModePage.tsx`（次のサークルまでの線）

---

### `TemplateImportModal.tsx`

公式テンプレートデータ（即売会・ホール一覧）をアプリにインポートするモーダルコンポーネント。

**機能:**
- アプリ内蔵テンプレート一覧（`src/data/templates.ts`）から選択してインポート
- ファイル読み込み（JSON ファイルをアップロード）からインポート
- インポート前にプレビュー表示

**使用箇所:** `src/pages/MapPage.tsx`
