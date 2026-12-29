# Browser Toolkit 開発ガイド

## プロジェクト概要

Browser Toolkit は個人用の Chrome 拡張機能（Manifest V3）です。[README の機能一覧](README.md#機能一覧)と [Notion に保存](README.md#notion-に保存)で、利用者の操作を確認できます。

## 開発前に必読

コードを変更する前に、[アーキテクチャ](docs/architecture.md)、[Context Actions の仕様](docs/context-actions.md)、[開発規約](.claude/rules/development.md)、[セキュリティガイドライン](.claude/rules/security.md)と、下の表にある変更対象の正本を確認してください。

## Source Of Truth

長期的に維持する仕様やルールを参照・更新するときは、まず下表で正本を確認してください。開発ワークフロー、参照先の案内、正本の一覧は `AGENTS.md` に集約し、個別の詳細仕様や運用ルールはそれぞれの正本に置きます。

| 対象                                 | 正本                                                                                      | 用途                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 開発ワークフロー・参照先・正本一覧   | `AGENTS.md`                                                                               | 開発時の基本ルール、正本表、ドキュメント間の案内                                          |
| AI 向けリポジトリマップ              | `llms.txt`                                                                                | ランタイム境界・主要ソースパス・コマンドの簡潔な索引                                      |
| 製品スコープ・利用者向け仕様         | `README.md`, `docs/context-actions.md`                                                    | 機能範囲、利用者向け説明、Context Actions の送信範囲とプライバシー方針                    |
| プライバシーポリシー                 | `docs/privacy-policy.html`                                                                | ストア提出・利用者向けの情報取り扱い方針                                                  |
| 技術アーキテクチャ・実行方針         | `docs/architecture.md`, `.claude/rules/development.md`                                    | Chrome Extension MV3、ランタイム境界、ストレージ、AI プロバイダー、品質ゲート             |
| コード構成・配置ルール               | `AGENTS.md`, `docs/architecture.md`, ソースツリー                                         | ディレクトリ構成、エントリポイントの責務、機能配置、命名規則                              |
| コーディング規約・セキュリティ       | `.claude/rules/development.md`, `.claude/rules/security.md`                               | TypeScript、`Result` 型、XSS 対策、機密情報の扱いなどの実装ルール                         |
| UI デザインシステム                  | `DESIGN.md`                                                                               | ポップアップ・オーバーレイ・共有 UI の視覚ルール、Design Tokens、Storybook 参照           |
| UI デザインレビュー手順              | `DESIGN_REVIEW.md`                                                                        | `DESIGN.md`・共有 UI・機能固有実装の振り分け、Storybook 確認、レビュー手順                |
| UI 表示文言                          | `src/i18n/resources/`, `src/i18n/resources.ts`                                            | 機能別の表示文言と翻訳キー、i18next 用の集約                                              |
| ポップアップ・オーバーレイ共有 UI    | `src/components/`, `src/ui/`, `src/styles/`                                               | 共有 React コンポーネント、テーマ、トースト、Shadow DOM スタイル                          |
| スタイルトークン・テーマ仕様         | `docs/style-management.md`                                                                | Design Token の階層、テーマ切り替え、ShadowRoot へのスタイル適用                          |
| スタイルトークン実装                 | `src/styles/`, `src/ui/theme.ts`                                                          | トークン CSS、テーマ適用、ShadowRoot スタイルシート連携の実装                             |
| Context Actions 仕様                 | `docs/context-actions.md`                                                                 | 実行経路、対象解決、組み込みアクション、カレンダー連携の仕様                              |
| Context Actions 実装・プロンプト     | `src/context_actions.ts`, `src/prompts/`                                                  | アクションの既定値と AI プロンプトテンプレート（表示文言とは分離）                        |
| ストレージスキーマ・マイグレーション | `src/storage/`, `src/storage/migrations.ts`, `src/schemas/`                               | ストレージ構造、マイグレーション、実行時バリデーション                                    |
| 検索結果ブロックリスト               | `src/search-blocklist/`, `src/content/search-blocklist-ui/`                               | ブロック判定ロジック、ルール構文、検索エンジン別アダプター、浮動 UI・ダイアログ・件数バー |
| 画像ズーム（X）                      | `src/image-zoom/`                                                                         | X の写真表示での全画面ズームビューア、元画像 URL 解決とダウンロード依頼                   |
| フォーカス維持                       | `src/focus-override/`                                                                     | 非アクティブタブを表示中扱いとするスクリプト注入とパターン管理                            |
| 手動 E2E テスト手順                  | `docs/e2e-test-checklist.md`                                                              | 実ブラウザでの手動 E2E 確認項目                                                           |
| アイコン・ロゴ管理                   | `docs/icon-setup.md`                                                                      | アイコン画像の生成・差し替え手順                                                          |
| 未使用コード監査（Knip）             | `docs/knip.md`                                                                            | Knip の report-only 運用とエントリ設定・トリアージ記録                                    |
| セットアップ・使い方（利用者向け）   | `README.md`                                                                               | インストール、使い方、開発環境構築、利用者向けの機能紹介                                  |
| Chrome Web Store 提出                | `scripts/package-cws.mjs`, `scripts/publish-cws.mjs`, `.github/workflows/publish-cws.yml` | 提出用 zip 生成、Chrome Web Store API v2 アップロード・審査提出                           |
| ビルド・検証コマンド                 | `package.json`, `mise.toml`                                                               | スクリプト定義、CI 相当の検証手順、ツールバージョン                                       |
| ビルド出力                           | `dist/`                                                                                   | 生成物（正本ではない）                                                                    |

新しいルールや仕様を追加するときは、表に示した正本へ記載してください。表示文言は `src/i18n/resources/` の機能別ファイルに置き、UI 層で `t()` を通じて解決します。AI プロンプトは `src/prompts/`、ストレージキーとマイグレーションは `src/storage/`、実行時バリデーションは `src/schemas/`、プロトコル上の識別子や既存データ互換のための正規表現は担当モジュールに置き、UI 表示文言とは混同しないでください。

## Release / Permission Review

`manifest.json` の権限や `host_permissions` を変更する場合は、実装前に以下を確認してください。

- `<all_urls>` は、全ページでのテーブルソート、選択テキストの取得、ページ本文へのフォールバック、Shadow DOM オーバーレイの表示に使っています。より狭い match pattern へ変更する場合は、これらの既存機能が対象外ページで壊れないかを検証してください。
- `scripting` はアクティブタブへの機能注入（フォーカス維持や Gemini への自動入力を含む）、`downloads` は `.ics` や元画像などのファイル保存、`notifications` はユーザー向け通知、`alarms` は Manifest V3 Service Worker の復帰補助に使っています。未使用に見える権限を削る前に、対応する処理経路を `src/background.ts`、`src/content.ts`、`src/popup/` から確認してください。
- `commands` の `notion-clip`（Notion保存のクリップ画面を開くショートカット）は権限を要求しません。ポップアップは `chrome.action.openPopup()`（Chrome 127 以降）で開き、開けなかったときの案内に既存の `notifications` を使います。起動時の対象タブは `chrome.storage.session` に一時的に記録するだけで、`tabs` 権限は追加していません。
- ChatGPT プラン（Sign in with ChatGPT）はトークン取得と失効処理に `https://auth.openai.com` を使います。認可コードはループバックリダイレクト（`http://127.0.0.1:1455/auth/callback`）のタブ URL を `tabs.onUpdated` で読み取って受け取っており、この読み取りは既存の `<all_urls>` に依存します（`tabs` 権限は追加していません）。
- `https://gemini.google.com/*` は、右クリックメニューの「Geminiで要約」で `chrome.tabs.create` により開いたタブへ `chrome.scripting.executeScript` でプロンプトを注入するために使っています。拡張機能ページから `fetch` する経路はないため、`content_security_policy.connect-src` には含めません。
- Notion クリップ画面の表紙欄とファイル欄、および保存先の画像アイコン（`NotionDestinationIcon` の `external` 型）は、保存時と同じ `NotionExternalFileUrlSchema` を通った画像 URL を、拡張機能ページの `<img referrerpolicy="no-referrer">` から読み込みます。URL の検査と転送時の接続については[プライバシーポリシー](docs/privacy-policy.html)を参照してください。CSP に `img-src` や `default-src` を足すときは、プレビューが表示できることを確認してください。
- AI プロバイダーの API エンドポイントを追加・変更するときは、`src/constants/api-endpoints.ts` の `ALLOWED_API_ORIGINS`、`manifest.json` の `host_permissions`、`content_security_policy.connect-src` を同じ差分で揃えてください。
- Chrome Web Store へ外部配布する際は、強い権限を要求する理由をストアの説明や `docs/privacy-policy.html` へそのまま転記できる粒度で残してください。
- `content_scripts` は 3 エントリ構成です。全ページ向けの `dist/content.js`（`document_idle`）に加え、検索結果ブロックリスト用の `dist/search-blocklist.js` を `*://www.google.com/search*` と `*://www.google.co.jp/search*` に限定して `document_start` で注入しています。`<all_urls>` の `host_permissions` はこの 2 本目のために広げたものではなく、既存の全ページ機能向けです。
- 3 エントリ目は画像ズーム用の `dist/image-zoom.js` で、`*://x.com/*` と `*://twitter.com/*` に限定して既定の `document_idle` で注入しています。元画像の保存には既存の `downloads` 権限を使い、background 側で `https://pbs.twimg.com/media/` 以外の URL を拒否します。新たな権限は追加していません。

## 開発時の注意点

- [ランタイム境界](docs/architecture.md#ランタイム境界)と[ストレージの扱い](docs/architecture.md#ストレージ書き込みとクォータフォールバック)に従います。
- [開発規約](.claude/rules/development.md)に従い、UI の文言は日本語で統一します。技術スタックと主要なソースパスは [llms.txt](llms.txt) で確認できます。

## コード変更時のチェックリスト

1. **理解**: 該当する正本ドキュメントに目を通したか
2. **設計**: 既存のパターンやランタイム境界に沿っているか
3. **セキュリティ**: XSS 対策や入力検証を実装したか
4. **テスト**: ユニットテストを追加し、必要に応じて手動確認を行ったか
5. **品質**: 単独作業なら `mise run ci` を通したか。並行セッションがある場合はツリー全体を整形し直す `mise run ci` を避け、個別の lint・テストと差分に限ったフォーマットで確認したか
6. **ドキュメント**: 仕様や構成が変わった場合に関連する正本を更新したか

UI、ポップアップ、オーバーレイ、Design Token、共有コンポーネントを変更した場合は、PR 前に `mise run test:storybook` の実行も必須とします。[GitHub Actions の Storybook ジョブ](.github/workflows/ci.yml)は通常の PR では実行されません。手動実行時と、ドキュメント以外の変更を含むマージキュー（`merge_group`）で実行されます。[ライト・ダーク両テーマの画像比較](README.md#storybook-の画像比較)は別のローカルテストです。

## 開発フロー

[セットアップ](README.md#セットアップ)の後、上のチェックリストに沿って検証し、リリース前に `mise run build` を実行します。[開発コマンド](README.md#コマンド)も参照してください。

CI の完了待ちでは、`sleep` ループや `gh pr checks --watch` による手待ちをせず、T3 Code の `watch_pull_request` を既定とし、使えない場合は `gh event listen` で待つこと。待機中はエージェントがブロックされ壁時計だけが過ぎるため、イベント駆動で通知を受ける。
