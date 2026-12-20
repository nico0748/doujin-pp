# src/data/

静的マスターデータを格納するディレクトリ。コンパイル時に埋め込まれる読み取り専用データ。

## ファイル

### `templates.ts`

アプリ内蔵の公式テンプレートデータ一覧。即売会イベントのサークル配置テンプレートを定義する。

**型:** `src/types/template.ts` の `Template` 型に従う

**使用箇所:** `src/components/map/TemplateImportModal.tsx`、`src/pages/TemplatesPage.tsx`
