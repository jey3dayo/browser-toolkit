---

paths:

- "src/**/*.{ts,tsx}"
- "manifest.json"

---

# Chrome 拡張機能 開発ルール（要約ミラー）

このファイルは編集時に読み込む要約ミラーです。規則の正本は [docs/architecture.md](../../docs/architecture.md) の[開発規約](../../docs/architecture.md#開発規約)と[セキュリティ規約](../../docs/architecture.md#セキュリティ規約)で、規則の追加・変更は正本へ行います。

## 要点

- **TypeScript**: strict mode、`any` と安易な型アサーションは使わない、エラーは `Result` / `ResultAsync`、非同期は `async` / `await`、フォーマットは Biome
- **HTML / CSS**: セマンティックな HTML、Design Token 経由で指定、ポップアップ幅は `--layout-popup-width`、`alt` と `aria` 属性を付ける
- **UI 部品**: Base UI は共有部品と `src/ui/toast*` の中だけ、アイコンは `Icon` 経由、ネイティブ要素とレイアウト用クラスは共有部品を使う
- **テスト**: `mise run ci` が基準。配置は `tests/<dir>/`、ビルド契約は `tests/build/`、jsdom は `*.dom.test.ts(x)`
- **リリース**: SemVer、出荷バージョンの正本は `manifest.json`（`package.json` と揃える）。GitHub Release の公開で Chrome Web Store へ自動提出
- **開発のヒント・よくあるエラー**: 正本の[開発のヒント](../../docs/architecture.md#開発のヒント)を参照

## 参照

- [アーキテクチャ](../../docs/architecture.md)
- [セキュリティ規約](../../docs/architecture.md#セキュリティ規約)
- [DESIGN.md](../../DESIGN.md)
- [docs/e2e-test-checklist.md](../../docs/e2e-test-checklist.md)
- [docs/icon-setup.md](../../docs/icon-setup.md)
