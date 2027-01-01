---

type: reference
title: Browser Toolkit アーキテクチャ
description: Chrome Extension Manifest V3 としての Browser Toolkit の設計原則、ランタイム境界、開発規約、セキュリティ規約、主要コンポーネントを説明する。
resource: urn:browser-toolkit:docs:architecture
tags:

- category/architecture
- audience/developer
  timestamp: 2026-11-27
  audience: developer
  owner: browser-toolkit

---

# Browser Toolkit アーキテクチャ

Browser Toolkit の設計原則、ランタイム境界、開発規約、セキュリティ規約、主要コンポーネントの構成をまとめています。

## 目次

- [全体アーキテクチャ](#全体アーキテクチャ)
- [ランタイム境界](#ランタイム境界)
- [ID 生成システム](#id-生成システム)
- [AI 統一インターフェース](#ai-統一インターフェース)
- [エラーハンドリング](#エラーハンドリング)
- [ストレージ書き込みとクォータフォールバック](#ストレージ書き込みとクォータフォールバック)
- [ストレージマイグレーション運用](#ストレージマイグレーション運用)
- [設定のエクスポート・インポート](#設定のエクスポートインポート)
- [開発規約](#開発規約)
- [セキュリティ規約](#セキュリティ規約)
- [設計原則](#設計原則)

## 全体アーキテクチャ

Browser Toolkit は、Chrome Extension（Manifest V3）として構築した個人用のブラウザユーティリティ集です。

```
┌─────────────────────────────────────────────────────────────┐
│                     Chrome Extension                         │
│                    (Manifest V3)                             │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐ │
│  │  Background  │  │   Content    │  │ Popup / Options  │ │
│  │    Worker    │  │    Script    │  │       UI         │ │
│  │ (Service     │  │  (Page DOM)  │  │     (React)      │ │
│  │  Worker)     │  │              │  │                  │ │
│  └──────────────┘  └──────────────┘  └──────────────────┘ │
│        │                  │                    │            │
│        │    chrome.       │    chrome.         │            │
│        │   runtime.       │   runtime.         │            │
│        │  sendMessage     │  sendMessage       │            │
│        │                  │                    │            │
│        └──────────────────┼────────────────────┘            │
│                           │                                 │
│                 ┌─────────▼──────────┐                      │
│                 │  Message Passing   │                      │
│                 │   (Type-safe)      │                      │
│                 └────────────────────┘                      │
│                                                              │
│  ┌──────────────────────────────────────────────────┐      │
│  │  Search Blocklist (Content Script #2)             │      │
│  │  (src/search-blocklist.ts, document_start, no UI) │      │
│  └──────────────────────────────────────────────────┘      │
│                                                              │
│  ┌──────────────────────────────────────────────────┐      │
│  │  Image Zoom (Content Script #3)                   │      │
│  │  (src/image-zoom.ts, x.com / twitter.com only)    │      │
│  └──────────────────────────────────────────────────┘      │
│                                                              │
│  ┌──────────────────────────────────────────────────┐      │
│  │  Focus Override (Dynamic Content Script)          │      │
│  │  (src/focus-override.ts, registered per pattern)  │      │
│  └──────────────────────────────────────────────────┘      │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

## ランタイム境界

Browser Toolkit には独立した実行環境（ランタイム境界）があり、それぞれ異なる責務を担います。

### 1. Background Worker (`src/background.ts`)

**役割**: 特権 API へのアクセスと、ページ間で共有される状態の管理

- 主な機能:
  - コンテキストメニューの管理（`chrome.contextMenus`）
  - ショートカット（`chrome.commands`）から Notion 保存のクリップ画面を開く起動（`src/background/notion_clip_launch.ts`）
  - OpenAI / ChatGPT プラン / Anthropic / z.ai 向け API リクエストの送信（`fetch`）
  - ChatGPT プランの OAuth サインイン・リフレッシュ・サインアウト
  - ストレージ管理（`chrome.storage.sync`、`chrome.storage.local`）とマイグレーション実行
  - フォーカス維持スクリプトの動的登録（`src/background/focus_override_registration.ts`）
  - メッセージハンドリング（`chrome.runtime.onMessage`）と元画像ダウンロードの URL 検証
- API へのアクセス範囲:
  - 利用可能: `chrome.contextMenus`、`chrome.storage`、`chrome.tabs`、`chrome.scripting`、`chrome.downloads`、CORS 制限のない `fetch`
  - 利用不可: Web ページの DOM

### 2. Content Script (`src/content.ts`)

**役割**: 全ページ共通の DOM 操作と、ユーザー操作の検出

`manifest.json` はこのスクリプトとともに `content.css` を読み込みます。

- 主な機能:
  - テーブルソート機能の注入と `MutationObserver` による動的テーブル検出
  - オーバーレイ UI（Context Actions の結果表示、フォローアップ質問、QR コード表示）
  - 選択テキストの取得と一時キャッシュ、テンプレートのプレーンテキスト貼り付け
  - Google 検索ページでの検索結果ブロックリスト UI（`src/content/search-blocklist-ui/`）の遅延ロード

テーブル機能の有効化と監視のライフサイクルは `src/content/table-auto-exec.ts` が管理します。`setupTableAutoExec` が返す `enable()` は既存テーブルへの適用と動的テーブルの監視を重複なく開始します。手動実行の呼び出し側はこの 1 操作だけを使い、URL 設定に基づく自動実行、タブの表示状態の変化、`pagehide` 時の監視停止は同モジュール内に閉じています。`table-observer.ts` の監視終了関数は `MutationObserver` と未実行のデバウンスタイマーをまとめて停止し、ソートや行フィルタリングの DOM 処理自体は `table-sort.ts` に残しています。

- API へのアクセス範囲:
  - 利用可能: ページ DOM の読み書き、Shadow DOM（スタイル隔離）、`chrome.runtime.sendMessage`
  - 利用不可: `chrome.contextMenus`、CORS 制限のない `fetch`

### 3. Popup UI (`src/popup.ts`) と Options UI (`src/options.ts`)

**役割**: 日常操作（ポップアップ）と管理操作（オプションページ）のユーザーインターフェース

`popup.html` と `options.html` は、それぞれ `popup_bootstrap.js` と `options_bootstrap.js` を経由して `dist/popup.js` と `dist/options.js` を読み込みます。ブートストラップはビルド出力がない場合も扱います。

どちらも `src/popup/App.tsx` の `PopupApp` を `surface` prop 付きで描画し、`src/popup/bootstrap.ts` で共通の初期化（テーマ、スタイル、React root の構築）を行います。`src/popup/panes.ts` の `getPaneSurface` が各ペインの標準表示先（`popup` または `options`）を決め、`canSurfaceRender` がその画面で描画できるかを判定します。Notion は保存画面をポップアップに残し、管理画面はオプションページに表示します。

ポップアップは日常操作の 6 ペイン（アクション、カレンダー、リンク作成、Notion 保存、検索ブロック、サイト別機能）を描画し、既定ペインは `pane-home` です。「Notion 保存」ペイン（内部 ID は `pane-home`）は最後に使ったフォームのクリップ画面を直接表示し、その編集画面が最初に描画された時点で 1 回だけ、タイトル欄の末尾へフォーカスを置きます。`popup.html#pane-home?focus=notion-clip` で開いたときも同じです。一覧（保存先の選択）が出る場合や、タイトル欄が描画されない画面（読み込み中、読み込み失敗、既存ページの案内など）では動かしません。一覧から選んだとき、「クリップ画面に戻る」、既存ページ案内からの戻り、保存完了、Options の `initialForm` は、従来どおり見出しへ置きます。ショートカットからの起動は、この入口を使います（「Notion フォーム」の節を参照）。`pane-notion` はオプションページ専用で、ポップアップでは初期ハッシュとライブのハッシュ変更のどちらでも `pane-home` へ読み替えます。オプションページは管理系の 5 ペイン（検索エンジン、まとめて検索、テンプレート、履歴、設定）と Notion 管理を描画します。ポップアップで描画できないそのほかのペインの初期ハッシュは既定ペイン（`pane-home`）へフォールバックし、ライブのハッシュ変更では無視します。旧 URL からオプションページに渡されたポップアップ専用ペインは、既定の管理ペイン（`pane-settings`）へフォールバックし、focus 指定を外してハッシュを正規化します。ポップアップから管理系ペインへ移るときは、`PopupRuntime.openOptionsPane` がそのペインを描画できる画面を別タブで開いてポップアップを閉じます。

- API へのアクセス範囲:
  - 利用可能: `chrome.runtime.sendMessage`、`chrome.storage`、`chrome.tabs`（限定的）
  - 利用不可: ページ DOM への直接アクセス

### 4. Search Blocklist Content Script (`src/search-blocklist.ts`)

**役割**: Google 検索結果ページでのブロック判定と非表示処理

`content_scripts` の 2 本目のエントリとして `document_start` で注入されます。既存の `content.ts` は `document_idle` で読み込み、`src/content/table-observer.ts` が `document.body` を監視する前提になっているため `document_start` へ移せません。その制約を避けるため、このエントリを分離しています。

バンドルに React は含めません。esbuild の設定（`scripts/build-shared.mjs`。`scripts/bundle.mjs` はそこから import）が `format: "iife"` で code splitting に対応していないため、UI コンポーネントをここに混ぜると Google 検索を開くたびに React が余分にパースされます。判定・非表示・状態管理だけをこのエントリに置き、浮動ボタン・ダイアログ・件数バーの UI は `src/content/search-blocklist-ui/` として既存の `content.js` 側から遅延ロードしています。

- API へのアクセス範囲:
  - 利用可能: ページ DOM の読み書き（対象検索ページのみ）、`chrome.storage.local`
  - 利用不可: `chrome.contextMenus`、CORS 制限のない `fetch`

### 5. Image Zoom Content Script (`src/image-zoom.ts`)

**役割**: X（`x.com` / `twitter.com`）の写真表示でのズーム表示と元画像のダウンロード

`content_scripts` の 3 本目のエントリとして、X に限定して既定の `document_idle` で注入されます。X の写真表示（`/status/<id>/photo/<n>`）で画像をクリックすると、Shadow DOM の全画面ビューアが開きます。ビューア本体はサイト非依存のモジュールとして `src/image-zoom/` に配置し、対象画像の判定や元画像 URL への変換は X 専用アダプターに切り出しています。

画像のダウンロードはコンテンツスクリプトから `downloadImage` メッセージで background へ依頼します。URL はページ側から操作され得るため、background 側で送信元と本文の形を検証したうえで `https://pbs.twimg.com/media/` のみを許可し、ファイル名もメディア ID と許可リストの拡張子から組み立てます。

X の全ページ読み込み時に注入されるためパース負荷を抑える必要があり、`dist/image-zoom.js` に含まれるモジュールでは `@/i18n`（i18next）、`@/ui/styles`（全コンポーネント CSS）、`@/content/*` の import を禁止しています。代わりに `@/i18n/lite` と `@/ui/styles-tokens` を使用します。`src/image-zoom/download-url.ts` は background と共有しており、background 側では `@/i18n` を使いますが、image-zoom 側（`src/image-zoom/download-request.ts`）はそこから型 `DownloadImagePayload` だけを `import type` することで境界を維持しています。この制約は `tests/build/image_zoom_bundle.test.ts` が metafile の入力一覧を denylist で検証し、minify 後 90KB 以下のサイズ上限とあわせて自動でチェックしています。

### 6. Focus Override Script (`src/focus-override.ts`)

**役割**: 登録された URL パターンのタブを、非アクティブ時でも表示中として扱わせるスクリプト

`src/background/focus_override_registration.ts` が登録済みパターンに応じて `chrome.scripting` 経由で動的に登録します。check-then-act 競合を避けるため、登録・解除処理は Promise キューで直列化しています。

### メッセージパッシング

ランタイム間の通信は、Union 型（`src/background/runtime_types.ts`）で定義した型安全なメッセージパッシングで行います。

```typescript
// src/background/runtime_types.ts
type RuntimeRequest =
  | { action: "testAiToken"; provider: AiProvider; token?: string }
  | { action: "summarizeEvent"; target: SummaryTarget }
  | { action: "openPopupPane"; paneId: string };

// 送信側（Popup）
chrome.runtime.sendMessage(
  { action: "summarizeEvent", target: { text, source, title, url } },
  (response) => {
    /* 結果処理 */
  }
);

// 受信側（Background Worker）
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "summarizeEvent") {
    handleSummarizeEventRequest(request, sendResponse);
    return true; // 非同期レスポンス
  }
});
```

- すべてのメッセージ形式を Union 型で定義し、未知の action には即座に失敗応答を返す
- 非同期応答を行うリスナーは `return true` を返し、メッセージチャネルを閉じないようにする
- `testAiToken` は、要求のプロバイダーと保存済みのプロバイダーが一致しない場合、外部 API に送信せずに失敗応答を返す
- モデル単体の保存直前に保存済みのプロバイダーを照合し、不一致なら再読み込みを求めるが、照合と書き込みは別のストレージ操作なので、その間に別画面でプロバイダーが変わる競合は残る。
- `testAiToken` の `provider` は必須で、省略した旧形式はリクエスト検証で拒否する。従来の `testOpenAiToken` は `openai` として照合し、保存済みのプロバイダーが `openai` の場合だけ実行する
- Notion 系のアクション（`notionOverwritePage` を含む）は、送信元が拡張自身の `popup.html` / `options.html` であることと `NotionRequestSchema` による本文の検証を通してから handler に渡す。これらは `RUNTIME_GUARDS` には載せない
- Notion 系以外の handler のアクションはすべて、同じように送信元と本文を検証してから handler に渡す。対象は `testAiToken`・`testOpenAiToken`・`chatgptAuthState`・`chatgptSignIn`・`chatgptSignOut`・`downloadDebugLogs`・`clearDebugLogs`・`getDebugLogStats`・`getDebugLogs`・`runContextAction`・`summarizeEvent`・`searchBlocklistMutate`・`chatFollowUp`・`openPopupPane`・`downloadImage`・`exportSettings`・`importSettings`（表は `src/background/runtime_guard.ts`、スキーマは `src/schemas/runtime_requests.ts`、送信元の判定は `src/background/runtime_sender.ts`）。`runtimeHandlers` のアクションはすべてこの表に載せる。`tests/background/runtime_guard.test.ts` が、載っていない handler がないことを検査する。送信元は 3 区分で、拒否時は `Result.fail` に表示用の文字列を載せて返す。
  - 拡張ページ限定（`popup.html` / `options.html`）: `searchBlocklistMutate` とコンテンツスクリプト限定のアクションを除くアクション
  - 拡張ページ、または検索結果ページのコンテンツスクリプト: `searchBlocklistMutate`。コンテンツスクリプトは `https://www.google.com` と `https://www.google.co.jp` の `/search` 配下からのタブ付きの送信に限る
  - コンテンツスクリプト（オーバーレイ、検索ブロックリスト UI、画像ズーム）: `chatFollowUp`（オーバーレイのチャット）、`openPopupPane`（オーバーレイの設定ボタンと検索ブロックリスト UI の設定リンク）、`downloadImage`（画像ズームの元画像保存）。拡張自身の ID で、タブ付きで、`sender.url` を解析でき、その protocol が `chrome-extension:` でないものを受け付ける（`isAllowedContentScriptSender`）。URL の種類は絞らない。`content.js` は `<all_urls>` で動き、QR コードのメニューは受信先のないタブへ `content.js` を再注入するため、オーバーレイは `http:`・`https:`・`file:` のほか `blob:`、`about:blank`、`data:` などのページにも出うる。許可リスト方式では取りこぼしが続くので、URL の scheme で拒否するのは `chrome-extension:` だけにする。拡張ページ（`popup.html` / `options.html`）や他の拡張のページは `chrome-extension:` の URL なのでこれで弾かれ、`sender.url` がないものも拒否する。フレームも `sender.frameId` では絞らない（Chrome は最上位フレームの `frameId` が 0 とは限らないため）。実際の防御は、拡張自身の ID、タブ付き、`strictObject` による本文の検証が担う。URL の認証情報は、判定に使わないので見ない。`openPopupPane` は、送信元がどのページのコンテンツスクリプトかまでは見ないので、検索ブロックリスト用の `paneId` が検索結果ページ以外から届いても弾かない。`downloadImage` も同様に、`x.com` / `twitter.com` 以外のページからのタブ付きの送信は受け付ける。ダウンロードできる URL は、送信元によらず handler の `validateTwimgMediaUrl` が `https://pbs.twimg.com/media/` のものに限る
  - `chatFollowUp` の `messages` は `role`（`user` / `assistant`）と `content` だけを持つ要素の配列、`context` は文字列で、スキーマでは件数と長さを制限しない。オーバーレイは応答が得られた会話と今回の質問を送る。失敗した質問は入力欄に戻し、エラーは入力欄のそばに表示する。`openPopupPane` の `paneId` は文字列で、未知の値は handler（`coercePaneId`）が `pane-actions` に丸める。`downloadImage` の本文は `action` と文字列の `url` だけで、URL の中身はスキーマでは見ない
  - `runContextAction` と `summarizeEvent` の `target` は `SummaryTarget`（`source`・`text` と任意の `title`・`url`）で、`text` の長さは制限しない（選択テキストはコンテンツスクリプト側に上限がないため）

## ID 生成システム

検索エンジングループやテキストテンプレートの ID は、[`generateId(name, prefix)`](../src/utils/id_generator.ts) で生成します。同じ名前と接頭辞からは同じ ID が得られますが、異なる名前でも ID が衝突することがあります。

- 形式は `{prefix}:{slug}-{hash}` です。名前を小文字にして英数字（`a-z`、`0-9`）以外の連続部分をハイフンに置き換え、両端のハイフンを取り除きます。slug が空なら `{prefix}:{hash}` になります。
- ハッシュは元の名前を UTF-16 のコード単位で処理し、32 ビット符号付き整数の絶対値を 8 桁の 16 進数で表します。

```typescript
generateId("通販・価格比較", "group"); // → "group:<8桁ハッシュ>"
generateId("Shopping", "group"); // → "group:shopping-<8桁ハッシュ>"
generateId("LGTM", "template"); // → "template:lgtm-0023a134"
```

## AI 統一インターフェース

Browser Toolkit は 4 つの AI プロバイダー（OpenAI、ChatGPT プラン、Anthropic、z.ai）に対応しています。

ChatGPT プラン（プロバイダー ID `chatgpt`）だけは API キーではなく [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source) の OAuth 認証を使い、Chat Completions API ではなく Responses API（`store: false` / `stream: true` 必須）へリクエストを送信します。

### 処理の流れ

```
prepareAiInput()   設定読み込み・20,000 文字クリップ・メタ情報構築
       │
       ▼
requestAiText()    プロバイダーに依存しない実行フロー
       │
       ▼
ai_credentials.ts  送信経路の振り分け
       ├── API キー系 ──▶ getAdapter(provider)
       │                     ├── OpenAI Adapter
       │                     ├── Anthropic Adapter
       │                     └── z.ai Adapter
       └── chatgpt ─────▶ chatgpt_session + Responses API (SSE)
```

### Context Actions の実行フロー

`src/background/action_executor.ts` の `executeContextAction({ action, target })` が、解決済みの対象テキストに対する `text` / `event` アクションの実行を担当します。プロンプトの検証、イベント抽出用の追加指示テンプレート、プロバイダー呼び出し、イベント結果の表示用整形をここに集約し、`AiResult<ContextActionOutput>` を返します。成功時は共通の `text`・`source`・`kind` を持ち、`kind: "event"` の場合のみ構造化された `event` も含みます。

対象テキストの解決、通知、ランタイム間メッセージのペイロード整形は呼び出し側が担当します。ランタイムのイベント応答は `eventText` のみを返し、右クリックからの直接実行では構造化された `event` もオーバーレイへ渡します。専用のカレンダー登録経路とプロバイダーアダプターはそれぞれ独立した構成を保っています。

アクションとカレンダー抽出の失敗応答は、表示用の文字列 `error` に加えて任意の `errorKind` を持ちます。API トークン未設定を設定読み込み時に検出した場合は `errorKind: "token-missing"` を付け、ポップアップ応答とオーバーレイに渡します。

### 型定義

```typescript
// src/background/ai_input.ts
export type PreparedAiInput = {
  settings: AiSettings; // プロバイダー、モデル、baseUrl、追加指示（API キー系のみトークン）
  clippedText: string; // 20,000 文字に制限されたテキスト
  meta: string; // タイトル、URL 情報
};

// src/ai/settings.ts
export type AiSettings =
  | (AiSettingsCommon & { provider: ApiKeyProvider; token: string }) // "openai" | "anthropic" | "zai"
  | (AiSettingsCommon & { provider: "chatgpt" }); // トークンは送信直前に非同期で解決する
```

### AI リクエストまわりのモジュール責務

- `src/background/ai_requests.ts`: 要約・イベント抽出・会話など、構造化出力形式など一部のプロバイダー分岐を除く共通の実行フロー
- `src/background/ai_input.ts`: 入力テキストの整形と設定の読み込み
- `src/background/ai_credentials.ts`: プロバイダーごとの送信経路の振り分け。API キー系プロバイダーはアダプター経由、`chatgpt` はアクセストークンを解決して Responses API へ送り、401 応答時は 1 回だけリフレッシュして再送する
- `src/ai/chat-completion-client.ts`: アダプター経由の HTTP 送信、許可オリジンの検証、タイムアウト、JSON パースと `Result` 変換
- `src/ai/openai-compatible-adapter.ts`: Chat Completions 互換の通信形式（Bearer 認証 / POST / `choices` / エラー抽出）のみ
- `src/ai/openai-adapter.ts` / `zai-adapter.ts`: 各プロバイダーの設定と送信前処理の組み立て
- `src/ai/openai-request-policy.ts`: OpenAI 固有のパラメータ制約（UI のモデル選択肢とは独立して管理）
- `src/ai/anthropic-adapter.ts`: Anthropic Messages API 向けの形式変換（`temperature` を送信しない条件は同ファイルの定義を参照）
- `src/ai/chatgpt/oauth.ts`: Sign in with ChatGPT（SIWC）の認可 URL 生成、コールバック解析、トークン応答および ID トークンクレームの検証（純粋関数）
- `src/ai/chatgpt/responses.ts`: Chat 形式から Responses 形式への変換、`response.completed` までの SSE 読み取り、SIWC 固有エラーのメッセージ化
- `src/background/chatgpt_session.ts`: サインイン・リフレッシュ・サインアウト（トークン失効）。リフレッシュトークンが回転する仕様のため、リフレッシュ処理は直列化する

#### ChatGPT プランのサインイン経路

SIWC はリダイレクト URI にループバック（`http://127.0.0.1:1455/auth/callback`）しか許可せず、Chrome 拡張機能側でそのポートを待ち受けることはできません。そのため、background が認可タブを開き、`chrome.tabs.onUpdated` で遷移先のタブ URL を読み取って認可コードを取得します。

タブを開いた時点でポップアップは閉じるため、PKCE・state・nonce は `chrome.storage.session` の `chatgptSignIn` に一時保存します。サインイン完了は `chrome.notifications` で通知し、ポップアップの表示は `storage.onChanged` で追従させます。

認証情報、発行済みのクライアント ID と登録時アカウント（`sub`）、および host ID は `chrome.storage.local` に保存し、`sync` には置きません。別アカウントでサインインし直された場合は既存トークンを失効させて再登録します。端末ごとに異なる host ID を使う必要があり、回転するリフレッシュトークンを複数端末で共有すると失効してしまうためです。ID トークンの署名検証は行わず、TLS 経由でトークンエンドポイントから直接受け取る経路に限定して `iss`・`aud`・`exp`・`nonce` とスコープを照合します。

`src/constants/models.ts` の選択肢にモデルを追加しても、リクエスト時のパラメータ制約は自動では切り替わりません。`temperature` を省略するモデルの条件は `src/ai/openai-request-policy.ts` の定義を参照してください。z.ai には OpenAI 固有の送信制約を適用しません。

### プロバイダー別アダプター

```typescript
// src/ai/get-adapter.ts
export function getAdapter(provider: ApiKeyProvider): ChatCompletionAdapter {
  switch (provider) {
    case "openai":
      return openaiAdapter;
    case "anthropic":
      return anthropicAdapter;
    case "zai":
      return zaiAdapter;
  }
}

// 各アダプターが実装する共通インターフェース
export type ChatCompletionAdapter = {
  buildRequest: (
    token: string,
    body: ChatRequestBody
  ) => {
    url: string;
    init: RequestInit;
  };
  extractText: (json: unknown) => string | null;
  extractError: (json: unknown, status: number) => string;
};
```

## エラーハンドリング

Browser Toolkit では、`@praha/byethrow` の `Result` / `ResultAsync` 型でエラーハンドリングを統一しています。

- 内部関数では例外を握りつぶさず `Result.succeed(value)` / `Result.fail(error)` を返す
- 呼び出し側では `Result.isFailure(result)` で分岐し、エラーをそのまま上位へ伝播する
- ランタイム間のメッセージ境界でも `Result` 形式のまま応答し、UI 側で一貫して扱えるようにする

```typescript
// src/background/ai_input.ts
export async function prepareAiInput(params: {
  target: SummaryTarget;
  missingTextMessage: string;
  includeMissingMeta?: boolean;
}): Promise<AiResult<PreparedAiInput>> {
  const settingsResult = loadAiSettings(storage);
  if (Result.isFailure(settingsResult)) {
    return settingsResult;
  }

  const clippedText = clipInputText(params.target.text);
  if (!clippedText) {
    return Result.fail(params.missingTextMessage);
  }

  return Result.succeed({ settings, clippedText, meta });
}
```

## ストレージ書き込みとクォータフォールバック

`chrome.storage.sync` はデバイス間で共有するユーザー設定に、`chrome.storage.local` は端末固有のデータに使います。認証情報の保存は[セキュリティ規約](#1-api-トークンと認証情報の保護)に従います。

`storageSyncSet`（`src/background/storage.ts`）は保存前に `checkStorageQuota` を実行します。1 キーあたりの容量上限（`QUOTA_BYTES_PER_ITEM` = 8KB）を超えるキーが見つかった場合は、その `storageSyncSet` 呼び出しの `items` 全体を `chrome.storage.local` へ退避し、予約キー `__storage_fallback_keys__` に記録したうえで警告ログと通知を出します。`sync` が上限に達しても保存自体は失敗しませんが、**退避したキーはデバイス間で同期されなくなります**。

退避したキーは `local` の写しが実効値です。読み書きと変更通知は次の経路を通します。

- **読み取り**: popup の `PopupRuntime.storageSyncGet` と、content script・フォーカス維持が使う `src/storage/helpers.ts` の `storageSyncGet` は、`src/storage/sync_fallback.ts` の `storageSyncGetEffective` でマーカーを参照します。マーカーを読めない場合は、古い `sync` の値を返さず失敗します。
- **popup からの保存**: マーカーにあるキーは `storageSyncSet` を使います。上限内に収まれば `sync` へ戻して写しとマーカーを消し、超過したままなら写しを更新します。マーカーにないキーが上限を超えた場合は、従来どおり保存に失敗します。
- **変更通知**: 退避したキーの書き込みは `sync` の `onChanged` に届きません。設定の変更を監視する処理は `addSyncSettingsListener` を使います。通知の値は実効値と一致しないことがあるため、リスナーにはキー名だけを渡し、値が必要な処理は読み直します。
- **マーカーの更新**: マーカーを読んで書き戻す処理は `withFallbackMarkerLock`（Web Locks）で直列化し、popup と Service Worker の更新が互いを上書きしないようにします。このロックは再入できません。
- **開いたままの編集画面**: `sync` の設定を配列ごと保存する画面は、`watchSyncSettings`（`src/popup/utils/watch_sync_settings.ts`）で実効値の変更を読み直します。保存は `createVerifiedMutationRunner` で直前の永続値を読み、画面の配列ではなくその値へ操作を適用します。並び替えは最新の一覧へ順序だけを反映します。テンプレートと検索グループは、編集中に届いた一覧を保留し、編集を閉じるか切り替えるときに反映します。インポートはこれらのロックを取らないため、読み取りと保存の間に届いた取り込みは上書きされる場合があります。

増え続ける配列データを `sync` に置くと、上限到達時に意図せずローカル退避へ切り替わります。サイズが増え続けることが想定されるデータは、設計段階から保存先と件数上限を決めてください。

## ストレージマイグレーション運用

`src/storage/migrations.ts` は、拡張機能のインストール・更新時に `runMigrations()` から順番に実行されます。スキーマバージョン（`schemaVersion`）と実行ログ（`migrationLog`）は `chrome.storage.local` の予約キーで管理しており、マイグレーション実行前には `backupBeforeMigration()` で、全マイグレーションが読む／書くキーのうち認証情報を除いたものだけのスナップショットを `chrome.storage.local` に保存します。`storage.sync` の容量などで `storage.local` へ退避されたキーに備え、`sync` のキーの `local` 側の値と退避マーカー（`__storage_fallback_keys__`）も `localData` に写します。各マイグレーションは対象キーを `localKeys` / `syncKeys` で宣言し、`migrate` の読み込みと同じ定数を使います。API トークンと ChatGPT のセッション情報（`openaiApiToken`、`anthropicApiToken`、`zaiApiToken`、`notionApiToken`、`chatgptCredentials`、`chatgptClientId`、`chatgptClientSubject`、`chatgptHostId`）、および過去のバックアップは、マイグレーションが読むキーに含まれていても写しません。

### Notion フォーム

popup と Options は background の `notionReadForms` で端末のフォームを読み込みます。background はフォーム更新と同じキューでスキーマを検証し、移行が必要な場合は全件を変換してから一度の書き込みで置き換えます。変換や書き込みに失敗した場合は、次の読み込みで元のデータから再試行できます。保存先の表示名は別の要求で取得します。フォームの変更と記事の保存では、通信形式の版とフォームの revision を照合します。

フォームは、列ごとの設定を任意の `fieldSettings` に持ちます（`src/schemas/notion.ts`）。要素は列の ID と、必須（`required`）・非表示（`hidden`）の有無です。並び順は配列の順で表します。設定を付けられるのは、割当済みで、タイトルでも元 URL でもない列だけです。任意のキーの追加なので、スキーマ版は上げず、マイグレーションも追加していません。`fieldSettings` のないフォームでは、どの列も必須でも非表示でもなく、保存先の列順で表示します。並び替えと必須の未入力判定は `src/utils/notion_field_settings.ts` に置き、popup の表示・検証と、background が書き込みの直前に行う検証で同じ関数を使います。必須の列が空のままでは保存できず、非表示にした列はクリップ画面に出さないが値は割当どおりに書き込みます。タイトルと元 URL は常に必須で、先頭に固定します。

Options のフォーム編集画面は、割当済みの列を 1 行ずつ並べ、行ごとのメニューで必須・非表示・値の編集・差し替え・解除を操作します。行の並べ替えや設定の切り替えを `fieldSettings` へ反映する規則は `src/popup/panes/notion/notionFieldRows.ts` にまとめています。select と multi_select の選択肢は、利用者が確認したときに限り `notionCreateOption` で新規作成します（`src/background/notion_options.ts`）。background は保存先の列定義を取得し直し、既存の選択肢をすべて残したうえで新しい名前を足して `PATCH /v1/data_sources/{id}` を送ります。この API は送らなかった選択肢を削除します。作成の要求が同時に走ると、後の更新が先に作った選択肢を消してしまうので、要求は background の 1 本のキューで順に処理します。

select・multi_select・status の列は、割当方式に「保存時に選択する」（`fieldSources` の `source: "at-save"`）を選べます。値は保存時にクリップ画面の入力欄で選び、未選択のまま保存した列は Notion へ送りません（Notion 側の既定に任せます）。許可する値を足しただけなので、スキーマ版は上げず、保存済みのフォームは変換しません。`notionForms` は `chrome.storage.local` だけに置くため、他の端末へ同期されて旧版が新しい値を読む経路はなく、データも消えません。ただし、同じ端末で旧版の拡張へ戻すと、旧版は新しい値を含む `notionForms` の配列全体を拒否し、フォーム一覧を読み込めません（データは残り、新しい版へ戻せば読めます）。固定値（`defaults`）との併用と、`fieldSettings` の非表示との併用は `src/schemas/notion.ts` の検証で拒否し、編集画面でも選べないようにしています。必須との併用はでき、選ぶまで保存できません。

クリップ画面の保存先の隣の歯車は、そのフォームの編集画面を開きます。popup では `options.html#pane-notion?focus=notion-edit-form&form=<フォームの ID>` を別タブで開きます。ハッシュの組み立てと解釈は `src/popup/panes.ts` の `paneHashQuery` と `parsePaneHash` が持ち、ID は `UuidSchema` で検証します。該当するフォームがないときは、一覧を開いて理由を表示します。編集を終えたあとの戻り先は、編集画面へ入った場所で決めます（`src/popup/panes/notion/notionOptionsView.ts`）。一覧とハッシュから入った編集は一覧のそのフォームの行へ戻り、Options のクリップ画面から入った編集は同じフォームのクリップ画面へ戻ります。入った場所は React の状態にだけ持つので、ページを再読み込みすると一覧に戻ります。Options のクリップ画面から編集へ移るときは、対象のタブの ID と URL を覚え、戻るときに `PopupRuntime.getTab` で同じタブが同じ URL のままかを確かめます。確かめられないときは、別のタブを自動では読まず、保存先の表示と「対象を選び直す」「一覧に戻る」だけを出します（`ClipView` の `target-lost`）。覚えたタブは、戻ったクリップ画面で読み込みを再試行するあいだも保持し、利用者が「対象を選び直す」を選んだときだけ解除します。覚えたタブを読み込んでいるあいだも、保存先の表示と「対象を選び直す」「一覧に戻る」だけを出し、歯車は出しません。それ以外の読み込み中は、歯車を押せない状態で出します。編集を挟まない場合も、読み込みがタブを読んだあとで失敗したら（スキーマの取得失敗など）、読んだタブの ID と URL を `load-error` の表示に持たせます。再試行と、その状態から歯車で開いた編集からの復帰は、どちらもそのタブを同じ規則で確かめます。確かめられないときは別のタブを読まず、「対象を選び直す」を出します。権限は追加していません。

入力欄の下の「内容」の行は、`NotionEditor` のフォームの中で保存ボタンのフッターの直前に置き、左の列にラベル、右の列にラジオと状態欄を並べます（`src/popup/panes/notion/NotionClipContent.tsx`）。状態欄には、本文の読み込み中・取得失敗と復旧ボタン・残す注記と、読み込み終えた本文の抜粋を出します。ブロックの件数は出さず、読み込みが終わったことは視覚的に隠した `role="status"` の「本文を読み込みました。」で伝えます。抜粋は表示専用で、読み込んだ本文（`state.blocks`）のうち、空白を除いて文字が残る最初の段落だけから `clipContentExcerpt`（`src/popup/panes/notion/notionClipPlan.ts`）が作ります。段落以外のブロックと、途中で切れたときの注記や追加ブロックは使わず、空白と改行は 1 つの空白にまとめます。ゼロ幅の文字（U+200B〜U+200D、U+2060、U+FEFF）は、`Intl.Segmenter` の書記素のうち空白とゼロ幅の文字だけでできたものから除き、文字に付いた結合文字や、絵文字を ZWJ でつないだ並びは残します。ゼロ幅スペースを並べた段落が、600 書記素に達しても 3 行を超えず、「…」が出ないことを防ぐためです。そのあと 600 書記素（結合文字や ZWJ でつないだ絵文字、国旗を割らない単位）で切ります。切ったことを示す記号は足さず、「…」は 3 行に収まらないときの CSS の line-clamp だけが描きます。保存する `blocks` は抜粋から作らないので、抜粋の有無で送る内容は変わりません。「リンクのみ」のあいだは本文を読まないので、抜粋も出しません。本文を読み込んでいるあいだと、取得に失敗しているあいだは、保存ボタンとラジオグループの `aria-describedby` に、理由の要素（読み込み中の表示か失敗メッセージ）の ID だけを足します。ボタン名を含む状態欄全体は参照しません。状態欄とそのリンクを出すのは、その回の「内容」が「Web ページ」のときだけです。フォームの既定が「Web ページ」でも、その回だけ「リンクのみ」にすると、状態欄と編集リンクは消えます。状態欄には、同じ編集画面へ移るリンクを出します。位置は、通常は状態欄の先頭（ラジオの直下）で、本文の取得に失敗しているあいだだけ、エラー文と復旧ボタンが先に見えるよう、それらの下に移します。移り方と戻り方は歯車と同じです。フォームの「内容」が `webpage-content` のときは「本文の設定を編集」と表示し、編集画面の「本文」の区画まで送ります。`bookmark` のフォームをその回だけ「Web ページ」に切り替えたときは「フォームを編集」と表示し、区画は指定しません。フォームの「内容」が `bookmark` のあいだは、編集画面の「本文」の設定を操作できないためです。区画の指定は、popup ではハッシュの `section=content` で渡し、Options のクリップ画面からは編集画面の表示状態（`EditingView` の `section`）で渡します。`parsePaneHash` は、フォームの ID が有効で、区画名が既知のときだけ区画を受け付けます。編集画面は、区画の指定があると、見出しの代わりに「本文」の区画へフォーカスを移し、その区画を表示領域の先頭へスクロールします（`src/popup/panes/notion/useNotionEditorArrival.ts`）。保存先の列定義を読み終えると、区画の上に「フィールド」の一覧が入って位置がずれるので、読み終えた時点でもう一度スクロールします。それまでに利用者がフォーカスを別の場所へ移していたら、スクロールし直しません。

ページ本文の抽出と Notion のブロック列への変換は、2 つの関数に分けています。`captureNotionArticleBody`（`src/popup/notion_article_body.ts`）は対象タブへ注入する関数で、本文の候補要素を選び、その中身をタグと文字列の木として返します。注入では関数の本体だけがページへ渡るので、この関数はモジュール直下の定数や関数を参照できません。`readNotionArticleBlocks`（`src/popup/notion_article_blocks.ts`）は popup 側の純粋関数で、受け取った木を検証してブロック列へ変換し、Notion API の形式制約に合わせます。popup からは `PopupRuntime.readNotionArticleContent` で呼びます。ブロックの形は `src/schemas/notion_blocks.ts` が定めます。本文の候補は `itemprop="articleBody"`、`article`、`main`（`role="main"` を含む）の順に探し、同じ種類の中では文字数が最も多い要素を使います。どれも使えないページでは、段落の文字数で親要素へ加点し、最も高い要素を使います。候補の文字数が 200 文字に満たないページは本文なしとして返します。nav・aside・footer、フォームとボタン、script・style、iframe・svg・動画・音声、`hidden`・`aria-hidden="true"`・非表示のスタイルが付いた要素は読まず、Shadow DOM と iframe の中身は対象外です。返す量は 5,000 ノード、200,000 文字、深さ 40 段まで（候補を探す調査は 100,000 ノード、2,000,000 文字まで）で、超えた分は読まず、途中で切れたことを結果に含めます。pre の中の `br` は改行として残します。見出し（h1〜h3）、段落、箇条書きと番号付きリスト（入れ子を含む）、引用、コードブロック、区切り線、画像を変換し、太字・斜体・取り消し線・インラインコード・http(s) で 2,000 文字以内のリンクを残します（それ以外はリンクを外して文字を残します）。画像は表紙と同じ規則（公開ホストの HTTPS、2,000 文字以内）を通った URL だけを image ブロックにし、一辺が 40px 未満の画像は読みません。段落の途中の画像はその位置で段落を分け、figure の figcaption は画像のキャプションにします。変換できない要素で全体は失敗させず、表は行ごとの段落（セルは `|` で連結）、h4〜h6 は heading_3、そのほかは枠を外して中の文字を段落にし、ルビの読み・規則を通らない画像・動画や埋め込みは落とします。rich text は 1 要素 2,000 文字・1 ブロック 100 要素で分け、入れ子は 2 段までとし、子ブロックが 100 件を超えた分は親の後ろへ並べます。コードの言語は Notion が受け付ける名前へ寄せ、当てはまらなければ plain text にします。結果はブロックの配列と途中で切れたかどうかで、失敗はページが変わった・読めない・本文なしの 3 種を区別します。

フォームは、「内容」を `clipAction`（`bookmark` または `webpage-content`）に、本文の先頭に置く画像とブロックの設定を任意の `content`（`imageSource`、`blocks`）に持ちます（`src/schemas/notion.ts`）。「リンクのみ」でも「Web ページ」でも、プロパティと指定した表紙を保存します。本文（先頭の画像と追加ブロックを含む）を保存するのは「Web ページ」だけです。`content` のないフォームは画像もブロックもないものとして扱い、`clipAction` が `bookmark` のあいだも `content` は保持します。かつての `content.pageContent` は廃止し、フォームのスキーマ版を 2 に上げました。版 1 のフォームは `MigratingNotionFormsSchema` が読み込み時に変換し、本文を保存しなかったフォーム（`pageContent` が `false`）は「リンクのみ」に読み替えます（画像とブロックの設定は残します）。`pageContent` が `true` または未設定のフォームは「内容」を変えず、キーだけを外します。フォーム編集画面は、上から「フォーム設定」（保存先、既存ページを検出）、「フィールド」、「内容」、「本文」の順に並べます（クリップ画面の並びに合わせ、関連する「内容」と「本文」を隣り合わせにします）。フォーム編集画面は、新規フォームに限り、「内容」を「Web ページ」、本文の先頭に置く画像と表紙（`coverSource`）を「メイン画像」、「既存ページを検出」をオン（URL 列がないあいだは実効オフ）で始め、保存先の列に status と multi_select があれば、値の取得元を決めない行（表示は「未選択」）として並べます。この推奨行は編集画面の表示だけで、フォームの割当（`fieldSources`、`fieldSettings`）には入れません。利用者が行の取得元・値・必須・非表示を変えたとき、またはその行をドラッグして並べ替えたときに、その行だけが割当に入ります。隣り合う 2 行を入れ替えたときも、ドラッグした行だけが入り、位置がずれただけの行は入りません。新規フォームで割当に入った行は、列の型が変わっても、新しい型の割当（取得元は「未選択」）として保存します。既存のフォームでは、型が変わった割当を見直しの案内に出し、保存しません。保存済みのフォームには適用せず、`coverSource` のないフォームも含めて保存された値をそのまま表示します。保存先を切り替えたとき、保存済みのフォームは表紙を「なし」に戻しますが、新規フォームは利用者が選んだ表紙を保ちます（`src/popup/panes/notion/notionFormContentSettings.ts` の `initialFormSettings`、`notionFieldRows.ts` の `unassignedRecommendedSources`、`useNotionFormEditor.ts` の `changeDestination`）。popup は、その回の Clip Action を画面の状態として持ち（`src/popup/panes/notion/useNotionClipContent.ts`）、入力欄の下の「内容」（表示名は「リンクのみ」「Web ページ」）で切り替えられます。切り替えはフォームへ書き戻さず、クリップ画面を開き直すとフォームの値に戻ります。クリップ画面のタイトルは、取得元の値、フォームの初期値、ページの URL（クエリ、フラグメント、ユーザー情報を除き、`origin` と `pathname` だけにしたもの）の順に使い、どれも取れないときだけ空にして手入力を求めます（`readTitle`、`src/popup/panes/notion/notionClipInput.ts`）。タイトルの割当先の列 ID が現在のタイトル列と一致しないときは、URL が取れてもタイトルは空のままで、列の見直しを求めます。本文を読むのは、その回の Clip Action が `webpage-content` のときだけです。読んだ本文は popup の状態に留まり、Notion へ送るのは「保存」を押したときだけです。`planNotionClipContent`（`src/popup/panes/notion/notionClipPlan.ts`）が、先頭の画像（フォームの `imageSource` の URL が表紙と同じ規則を通ったときだけ）、本文のブロック列、途中で切れたときの斜体の注記段落をまとめて `blocks` に組み立てます。本文が取れないあいだは `blocked` になり、保存できません。画面は `src/popup/panes/notion/NotionClipContent.tsx` が描画します。

`content` は、利用者が追加したブロックを任意の `blocks` に持ちます（1 フォームに 20 件まで）。種類はテキスト（`paragraph`）、画像（`image`）、区切り線（`divider`）、リンク（`bookmark`）の 4 つで、各要素が値の設定と、ページ本文の前後どちらに入れるか（`position`）を持ちます。`planNotionClipContent` は、先頭の画像、`before` のブロック、本文、途中で切れたときの注記、`after` のブロックの順に組み立てます。画像の取得元は画像ソース 3 種か固定の URL、リンクの取得元はその回の元ページの URL か固定の URL です。画像の URL が取れない、または表紙と同じ規則を通らないブロックは省き、省いた件数を `blocksOmitted` で返します。フォーム編集画面の一覧は `src/popup/panes/notion/NotionFormContentBlocks.tsx` が描画し、並べ替えと位置の対応、保存前の検証、要約は `src/popup/panes/notion/notionFormBlocks.ts` の純粋関数が担います。`NotionBlocksSchema` は bookmark ブロックを受け付けるので、background は追加のブロックを本文と同じ経路で検証して送ります。テキストのブロックは空白以外を 1 文字以上含む 2,000 文字以内で、改行はそのまま保存し、装飾は付けません。画像の固定値は公開 HTTPS の URL、リンクの固定値は HTTP(S) の URL で、リンクの「ページ URL」はその回の元ページの URL（クリップ画面で直した場合は直した後の値）を使います。追加ブロックは「Web ページ」のときだけ入ります。

`notionCreatePage` の要求は任意の `blocks` を持ち、background は実行時にフォームの `clipAction` を見ず、`blocks` の有無だけで本文の追加を決めます。`blocks` は background の入口で `NotionBlocksSchema` により検証します。background はまずページを作成し（プロパティと表紙。従来と同じ要求）、成功したあと `appendNotionContent`（`src/background/notion_content.ts`）が `PATCH /v1/blocks/{ページID}/children` で子ブロックを追加します。1 回の要求の上限（最上位 100 件、入れ子を含めて 1,000 ブロック、500KB）に合わせて順序どおりに分け、1 件ずつ順に送ります。単独で上限を超えるブロックがあれば、そこまでを書いて打ち切り、`validation` のエラーを返します。応答は任意の `content: { saved, total, error? }` を持ち、件数は最上位のブロックで数えます。追加に失敗しても作成済みのページは残り、`content.error` に失敗を載せて成功として返します。通信断と 5xx（529 を除く）は、書けたか分からないので `unknown-outcome` にします。どの失敗でも自動では再送せず、ページも作り直しません。本文の追加で起きたエラーは、Notion のエラーメッセージ本文を保持しません。本文の断片が混ざりうるためです。

フォームの `detectExistingPages` がオンで、元ページの URL を入れる列（`urlPropertyId`）があるとき、`createNotionPage`（`src/background/notion_page.ts`）は、入力の検証を終えたあと、ページを作成する前に `findNotionPagesByUrl`（`src/background/notion_existing_pages.ts`）で保存先を照会します。照会は `POST /v1/data_sources/{id}/query` に、その列の `url` が送る URL と `equals` になる条件を付けて送ります。Notion の `equals` が大文字と小文字を区別するかは公式文書に記載がないため、background は返ってきたページのその列の値を、送る URL と文字列として比べ直し、完全に一致したページだけを残します。URL は正規化しません。一致が 1 件以上あれば、ページを作成せず、`existing`（先頭 5 件のページ ID・タイトル・URL）と、ほかにも一致があるかを示す `more` を成功として返します。0 件なら作成へ進みます。

照会できなかったときは、ページを作成せず、エラーに `step: "existing-pages"` を付けて返します。通信断、Notion のエラー応答、形式が読めない応答のほか、返ってきたページに比べる列がない場合と、完全一致が 0 件のまま続きの結果がある場合も、一致の有無を判断できないので照会の失敗として扱います。作成の要求を送る前に止めるので、`unknown-outcome` にはなりません。popup はこの印を見て、既存ページを確認できなかったため保存していないことを表示します。

照会と作成を background の 1 回の要求にまとめているのは、照会のあとで popup が閉じても、一致がなければ保存まで進めるためです。一致したときの表示は `src/popup/panes/notion/NotionExistingPages.tsx` が描画します。照会から作成までのあいだに別の経路で同じ URL のページが作られた場合は検出できません。同じ URL のページを作りたいときは、フォーム設定で「既存ページを検出」をオフにします（重複を承知で作成する要求はありません）。

既存ページの上書きは `notionOverwritePage`（`overwriteNotionPage`、`src/background/notion_page.ts`）が受け持ちます。要求は `notionCreatePage` の入力に、対象の `pageId` を足したものです。`blocks` は持たず、拡張ページ専用で、`NotionRequestSchema` の `strictObject` と `version` を handler の前で検証します。background は検証のあと、同じ照会（`findNotionPageByUrl`、`src/background/notion_existing_pages.ts`）を `next_cursor` もたどって最大 5 回再実行し、`pageId` が結果に含まれるときだけ、`PATCH /v1/pages/{pageId}` を 1 回送ります。送るのはプロパティと表紙だけで、本文には触れません。元ページの URL を入れる列と、フォームの固定値（タイトルを含む）と同じ値の列は送らず、タグ（multi_select）は配列ごと置き換えます。応答の `parent.data_source_id` は作成と同じ検証で照合します。対象がない（再検出に含まれない、404）ときは `page-not-found`、403 は `update-forbidden`、通信断と 5xx は `unknown-outcome` を返し、自動では再送しません。ただし 529 だけは `overloaded`（混雑の案内）を返します。popup は重複検出の画面の「上書きする」から、先頭 1 件の `pageId` を付けて呼びます（`useNotionClip.ts` の `overwrite`）。送る列がなく表紙もないときは `PATCH` を送らず、再検出で見つけたページの ID と URL を成功として返します。`PATCH` の 409 は `conflict`、429 は `rate-limited`、400 は `validation`、401 は `unauthorized` です。成功したときだけ `notionLastFormId` と `notionSiteForms` を作成と同じ規則で記録します。過去の設計記録は [Notion クリップの設計記録](superpowers/specs/2026-11-29-notion-clip-design.md)の「既存ページの上書き」を参照してください。

最後に使ったフォームは、`chrome.storage.local` の `notionLastFormId` にフォームの ID だけを記録します。`notionForms` とは別のキーなので、フォームの移行や revision には関与しません。popup が保存先の一覧でフォームを選んだときと、background が記事の保存に成功したときに書き込みます。任意のキーの追加だけなので、マイグレーションは追加していません。読み込み時に UUID として検証し、不正な値や削除済みのフォームを指す値は記録なしとして扱います。

そのサイトで前回使ったフォームは、`chrome.storage.local` の `notionSiteForms` に `{ host, formId, usedAt }` の配列として記録します。`host` はクリップ元のタブの URL の `new URL(url).hostname`（小文字）で、http と https 以外のページは記録しません。保存する値は、ラベルを `.` でつないだ小文字のホスト名だけを受け付けます（`NotionSiteHostSchema`）。スキーム・パス・クエリ・ユーザー情報・ポート・IPv6 リテラル・空文字は不正で、保存済みの値に含まれていれば配列全体を記録なしとして扱い、書き込みの前にも同じ検証をして、通らなければ書きません。IPv4 のホストは受け付けます。IPv6 リテラルのホスト（`http://[::1]:8080/page` など）のページは、保存はできますが、サイトの記録は残しません。末尾にドットのあるホスト名（`example.com.`）は、末尾のドットを除いた `example.com` で記録します。IPv6 リテラルのページに記録が残らないのは既知の制約で、そのページではチップの並びにサイトの記録が使われないだけです。サブドメインはまとめません（eTLD+1 の判定に Public Suffix List が要るため採りません）。件数の上限は `NOTION_SITE_FORMS_LIMIT`（50）で、同じ host は 1 件に集約して `usedAt` を更新し、超えたら、記録した順で最も古いものから捨てます（先頭が最新で、`usedAt` の大小では並べ替えません。端末の時計が戻っても、新しい記録が捨てられないようにするためです）。popup の書き込みはなく、background が `notionCreatePage` または `notionOverwritePage` で保存・上書きに成功したときだけ書き込みます。本文（`blocks`）を追記するときは、その追記が成功してから書き、本文の追記が失敗したとき、結果が不明のときは書きません（`notionLastFormId` はページの作成の直後に書くので、こちらだけ追記の結果を待ちます）。既存ページの検出で保存せずに返した場合、保存の失敗、結果が不明な場合も書きません。書き込みに失敗しても保存結果は成功のまま返し、警告ログには固定の文言と例外の名前だけを出し、例外のメッセージ、ホスト名、URL は含めません。書き込みは background 内で順に実行します。キーに使う URL は、利用者が編集できる URL 列の値（`url`）ではなく、popup と Options のクリップ画面が保存の要求に任意の `sourceUrl` として添える、クリップ元のタブの URL です（どの画面から保存しても、実際に保存したページのホストで記録します）（`NotionWebUrlSchema` で検証します）。任意のキーの追加だけなので、通信形式の版は上げず、マイグレーションも追加していません。読み込み時は `NotionSiteFormsSchema` で検証し、不正な値は記録なしとして扱い、削除済みのフォームや選択できない保存先を指す記録は読む側で無視します。`notionForms` から削除したフォームの記録を消す処理はなく、次に使うか、上限で押し出されるまで残ります。この記録は閲覧に由来する端末ごとのデータなので、`sync` には置きません。マイグレーション前のバックアップ（`backupBeforeMigration`）はマイグレーションが触るキーだけを写すため、この記録はバックアップに含まれません。

popup の「Notion 保存」ペインは、起動後に一度だけ直行表示を判定します（`src/popup/panes/notion/notionDirectClip.ts`）。`notionLastFormId` のフォームを候補にし、なければフォームが 1 件のときに限りそのフォームを候補にします。サイトの記録（`notionSiteForms`）は、この判定には使いません。候補の保存先を解決でき、ほかのフォームと区別できるときだけクリップ画面を開き、それ以外は保存先の一覧を表示します。このとき解決するのは、候補と、候補と保存先か設定の要約が同じフォームの保存先だけです。残りは一覧を開いたときに解決します。`notionResolveDestinations` は、認証エラー・利用上限・過負荷・通信失敗のいずれかが起きた場合、保存先を省かずに失敗を返します。共有を外された保存先（403・404）だけは従来どおり結果から省きます。

サイトの記録を直行の判定に使わないのは、候補を複数持つと、候補の解決の失敗・省略・応答なし、読み込み中のタブ遷移ごとに「次の候補へ進む」「判定をやり直す」規則が要り、その境界を保てなかったためです（Issue #386 の「ドメインの記憶 → 最後に使ったフォーム → 1 件ならそれ」のうち、直行への適用は見送りました）。記録は、チップの並びにだけ使います。

クリップ画面（ポップアップの直行表示）の最上部には、保存先のチップを並べます（`src/popup/panes/notion/NotionDestinationChips.tsx`、並びと表示名は `notionChipForms.ts`、取得は `useNotionChips.ts`）。対象はフォームで、表示名は保存先の名前です。並びは、そのサイトで前回使ったフォーム、最後に使ったフォーム、フォームの一覧の並びの順で、重複を除いて 3 件（`NOTION_DESTINATION_CHIP_LIMIT`）までです。そのサイトは、クリップ画面が読み込んだ対象タブの URL（URL がない画面では記録なしの並びに戻します）（保存の要求に添える `sourceUrl` と同じ値）のホストで決めます。画面が開くまでは記録なしの並びで出し、開いたら並べ替えます。タブをチップのために読み直すことはありません。使用回数は記録せず、「よく使う」は一覧の並びで表します。解決できない保存先のフォームと、ほかのフォームと区別できないフォームは出しません。出せないフォームが枠を使わないように、選べるフォームだけを数えてから 3 件に絞ります（取得する候補は最大 8 件、`NOTION_DESTINATION_CHIP_CANDIDATE_LIMIT`）。先頭の 8 件のうち選べるフォームが 3 件に満たないときは、9 件目以降のフォームからは補充しません（既知の制約。「その他」の一覧からは選べます）。開いているフォームの保存先に名前がないときは、チップの行ごと出さず、見出しと「切り替え」を見せます。フォームが 1 件以下のときは、チップの行ごと出しません。2 件以上あるときは、末尾に「その他」を常に置き、押すと従来の保存先の選択画面（フォームの一覧）へ移ります。「その他」から選んだフォームがチップにないときは、チップが 3 件を超えないように、末尾のチップと入れ替えて選択中のチップにします。削除されたフォームのチップは出しません。

チップの名前に要る保存先は、直行で開いたフォームの読み込みが終わってから、1 回の要求にまとめて取得します。この要求は直行の開始を待たせず、失敗しても応答がなくても、その保存先のチップが出ないだけです。保存先の一覧を開いているあいだは、チップ用の要求を送りません。チップ用の要求には、`notionResolveDestinations` と、同じ保存先を使うフォームを見分けるための `notionGetDatabaseSchema` の任意の `background: true`（通信形式の版は上げません）を付け、要求のレーンでは前景の要求の次に回します。開いたフォームの保存前の GET や「その他」の一覧は、順番を待っているチップ用の要求より先に送られます。ただし、送信を始めた 1 件は途中で止められないので、その応答かタイムアウト（25 秒）まで待つことがあります（既知の制約）。Options と、`direct` を付けない popup では、チップ用の取得もスキーマの要求も送りません。直行や一覧の要求（フォーム全体、または候補と要約が同じフォーム）が含む保存先は、その要求の答えだけを使います。そのため、一覧が省いた保存先は、チップ用の取得で答えが残っていてもチップに戻りません。チップ用の答えは、接続（トークン）ごとに分けて持ち、別のトークンへの遅れた答えは捨てます。一覧や再解決が省いた保存先は、その接続では省かれたものとして覚え、再取得を待つあいだや別のチップへ切り替えるあいだも、チップ用の答えがあってもチップに戻しません。

見た目が同じになるチップは、見えている文字列で区別します。同じ名前で保存先が違うフォームには、親の名前か元の名前を添えます。同じ保存先を使うフォームには、「内容」とフィールド数を添えます。それでも同じになるときは、「内容」（リンクのみ、Web ページなど）を足し、さらに固定値などの設定の要約で区別します。先頭の 14 文字が同じ長い名前は、名前の末尾 8 文字を縮まない部分（`keep`）に分けて表示するので、省略されても末尾の違いが見えます。名前の途中だけが違う長い名前や、全角 20 文字ほどの列名と既定値だけが違う同名のフォームは、見える文字列が省略されると区別できません。この場合は `aria-label`、`title`、「その他」の一覧で区別します（既知の制約）。同じ保存先を使い、「保存時に選択する」の列の有無だけが違うフォームも、見える文字列では区別できません。`aria-label`、`title`、「その他」の一覧では、「保存時に選択 N 件」の要約で区別できます（同じ範囲の既知の制約）。`aria-label` は見えている文字列で始め、同じ部分を 2 回入れず、件数が 0 の要約は入れません。`title` は、見えている文字列が名前の全体ではないとき（区別のために文字を足したとき、名前を分けたとき、測って省略されているとき）に限って、完全な名前にします。

チップを押すと、一覧からフォームを選んだときと同じ経路（`loadSelection` と `notionLastFormId` の記録）で切り替え、未保存の入力があれば一覧へ戻るときと同じ確認を出します。切り替えると画面の入力は作り直すので、編集中のタイトルなどは破棄されます。保存中は押せません。切り替えて読み込み中のあいだは、直前の本文と、「内容」の選択、「フォームを編集」、保存ボタンを同じ `aria-busy` と `inert` の中に残し、切り替え中の操作を次のフォームへ持ち越しません。カードの最小の高さは切り替えの時点の値に保ちます。読み込みが 150ms（`--motion-delay-status`）を超えたときだけ本文を薄くし、読み込みが終わると 120ms（`--motion-duration-fast`、ease-out）で戻します。速く終わる切り替えでは、見た目が変わりません。読み込み中に別のチップを押しても、残している直前の本文は消えません。「読み込み中」の文言は、`inert` の外に置いた視覚的に隠した `role="status"` で読み上げます。チップは単一選択の押下ボタンのグループで、選択中のチップを `aria-pressed` で示します。Tab で入るチップは、フォーカス中のチップ、なければ選択中のチップ、なければ先頭のチップです（一覧から戻ったあとも選択中のチップに入ります）。チップを出しているあいだは、保存先名と詳細を視覚的に隠し（読み上げのために残します）、「切り替え」のボタンも出しません。歯車（このフォームを編集）はチップとは別の要素で、1 行目の右端に置き、高さはチップと同じ `--notion-chip-height` にそろえます。「その他」の一覧からフォームを選んだあとのフォーカスは、隠れた見出しではなく、選択中のチップに移します。チップを出さないときは、従来どおり見出しへ移します。

Notion API への要求は `requestNotion`（`src/background/notion_http.ts`）に集め、接続（トークン）ごとに 1 件ずつ順に送ります（`src/background/notion_request_lane.ts`）。送信を始める間隔は 400ms 以上あけます。429 または 529 が返ると、再開できる時刻を `chrome.storage.session` の `notionRatePause:<トークンのハッシュ>` に記録し、Service Worker が再起動してもその時刻までは送りません。再開までの待ち時間は、`Retry-After` と指数バックオフ（1 秒、2 秒）の長いほうに 0〜250ms のゆらぎを足した値です。自動で送り直すのは読み取り（GET、`POST /v1/search`、`POST /v1/data_sources/{id}/query`）だけで、初回を含めて 3 回までです。自動で待つ時間は接続ごとに数え、制限が続いているあいだの合計で 8 秒までです。順番を待っているほかの要求の待ちも、同じ合計に数えます。合計が 8 秒を超える待ちが要る要求は送らずに、再開できる時刻を付けた利用上限または過負荷のエラーを返します。合計は、その接続の要求が 1 件成功（2xx）すると 0 に戻ります。Service Worker の再起動をまたいでは引き継がず、0 から数え直します。書き込み（ページ作成、本文の追加、選択肢の追加）は自動では送り直しません。待ちが長くて送らなかった書き込みは Notion に届いていないので、`unknown-outcome` にはなりません。同じ内容の読み取りが実行中なら、新しく送らずにその結果を共有します。429 の `additional_data.rate_limit_reason` はエラーの `rateLimitReason` とデバッグログに残します。値が `public_api_request_blocked` のときは待っても回復しないため、送り直さず、画面にも再試行のボタンを出しません。

要求には前景と背景の 2 つの優先度があります。前景は利用者が画面で結果を待っている要求、背景は誰も待っていない継続処理の要求です。レーンは、前の要求の応答が返り、制限中の待ちと送信間隔の待ちが終わった時点で、次に送る 1 件を選びます。待っている前景の要求があれば最も古いものを、なければ背景の最も古いものを選びます。背景が何件待っていても、後から来た前景の要求は、実行中の 1 件の次に送られます。前景がなくなると、背景の送信を再開します。優先度で変わるのは送る順番だけです。送信間隔、制限中の待ち、送り直しの規則は、どちらの優先度でも同じです。`requestNotion` は前景で送ります。背景で送るには `requestNotionAs` に `"background"` を渡します。背景で送っているのは、候補一覧の 1 段階目より後の要求（後述）と、クリップ画面のチップ用の要求（`notionResolveDestinations` と `notionGetDatabaseSchema` の `background: true`）です。`notionGetDatabaseSchema` で `includeDatabaseUrl` を付けたときのデータベースの読み取りも、同じ優先度で送ります。背景で実行中の読み取りと同じ内容を前景が要求したときは、新しく送らず、その読み取りを前景に切り替えて結果を共有します。

検索語つきの保存先検索（`notionListDatabases` の `query`）は、検索語が変わると古い検索を破棄します。破棄の単位は、`notion_cached_reads.ts` が保持している 1 回の検索で、検索ごとに `AbortController` を持ち、`discoverNotionDatabases` が出す要求（先頭ページ、次ページ、データベースと親ページの読み取り）すべてにその `signal` を付けます。新しい検索語が来ると、未確定の検索語つき検索をすべて abort します（後述の、保持せずに検索し直したものを含みます）。レーンは、すべての待ち手が abort された要求を、送る番が来る前に待ち行列から外し、`superseded` のエラーで返します。外した要求は送信間隔を消費せず、待ち行列に残るのが外した要求だけのときは、制限中の待ちも発生させません。すでに送信を始めた要求は中断せず、応答も制限中の記録も従来どおり処理します。abort 済みの `signal` で来た要求は、レーンに入れずに `superseded` を返します。同じ内容の読み取りの共有中は、待っている全員が abort 済みの `signal` を持つときだけ破棄します。`signal` のない要求（前景の `requestNotion` など）や、まだ abort されていない検索が 1 つでも待っていれば、その読み取りは送ります。レート制限の規則（送信間隔、制限中の待ち、送り直し、前景を先に送る順番）は変わりません。待っている要求がすべて外れた場合、その待ちは自動で待つ時間の合計に数えません。検索語なしの一覧とプレビューは対象外です。保持していない検索語の `settle: true` が届いたときは、保持している検索を置き換えません。保持している別の検索語の検索が未確定なら、検索をやり直さずに `superseded` を返します。確定済みなら、届いた検索語を保持せずに検索し直して返します。`superseded` のエラーは保存しません。送信済みの先頭ページの応答から得たプロパティ定義は、検索が破棄されても従来どおり記録します。popup は、検索語が変わったあとに届いた古い検索語の応答を画面へ反映しません。

保存先の名前、選択候補の一覧、プロパティ定義は、最後に取得できた結果を `chrome.storage.local` の `notionDestinationCache` に保存します。記録の読み書きは `src/background/notion_cache.ts`、記録を使った読み取りは `src/background/notion_cached_reads.ts`、形式の検証は `src/schemas/notion_cache.ts` が担います。`notionForms` とは別の、捨ててよいキーなので、フォームのスキーマ版は上げず、マイグレーションも追加していません。形式が読めない値は、記録なしとして扱います。選択肢（select・multi_select・status）は、Notion の色（`color`）を任意の項目として持ちます（`OptionSchema`、`src/schemas/notion-shared.ts`）。色が付く前に保存した記録は、`color` のないまま読めて、`default` と同じ中立色で表示します。未知の色名は `default` に読み替えます。プロパティ定義は 5 分を過ぎると取り直すので、色のない記録は、有効期限内（更新直後の 5 分以内など）なら取り直さずにそのまま使い、そのあいだは中立色で表示します。期限を過ぎると取り直して色が付き、Notion に届かず期限切れの記録を使うあいだだけ、最長 24 時間色のない記録が残ります。色が付いた記録への置き換えに専用の処理は持ちません。

キーは 1 つで、トークンから作ったハッシュを接続の印として中に持たせます。トークン自体は保存しません。保存先ごとの名前とプロパティ定義は `<databaseId>/<dataSourceId>` で引きます。別の接続の印が付いた記録は読みません。`notionApiToken` が変わるか削除されると、background が `chrome.storage.onChanged` を受けて記録を消します。書き込みは 1 件ずつ順に行い、書き込む直前に現在のトークンを読み直して、要求を送ったときのトークンと違えば書き込みません。接続を切り替える前に送った要求の応答を、切り替え後の記録に混ぜないためです。

記録が新しいあいだは、Notion に送らずに記録で答えます。新しいとみなす時間は、名前と候補一覧が 1 時間、プロパティ定義が 5 分です。popup が再取得を求めたときは要求に `refresh: true` を付け、background は記録を使わずに取得し直します。取得から 24 時間を過ぎた記録は使いません。次に記録を書き換えるときに消します。

新しくない記録で答えるのは、要求に `allowStale: true` があり、取得が利用上限・過負荷・通信失敗のいずれかで失敗したときだけです。`allowStale` を付けるのは、設定画面のフォーム一覧、フォームの編集画面、保存先の選択です。このとき background は応答に取得時刻を付けます。保存先には `fetchedAt` を、候補一覧とプロパティ定義には失敗の理由も入れた `stale` を付けます。popup はその時刻を「Notion から最新の情報を取得できないため、（時刻）に取得した情報を表示しています。」と表示します（`src/popup/panes/notion/NotionStaleNotice.tsx`）。クリップ画面は `allowStale` を付けないので、同じ失敗はそのままエラーになります。ページ作成と選択肢の追加は記録を使わず、送る直前に最新のプロパティ定義を取得して検証します。

記録は次の場合に捨てます。これらの失敗のあとは、古い記録で答えません。

- 401 が返ったときは、その接続の記録をすべて捨てます。
- 保存先への要求が 403 か 404 で失敗したとき、または保存先がゴミ箱に入っていたときは、その保存先の名前・プロパティ定義・候補を捨てます。名前の解決で結果から省かれた保存先も同じです。同じ要求のほかの保存先が利用上限などで取得できなかったときも、403 か 404 が返った保存先は先に記録を捨て、結果から省きます。残りの保存先には前回の記録で答えます。

保存先ピッカーは、開いたときに `notionListDatabases` に `preview: true` を付け、先頭20件のデータソースを検索します。検索結果だけで名前を区別できるときはそのページの候補をすべて返し、補完が必要なときは先頭5件とそのデータベースに属するソースに絞ります。名前があり、同じデータベースにほかのソースが見つからない候補は検索結果から表示します。名前がない場合や同じデータベースに複数のソースがある場合は、データベースを取得して表示名を組み立てます。同名の候補は親ページ名で区別し、区別がつかない候補は一覧から省きます。先頭ページの検索は前景の優先度で送り、名前の補完や次ページの取得は背景の優先度で送ります。先に表示できる候補があれば `resolving: true` で返し、popup は `settle: true` でそのページの残りを受け取ります。

未表示の候補や次のページがあるときは「すべての保存先を表示」を出します。押すと、同じ接続の新しいプレビューが Service Worker に残っていれば、読み取り済みの先頭ページを使い、次のページがあればそのカーソルから検索を続けます。先頭ページで得たデータベース情報も引き継ぎ、追加の候補と合わせて同名判定をやり直します。Service Worker の再起動、期限切れ、保存先の無効化などで続きが使えないときは、全件検索を先頭20件から始めます。いずれも次ページ以降は100件ずつ取得します。プレビューと最後に取得できた全件の一覧は区別して保存し、新しい間はピッカーを開き直しても Notion に問い合わせません。

検索の先頭ページに列定義が含まれていれば、個別取得と同じ条件で検証し、接続ごとに直近1ページ分を5分間再利用します。保存先を選んだときに有効な列定義がなければ、そのデータソースに問い合わせます。クリップ画面の開始時に必要な Notion の情報は保存先の名前と列定義です。保存結果が不明なときの確認リンクには、保存先の名前と一緒に取得した URL を使います。

保存先の検索欄に検索語があるとき、popup は候補一覧の要求とは別に、検索語（`query`）を付けた `notionListDatabases` を送ります（`src/popup/panes/notion/useDestinationQuerySearch.ts`）。送るのは入力が 300ms 止まってから 1 回だけです。検索語は 1 文字から送ります。空白だけの検索語と 100 文字を超える検索語は送りません。background は検索語を `POST /v1/search` の `query` に渡し、Notion がデータソースのタイトルで絞り込んだ結果を受け取ります。対象をデータソースに限る `filter` を使い、先頭20件、次ページ以降は100件ずつ検索します。検索語を付けた場合は全ページを自動で取得します。popup は 1 段階目の候補を表示してから、同じ検索語に `settle: true` を付けて送り直します。検索語とその候補一覧はストレージへ保存しません。background は進行中の検索を、候補一覧の取得とは別に 1 件だけ Service Worker のメモリに持ちます。別の検索語の要求が来ると、持っている検索をその検索語のものに置き換えます。置き換えられた検索は破棄されます（すでに送信を始めた要求は中断しません）。

popup は候補一覧と検索結果を `<databaseId>/<dataSourceId>` で 1 つにまとめ、ラベルと詳細に検索語が含まれる候補だけを表示します。検索結果だけにせず候補一覧も合わせるのは、Notion の検索が照合するのがデータソースのタイトルだけで、データベース名や親ページ名では見つからないためです。並びは候補一覧の順のままで、検索結果にしかない候補を後ろに足します。同じ保存先が両方にあるときは、検索結果の名前を表示します。検索語を変えたあとに届いた前の検索語の応答は使いません。前の検索語の検索は、`settle: true` の送り直しもしません。新しい検索語の結果が届くまでは、直前の検索結果を残して現在の検索語で絞り込みます。検索が終わるまでは「保存先を検索しています…」を表示し、「検索に一致する保存先がありません。」は表示しません。検索が失敗したか途中で打ち切られたときは、候補一覧の中の一致を表示したまま「一部の保存先を取得できませんでした。再取得してください。」を表示します。「再取得」を押すと、候補一覧の再取得に加えて、現在の検索語の検索もやり直します。

候補一覧は、検索が最後まで完了したときだけ書き換えます。途中で打ち切られた結果や失敗では、前回の一覧を残します。親ページ名を取得できなかった保存先の名前は記録しません。選択肢の追加に成功したときは、返ってきたプロパティ定義で記録を更新します。

ショートカット（`manifest.json` の `commands` にある `notion-clip`）は、background の `launchNotionClip`（`src/background/notion_clip_launch.ts`）を呼びます。クリップの対象は起動したタブのページです。background は次の順に処理します。

1. 対象タブの ID、その時点の URL、時刻を `chrome.storage.session` の `notionClipLaunch` に記録する。
2. `chrome.action.openPopup()` で、対象タブのあるウィンドウにポップアップを開く。
3. 開けなかった場合は記録を残し、ツールバーのアイコンを押すよう通知で案内する。

popup は描画の前にこの記録を一度だけ読み、読んだ時点で消します（`src/popup/notion_clip_launch.ts`）。記録から 2 分以内で、対象タブが表示中であり、URL が記録時と同じ場合だけ、起動として扱います。このとき `#pane-home?focus=notion-clip` の入口で開き、クリップ画面は表示中のタブを問い合わせ直さず、記録したタブを ID で読みます。条件を満たさない記録は捨てて、通常の起動として「Notion 保存」を開きます。自動で開いた場合も、通知の後に利用者がアイコンを押した場合も、popup の処理は同じです。

### 失敗時の確認と復旧方針

- background のコンソールで `[migrations]` または `Failed to run storage migrations` のログを確認します。
- マイグレーション履歴は `getMigrationLog()` で取得できます。
- バックアップは `backup_scoped_<version>_<timestamp>` のキー名で `chrome.storage.local` に直近 3 件まで保持されます。`cleanOldBackups()` がキーを解析して `timestamp`、同値なら `version` の数値の大きい順に並べ、4 件目以降を `storageLocalRemove` で削除します。`timestamp` と `version` が安全な整数として読めないキーは解析できないものとして扱います。旧形式の `backup_<version>_<timestamp>` と解析できない `backup_` 始まりのキーは、新しさにかかわらずすべて削除します（旧形式のバックアップには `local` 全体の写しとして API トークンが平文で入っているため）。`backupBeforeMigration()` は、まず旧形式と解析できないキーだけを削除します。これは `storage.sync` の読み取りと書き込みより前に行うため、読み取りや容量不足で後続の処理が失敗しても、旧形式の平文は残りません。新形式の有効なバックアップは、この時点では削除しません。そのあとスナップショットを読んで新しいバックアップを書き、書き込みに成功してから、作成したバックアップを必ず残したうえで新形式を 3 件に整えます（端末の時計が戻っていても、作成直後のバックアップは消えません）。書き込みに失敗した場合は、既存の新形式のバックアップは失われません。`runMigrations()` がスキーマを最新と判断して実行を省くときにも掃除します。自動リストア用の UI や関数は設けていないため、復旧が必要な場合は Service Worker の DevTools から `chrome.storage.local` の該当バックアップを直接参照して手動で戻します。
- 新しいマイグレーションは、繰り返し実行してもデータが重複せず、結果が変わらないように実装してください。

### 変更時の検証

- ストレージスキーマやマイグレーションを変更したら、旧データ相当の fixture または手動データで `runMigrations()` を実行し、バックアップの作成、スキーマバージョンの更新、再実行時に変化が起きないことを確認してください。
- API トークンや OAuth 認証情報など `chrome.storage.local` に置いている機密データは、決して `chrome.storage.sync` へ移さないでください。

## 設定のエクスポート・インポート

端末間で `chrome.storage.sync` が共有されないブラウザのために、設定一式を JSON ファイルで移せます。ファイル選択・確認・ダウンロードは設定画面（`src/popup/panes/settings/useSettingsTransfer.ts`）、保存値の読み取りと書き込みは Background（`src/background/settings_transfer.ts`）が担います。ファイルの検証は `src/storage/settings_transfer.ts` と `src/schemas/settings_transfer.ts` にあり、確認前と書き込み直前の 2 回通します。

ファイルの形式は `{ schemaVersion, exportedAt, local, sync }` です。対象は次の許可リストだけで、ほかのキーがあるファイルは拒否します。

| 領域    | 対象のキー                                                                                                                                                                                     |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `local` | `aiProvider`、`aiModel`、`aiCustomPrompt`、`theme`、`openaiApiToken`、`anthropicApiToken`、`zaiApiToken`、`notionApiToken`、`notionForms`、`notionLastFormId`、`searchBlocklistRules`          |
| `sync`  | `searchEngines`、`searchEngineGroups`、`textTemplates`、`contextActions`、`linkFormat`、`calendarTargets`、`domainPatternConfigs`、`focusOverridePatterns`（`local` へ退避した値を含む実効値） |

ChatGPT プランの認証情報（`chatgptCredentials`、`chatgptHostId`、`chatgptClientId`、`chatgptClientSubject`）は、更新のたびに変わるトークンと端末・アカウントの識別子なので移さず、移行先で再サインインします。利用履歴（`notionSiteForms`、`actionHistory`、`lastCopyTitleLinkFailure`）、端末の状態（`debugMode`、`searchBlocklistRevision`、`notionDestinationCache`）、内部の予約キーも含めません。移行先にあるこれらの値は残します。

エクスポートしたファイルには API キーと Notion の連携トークンが平文で入ります。認証情報をファイルとして書き出す唯一の経路なので、画面に注意を常に表示し、内容をログに出しません。

- **書き出し**: 参照先が消えたグループや重複した ID など、端末に残った不整合は取り除きます。Notion の保存先か、テーブルソートの対象パターン（`domainPatternConfigs` / `domainPatterns`）が壊れている場合は、移行先の一覧が消えないように失敗にします。保存データが原因の失敗は、読み取りなどの失敗とは別の文言で案内します。
- **旧版のファイル**: `schemaVersion` が現行より小さいファイルには、メモリ上のコピーへ `migrateSettingsData()` で同じマイグレーションを適用します。現行より大きいファイルは取り込みません。`openaiModel` / `openaiCustomPrompt` は受理して現行のキーへ移します。
- **全置き換え**: ファイルにないキーは削除します（`searchBlocklistRules` は空配列にし、`searchBlocklistRevision` を増やします）。`clear()` は使いません。移行先に同じ ID の Notion フォームがある場合は、ファイルの値と「移行先の revision + 1」の大きい方を保存し、別タブで開いたままの編集画面からの上書きを拒否します。
- **失敗時**: 書き込み前に対象キーの `sync`・`local`・退避マーカーの値をメモリに控え、途中で失敗したら戻します。復元にも失敗した場合と、書き込み中に Service Worker が停止した場合は、一部だけが反映された状態が残ります。画面は、元に戻せた場合、復元に失敗した場合、応答がなく結果が分からない場合を別々の文言で表示します。失敗後に設定を読み直すときは、プロバイダーが変わっていなければ未保存の API トークンと追加指示を残します。

マイグレーションでキーを追加・変更するときは、`src/schemas/settings_transfer.ts` の許可リストも見直してください。

## 開発規約

開発の基本ルールです。`.claude/rules/development.md` は編集時に読み込む要約ミラーで、規則の正本はこの節です。

### プロジェクト構造

エントリポイントの役割は[ランタイム境界](#ランタイム境界)、主要なソースパスは [llms.txt](../llms.txt)、CSS の構成は[スタイル管理](style-management.md#スタイルシート構成)を参照してください。

### コーディング規約

#### TypeScript

- strict mode 前提で実装し、`any` や安易な型アサーションは使わない（`unknown` と型ガードで絞る）
- エラーを握りつぶさず、境界では `Result` / `ResultAsync`（`@praha/byethrow`）として返す
- 非同期処理は `async` / `await` を使う
- フォーマットは Biome に従う

#### HTML / CSS

- セマンティックな HTML を書き、`div` の乱用を避ける
- スタイルは `src/styles/tokens/` の Design Token 経由で指定し、生の値を直書きしない
- ポップアップ幅の正本は `--layout-popup-width`（`src/styles/tokens/semantic.css`）とする
- `alt` 属性や `aria` 属性を設定し、アクセシビリティを保つ

#### UI 部品

- Base UI は `src/components/shared/` の共有部品と `src/ui/toast*` の中だけで import し、画面側は共有部品を使う
- アイコンは `src/components/icon.tsx` の `Icon` 経由で使い、`lucide-react` を直接 import しない
- チェックボックス、テキスト出力、テキストエリアなどのネイティブ要素と、共有部品が持つレイアウト用クラスは、画面側に直接書かず共有部品を使う

### デザインガイドライン

カラー、タイポグラフィ、余白の値は [DESIGN.md](../DESIGN.md) と `src/styles/tokens/` を正本とします。ライト・ダークテーマで別々のトークンを持つため、単一のカラーコードなどをここに重複記載しないでください。

### セキュリティガイドライン

XSS 対策、入力検証、認証情報の保護は [セキュリティ規約](#セキュリティ規約)、保存先とクォータの扱いは[ストレージ書き込みとクォータフォールバック](#ストレージ書き込みとクォータフォールバック)を参照してください。

### テスト方針

自動テストは `mise run ci`（`mise.toml` フォーマット確認 / actions lint・lock / lint / Vitest / Storybook テスト / build、自動整形なし）を基準とします。

テストファイルの配置ルールは次のとおりです。

- 対象となる `src/<dir>/` に対応する `tests/<dir>/` へ配置する
- エントリポイント `src/<dir>.ts`（`background.ts`、`content.ts` など）のテストも同名の `tests/<dir>/` へ配置する
- 対応するディレクトリが無い `src/` 直下のモジュールのみ `tests/` 直下に配置する
- ビルド契約のテストは `tests/build/` に配置する
- jsdom が必要なテストは `*.dom.test.ts(x)` とする

実ブラウザでの手動確認が必要な変更では、[docs/e2e-test-checklist.md](e2e-test-checklist.md) の該当項目を確認してください。

### リリースフロー

#### バージョニング

セマンティックバージョニング（SemVer）に従います。出荷バージョンの正本は `manifest.json`（通常は `package.json` と揃えて更新）です。

- MAJOR: 破壊的変更
- MINOR: 後方互換性のある機能追加
- PATCH: 後方互換性のあるバグ修正

#### リリース前チェックリスト

- [ ] `mise run ci` が通り、主要な機能が動作することを確認した
- [ ] `manifest.json`（および `package.json`）のバージョンを更新した
- [ ] 必要に応じて `README.md` や関連ドキュメントを更新した
- [ ] デバッグ用の不要な `console.log` を削除した
- [ ] アイコンが正しく表示されることを確認した

#### Chrome Web Store 提出

GitHub Release を公開すると [提出ワークフロー](../.github/workflows/publish-cws.yml)がビルド、パッケージ化、アップロード・審査提出を行います。ローカルでは `pnpm run package:cws` で `tmp/browser-toolkit-<version>.zip` を生成します。`pnpm run publish:cws` は `--dry-run` と `--skip-publish` に対応します。

### 開発のヒント

#### 拡張機能のリロード

Chrome で `chrome://extensions/` を開き、拡張機能の「更新」ボタンをクリックします（自動リロードを使う場合は `pnpm run dev`）。

#### デバッグ方法

- ポップアップ: ポップアップ上で右クリック →「検証」
- コンテンツスクリプト: 対象ページの開発者ツール → Console タブ
- バックグラウンド: `chrome://extensions/` →「Service Worker を検証」

#### よくあるエラー

##### `"Could not load icon"`

[アイコンの構成](icon-setup.md#ディレクトリ構成)を参照し、必要なファイルが揃っているか確認してください。

##### `"Extension context invalidated"`

拡張機能がリロードされたことで、既に開いていたページのコンテンツスクリプトとの接続が切れています。対象ページを再読み込みしてください。

##### `chrome.storage is undefined`

`manifest.json` に `"storage"` 権限が含まれているか確認してください。

### アセット更新

アイコンの作成・差し替え手順は [docs/icon-setup.md](icon-setup.md) を参照してください。

## セキュリティ規約

開発で守るべきセキュリティ上のルールと実践方針です。`.claude/rules/security.md` は編集時に読み込む要約ミラーで、規則の正本はこの節です。

### 目的

- XSS（クロスサイトスクリプティング）の防止
- ユーザーデータとプライバシーの保護
- Chrome 拡張機能特有のセキュリティリスクの軽減

### XSS 対策: 禁止事項

以下の API は**原則として使用禁止**です。

#### DOM 操作

- `innerHTML` への代入
- `outerHTML` への代入
- `document.write()`
- `insertAdjacentHTML()`（未サニタイズの文字列を渡す場合）

#### JavaScript の動的実行

- `eval()`
- `Function()` コンストラクタ
- 文字列を引数に取る `setTimeout(stringCode)`、`setInterval(stringCode)`

#### React

- `dangerouslySetInnerHTML`（未サニタイズの文字列を渡す場合）

### XSS 対策: 推奨パターン

#### 1. テキストの挿入

`textContent` または `innerText` を使用します。

```typescript
// 安全
element.textContent = userInput;

// 危険
element.innerHTML = userInput;
```

#### 2. DOM 要素の動的生成

`createElement()` と `appendChild()` を組み合わせて構築します。

リンクを HTML 文字列として出力する箇所では、`src/utils/link_format.ts` のエスケープ関数を使います。

```typescript
// 安全
const div = document.createElement("div");
div.textContent = userInput;
parent.appendChild(div);

// 危険
parent.innerHTML = `<div>${userInput}</div>`;
```

#### 3. Markdown の表示

導入済みの `react-markdown` を使用します（生 HTML を有効にするプラグインは入れません）。

```tsx
// 安全（src/content/overlay/OverlayComponents.tsx）
import ReactMarkdown from "react-markdown";

<ReactMarkdown remarkPlugins={[remarkGfm]}>{aiResponse}</ReactMarkdown>;
```

#### 4. やむを得ず HTML を描画する場合

必要に応じて `DOMPurify` を導入し、サニタイズした文字列のみを扱います。

```typescript
import DOMPurify from "dompurify";

// サニタイズ後のみ使用可能
const cleanHtml = DOMPurify.sanitize(userInput, {
  ALLOWED_TAGS: ["b", "i", "em", "strong", "a", "p", "ul", "li"],
  ALLOWED_ATTR: ["href", "title"],
});
element.innerHTML = cleanHtml;
```

`DOMPurify` を使う場合も、以下の 3 点を守ってください。

1. コードレビューで必要性と安全性を確認する
2. ユニットテストに XSS を想定したケースを追加する
3. 許可するタグと属性を必要最小限に絞る

### 既存コードの対策状況

#### 安全に実装されている箇所

- **テーブルソート（`src/content/table-sort.ts`）**: `cell.textContent = value` でテキストとして扱っています。
- **オーバーレイ（`src/content/overlay/`）**: `react-markdown`（生 HTML 無効）で描画しています。
- **ポップアップ・オプションページ（`src/popup/`）**: React の自動エスケープに任せて描画しています。

#### 変更時に注意が必要な箇所

- **テキスト挿入（`src/content/template-paste.ts`）**: `input` / `textarea` は `element.value` への代入、`contenteditable` は `document.createTextNode` と `Range.insertNode` によるプレーンテキスト挿入のみを行っており、現状は安全です。`innerHTML` や `insertAdjacentHTML` に置き換えないでください。
- **Gemini への自動入力（`src/background/context_menu_gemini.ts`）**: `textarea` は `element.value` への代入、`contenteditable` は `document.execCommand("insertText")` によるプレーンテキスト挿入のみを行っており、現状は安全です。`innerHTML` や `insertAdjacentHTML` に置き換えないでください。
- **元画像ダウンロード（`src/image-zoom/download-url.ts`）**: コンテンツスクリプトから渡される URL をそのまま信用せず、background 側で `https://pbs.twimg.com/media/` のみを許可し、ファイル名もメディア ID と許可リストの拡張子から組み立てています。

### その他のセキュリティ方針

#### 1. API トークンと認証情報の保護

API トークンや OAuth 認証情報は必ずローカルストレージに保存し、同期ストレージには書き込まないでください。

```typescript
// 安全: ローカルストレージに保存（同期しない）
await chrome.storage.local.set({ openaiApiToken });

// 危険: 同期ストレージに保存
await chrome.storage.sync.set({ openaiApiToken });
```

#### 2. Content Security Policy（CSP）の遵守

[`manifest.json`](../manifest.json) の CSP にある `connect-src` は、拡張機能ページから `fetch` や `XMLHttpRequest` で接続できるホストを制限します。エンドポイントや権限を変更するときは [Release / Permission Review](../AGENTS.md#release--permission-review) に従ってください。

#### 3. 入力検証

外部入力やユーザー入力は、長さ・型・文字種・形式を検証します。許可リストを基本とし、エラー時はユーザーが状況を把握できるメッセージを返します。

```typescript
// 長さ制限
if (userInput.length > 10000) {
  throw new Error("入力が長すぎます");
}

// 型検証
if (typeof userInput !== "string") {
  throw new Error("無効な入力");
}

// URL バリデーション
const url = new URL(userInput); // 不正な場合は例外を送出
```

#### 4. ログ出力とプライバシー保護

ユーザー入力の本文や機密情報はログに出力しないでください。デバッグログには `src/utils/debug_log.ts` の `debugLog` を使い、本文そのものではなく長さなどのメタ情報にとどめます。`debugLog` は `token` / `apikey` / `authorization` / `secret` / `password` を含むキーを自動でマスクします。

```typescript
import { debugLog } from "@/utils/debug_log";

// 危険: ユーザー入力やトークンをそのまま出力
console.log("User input:", userInput);

// 安全: 長さなどのメタ情報のみを記録
await debugLog("context", "input received", { length: userInput.length });
```

### ユーザー入力から URL 判定器を構築する場合（ReDoS 対策）

検索結果ブロックリストのように、ユーザーが入力した match pattern で URL を判定する機能では、パターンを `RegExp` へ変換すると ReDoS（正規表現の破局的バックトラッキング）の原因になります。

- **避けるべき実装**: ユーザー入力の glob や match pattern をそのまま `RegExp` にコンパイルして判定する
- **推奨する実装**: `new URL()` によるパース、ホストラベル単位の接尾辞比較、およびバックトラッキングしない線形時間のパス glob マッチャーで判定する

パターンやルールに上限を設けないと、入力量に応じて判定コストが増大します。以下の上限を設定し、超過時は**暗黙に切り捨てず明示的なエラー**を返してください（暗黙の切り捨ては、保存できたつもりのルールが欠落する事故につながります）。

```typescript
// src/search-blocklist/rules.ts の上限値
const SEARCH_BLOCKLIST_RULE_LIMIT = 2000;
// src/search-blocklist/patterns.ts の上限値
const SEARCH_BLOCKLIST_PATTERN_MAX_LENGTH = 255;
const SEARCH_BLOCKLIST_PATTERN_MAX_WILDCARDS = 3;
const SEARCH_BLOCKLIST_URL_MAX_LENGTH = 2048;
```

### コードレビューチェックリスト

PR レビュー時は以下の観点を確認してください。

#### XSS 対策

- [ ] ユーザー入力や API 応答を `innerHTML` で挿入していないか
- [ ] `textContent`、`createElement`、`react-markdown` を使っているか
- [ ] `dangerouslySetInnerHTML` を使っていないか
- [ ] URL パラメータやクエリ文字列を未処理のまま DOM へ挿入していないか

#### データ保護

- [ ] API トークン・OAuth 認証情報は `chrome.storage.local` に保存しているか
- [ ] 機密情報をコンソールログに出力していないか
- [ ] ユーザー入力を外部サービスへ送信する経路が意図どおりか

#### 入力検証

- [ ] ユーザー入力の長さ制限を設けているか
- [ ] 型検証を行っているか
- [ ] URL や数値の妥当性を検証しているか
- [ ] ユーザー入力から `RegExp` を構築していないか（件数・長さの上限と、超過時の明示エラーがあるか）

### 定期チェックコマンド

```bash
# 依存関係の脆弱性チェック
pnpm audit

# innerHTML の使用箇所を検索
git grep -n "innerHTML" -- src/

# eval の使用箇所を検索
git grep -n "eval(" -- src/
```

### 脆弱性を見つけたときの対応

XSS やセキュリティ上の問題を発見した場合は、以下の手順で優先的に対処します。

1. 影響範囲の特定: どの機能・権限に影響するかを切り分ける
2. 修正と検証: 再現テストを追加したうえで修正パッチを最優先で作成する
3. 反映と周知: 必要に応じてバージョンを更新し、変更履歴や案内を残す

## 設計原則

1. **型安全性を優先する**: `tsconfig.json` で `"strict": true` を有効にし、外部境界の入力は Valibot でスキーマ検証します（詳細は[コーディング規約](#コーディング規約)）。
2. **モジュラーに設計する**: 各モジュールは単一責任で小さく保ち、ランタイム境界をまたぐ不要な依存を持ち込みません。
3. **セキュリティを守る**: 入力検証と DOM 描画は[セキュリティ規約](#セキュリティ規約)に従います。
4. **テストの役割を分ける**: 純粋ロジックは Node 環境、DOM・React 依存ロジックは jsdom 環境、UI の振る舞いは Storybook（Playwright）、重要なユーザーフローは E2E テストで検証します。
5. **パフォーマンスを意識する**: esbuild で高速にバンドルし、ページ読み込み時に常駐するコンテンツスクリプト（`search-blocklist.js`、`image-zoom.js`）のバンドルサイズを抑えます。重い UI は初回操作時まで遅延ロードします。

## 参考資料

- [Chrome Extension Manifest V3](https://developer.chrome.com/docs/extensions/mv3/)
- [Chrome Extension APIs](https://developer.chrome.com/docs/extensions/reference/)
- [Web Accessible Resources](https://developer.chrome.com/docs/extensions/mv3/manifest/web_accessible_resources/)
- [OWASP XSS Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
- [Chrome Extension Security](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure)
- [Content Security Policy (CSP)](https://developer.chrome.com/docs/extensions/develop/migrate/improve-security)
- [DOMPurify](https://github.com/cure53/DOMPurify)
- [React Security Best Practices](https://react.dev/reference/react-dom/components/common#dangerously-setting-the-inner-html)
- [`@praha/byethrow` Result 型](https://github.com/praha-inc/byethrow)
- [esbuild](https://esbuild.github.io/)
- [Valibot](https://valibot.dev/)
