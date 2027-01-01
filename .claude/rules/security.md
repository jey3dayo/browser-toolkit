---

paths:

- "src/**/*.{ts,tsx}"
- "manifest.json"

---

# セキュリティガイドライン（要約ミラー）

このファイルは編集時に読み込む要約ミラーです。規則の正本は [docs/architecture.md](../../docs/architecture.md) の[セキュリティ規約](../../docs/architecture.md#セキュリティ規約)で、規則の追加・変更は正本へ行います。

## 要点

- **XSS**: `innerHTML` / `outerHTML` / `document.write()` / 未サニタイズの `insertAdjacentHTML()` / `eval()` / `Function()` / 未サニタイズの `dangerouslySetInnerHTML` は原則禁止。テキストは `textContent`、Markdown は `react-markdown`、やむを得ず HTML を描画するときは DOMPurify
- **認証情報**: API トークンと OAuth 認証情報は `chrome.storage.local` のみ。`chrome.storage.sync` に置かない
- **ログ**: ユーザー入力の本文や機密情報を出力しない。デバッグは `debugLog` に長さなどのメタ情報だけを渡す
- **入力検証**: 外部入力は長さ・型・形式を検証し、境界では Valibot のスキーマを使う。ユーザー入力から `RegExp` を組み立てない（ReDoS 対策の上限は正本を参照）
- **CSP**: `connect-src` や権限を変えるときは [AGENTS.md の Release / Permission Review](../../AGENTS.md#release--permission-review) に従う

詳細・コード例・レビューチェックリストは正本の[セキュリティ規約](../../docs/architecture.md#セキュリティ規約)を参照してください。
