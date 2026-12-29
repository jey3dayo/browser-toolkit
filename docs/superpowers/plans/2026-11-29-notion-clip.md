# Notion Web クリップ MVP 実装プラン

> **ARCHIVED:** この計画は当時の実行用チェックリストであり、未チェックの checkbox は未実施を意味しない。現在の正本は実装と `plans/README.md` を参照すること。

[設計](../specs/2026-11-29-notion-clip-design.md) の導線、プロパティ仕様、エラー時の表示を基準にします。[Issue #247](https://github.com/jey3dayo/browser-toolkit/issues/247) の受け入れ条件はタスク6で確認します。2026年11月30日の決定に沿い、URL 列のない DB ではタイトルに元ページへのリンクを付けます。Notion 側でリンクが保持され、開けることはタスク1で検証します。

## File Map

| 区分       | ファイル                                                                                                                                                                                                                                | 変更内容                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 新規       | `src/schemas/notion.ts`                                                                                                                                                                                                                 | 外部 JSON、storage、runtime の境界で使う Valibot スキーマと型。                                  |
| 新規       | `src/background/notion.ts`                                                                                                                                                                                                              | API の呼び出し、応答の変換、エラー分類、ページ作成リクエストの組み立て。                         |
| 新規       | `src/background/runtime_notion_handlers.ts`                                                                                                                                                                                             | Notion アクションの検証と応答、フォーム保存の直列化。                                            |
| 変更       | `src/background/runtime.ts`、`src/background/runtime_types.ts`                                                                                                                                                                          | Notion の送信元チェック、リクエストと応答の型、Notion ハンドラへの振り分け。                     |
| 変更       | `src/storage/types.ts`                                                                                                                                                                                                                  | local にトークンとフォームの optional キーを追加。                                               |
| 変更       | `src/constants/api-endpoints.ts`、`manifest.json`                                                                                                                                                                                       | 許可 origin と manifest の host permissions、CSP を同時更新。                                    |
| 変更       | `src/popup/runtime.ts`、`src/popup/runtime_tabs.ts`                                                                                                                                                                                     | Notion の transport 型、アクティブタブ取得のオプション、Options へのフォーカス指定。             |
| 新規       | `src/popup/panes/NotionPane.tsx`、`src/popup/panes/notion/useNotionClip.ts`                                                                                                                                                             | フォーム一覧・入力・保存結果と状態管理。                                                         |
| 新規       | `src/popup/panes/notion/notionRuntime.ts`、`src/popup/panes/notion/NotionPropertyFields.tsx`                                                                                                                                            | アクション応答の検証と共通のプロパティ入力欄。                                                   |
| 新規       | `src/popup/panes/settings/SettingsNotionSection.tsx`、`src/popup/panes/settings/useNotionSettings.ts`、`src/popup/panes/notion/NotionFormEditor.tsx`                                                                                    | トークン管理・接続テスト、フォーム管理と初期値の編集。                                           |
| 変更       | `src/popup/panes/SettingsPane.tsx`、`src/popup/panes/settings/SettingsPaneLayout.tsx`、`src/popup/token_guard.ts`                                                                                                                       | Settings の Notion カードと設定への誘導。                                                        |
| 変更       | `src/popup/panes.ts`、`src/popup/navigation-items.ts`、`src/popup/App.tsx`、`src/components/icon.tsx`、`src/i18n/resources.ts`                                                                                                          | Pane・アイコン・ナビゲーション・フォーカス・日本語文言。                                         |
| 新規・変更 | `src/components/shared/ProgressStatus.tsx`（新規）、`src/content/overlay/OverlayProgressStatus.tsx`、`src/content/overlay/overlayUtils.ts`、`src/content/overlay/overlayClassNames.ts`（変更）                                          | 既存の進行表示のマークアップと経過時間表示を共有化。overlay 側は既存の呼び出しとスタイルを維持。 |
| 新規       | `tests/background/notion.test.ts`、`tests/background/notion_runtime.test.ts`、`tests/popup/notion_pane.dom.test.tsx`                                                                                                                    | API 契約、runtime と storage、ポップアップの振る舞い。                                           |
| 新規       | `src/popup/panes/NotionPane.stories.tsx`                                                                                                                                                                                                | モック runtime で一覧・入力・保存結果の操作を確認。                                              |
| 変更       | `tests/constants/api-endpoints.test.ts`、`tests/popup/{panes.test.ts,navigation.dom.test.tsx,options_token_focus.dom.test.tsx,cross_surface_navigation.dom.test.tsx,runtime.dom.test.ts,token_guard.test.ts,settings_pane.dom.test.ts}` | 許可先3箇所、既存の Pane・フォーカス・タブ取得・Settings の回帰を確認。                          |
| 変更       | `src/popup/panes/SettingsPane.stories.tsx`、`src/components/icon.stories.tsx`                                                                                                                                                           | カードとフォーム管理の操作、アイコン一覧。                                                       |
| 変更       | `README.md`、`docs/privacy-policy.html`、`docs/e2e-test-checklist.md`                                                                                                                                                                   | 利用案内、送信するデータと権限の説明、手動検証手順。                                             |

各タスクの末尾にある検証を実行します。自動テストは実装と同じ入口から実行し、Chrome と Notion への接続にはダミーの ID と値を返すモックを使います。

## タスク1 · 実 DB スパイク

- [ ] 許可済みのテスト用 DB を Notion の連携に接続し、連携に Read content と Insert content を付与します。許可済みのテスト用トークンを、Chrome 拡張の一時検証用プロファイルから使います。成果物、テスト用 JSON、コマンドの出力にトークンや実データを残しません。
- [ ] `2026-03-11` で bot 取得、Search のカーソル取得、DB ID と source ID の対応、個別 source の `properties` を確認します。複数 source の DB で明示的に選んだ source に書けることを確かめます。
- [ ] MV3 service worker から固定 origin に接続し、`parent.data_source_id` とプロパティのみでテストページを作成します。8型の入力、特に既存 ID での Status 指定と成功応答の `url` を確認します。ページを開いて空の本文とプロパティの保存先を確かめます。URL 列のない DB ではタイトルリンクが取得応答に残り、Notion の画面から開けることを確認し、判断材料を残します。
- [ ] 得られたレスポンスを基に、個人情報を除いた最小の JSON をタスク2のテスト用に作ります。利用できる共有・資格情報がなければ未確認項目を記録し、モックの設計・検証と実接続の結果を区別します。

## タスク2 · API と境界のスキーマ

- [ ] `src/schemas/notion.ts` に、Notion の bot、検索ページ、source、page、エラーのスキーマを定義します。既存の `src/schemas/test-ai-token-response.ts` のように、`unknown` を `safeParse` で検証します。未知の API キーは許容します。source の ID・親・ゴミ箱状態と、対応する8型のプロパティを抽出します。対象外の型と正規の Search 部分応答は、それぞれサポート外プロパティと候補外の項目として処理します。対応型なのに形が壊れている場合は応答エラーにします。
- [ ] 同ファイルでフォーム、`{ propertyId, type, value }` の値、各 action の request・成功値・エラー DTO を定義します。型はスキーマから推論します。databaseId と dataSourceId は UUID として検証し、Notion が返すプロパティ ID と option ID は空でない文字列として保持します。title と元 URL は作成 action の別フィールドで受け、追加項目に同じ ID が現れたら入力エラーにします。
- [ ] 3箇所の許可設定を同じ差分で更新します。定数には `https://api.notion.com`、`host_permissions` には `https://api.notion.com/*`、CSP の `connect-src` には `https://api.notion.com` を追加します。既存の `tests/constants/api-endpoints.test.ts` で Notion の origin と明示の manifest match pattern と CSP を照合します。
- [ ] `src/background/notion.ts` はトークン付き fetch を一つの経路に集約します。入力から取った URL を fetch 先に使わず、固定パスに検証済み ID を埋め込み、origin を照合します。`Authorization`、`Notion-Version`、JSON 書き込みの `Content-Type` を設定し、リダイレクトを拒否します。fetch は25秒で打ち切ります。途中でトークンを差し替えず、1操作は最初に読んだトークンで完結します。
- [ ] Search は `has_more` のときだけカーソルを送って継続します。カーソル欠落や同じ値の再来は応答エラーにします。`parent.type` が `database_id` または `data_source_id` で `parent.database_id` がある結果を使い、source ID で重複を除きます。スキーマ取得は最新 source の内容を返し、削除・親不一致・非対応の保存先を明示します。
- [ ] 作成前に、最新スキーマに対して ID、型、選択肢、文字数、サイズを検証します。スキーマに存在しない ID や無効な option ID は項目ごとのエラーにします。プロパティ値のラッパーは設計表に従い、`date` は日付のみ、`checkbox` は、チェックしたときだけ `true` を書き、未チェックなら省略し（[本人決定](https://github.com/jey3dayo/browser-toolkit/issues/386#issuecomment-7397486055)）、選択肢には既存の ID を使います。フォームの指定に従い、元 URL を選択済み URL 列へ格納します。URL 列なしの処理はタスク1の検証と判断結果を反映します。
- [ ] HTTP 401・403・404・409・429・529、検証エラー、通信エラー、応答の形式不正を区別します。エラー DTO は `kind` と任意の `status`・`code`・伏字済み `message`・`retryAt`・該当プロパティ ID を返します。本文の JSON が不正でも HTTP の分類は保持します。`Retry-After` の秒数または日時を解釈し、有効な場合だけ返します。ページ作成 POST の通信切断・タイムアウト・不正な2xx・結果不明の5xxは再送しません。503 の確定 ID があれば一度だけ同じ API の `GET /v1/pages/{page_id}` で照合し、元の data source と有効なページ URL を確認できれば成功に戻します。
- [ ] `pnpm exec vitest run --project=node tests/background/notion.test.ts tests/constants/api-endpoints.test.ts` を実行します。API の HTTP リクエスト、カーソル2ページ、8型の値と空欄の扱い、親 ID 不一致、未知の型、429、503 照合、結果不明からの多重 POST 防止をモック fetch で確認します。

## タスク3 · Storage と runtime

- [ ] `src/storage/types.ts` の `LocalStorageData` に2つの optional キーを追加します。フォーム未登録は空配列として読みます。壊れた配列はエラーとし、元データを保持します。同期ストレージと migration の型は既存のまま使います。
- [ ] `src/popup/runtime.ts` に Notion のリクエストとレスポンス型を公開します。`src/background/runtime_types.ts` の `RuntimeRequest` と `RuntimeResponse` に同じ schema 由来の型を含めます。Notion API の4アクションとフォーム CRUD の `notionMutateForm` を専用ファイルで実装し、`runtimeHandlers` のマップへ追加します。既存の `sendResponse` と `return true` の規約を使います。
- [ ] `src/background/runtime.ts` は Notion action に限り、`sender.id` が拡張自身、`sender.url` の scheme・host・path が `chrome.runtime.getURL("popup.html")` または `chrome.runtime.getURL("options.html")` と一致するかを確認します。hash と query を認可の条件にしません。境界で payload の schema を確認し、不正な送信元と payload は Notion API と storage へ渡す前に失敗させます。
- [ ] API ハンドラは `storageLocalGetTyped` でトークンを読み、状態を `Result` で返します。create はフォーム ID と revision でローカル定義を照合し、保存先の DB／source と URL プロパティをローカル定義から取得します。追加値をスキーマに照合したあとページ作成します。実行結果と例外のログに、認証ヘッダー、入力の値、レスポンス本文を出しません。
- [ ] `notionMutateForm` は検索ブロックリストの worker キューを前例にし、最新の local 配列を読んでから対象を更新します。作成時は拡張ページで UUID を払い出し、同じ ID の再作成を拒否します。作成済みの revision は1、更新で加算します。更新／削除は ID と revision を照合します。失敗後も後続の保存を実行できるようにし、成功後の配列を返します。
- [ ] UI の `notionRuntime.ts` で `sendMessageToBackground<Request, unknown>` を使います。transport の成功を確認してから `src/schemas/result.ts` の `isResultType` で応答の `Result` と中身を検証します。ページ作成を送信したあとの transport 失敗や不正な応答は保存結果不明として渡します。HTTP と Chrome の内部エラーの本文はログに転載しません。
- [ ] `pnpm exec vitest run --project=node tests/background/notion_runtime.test.ts tests/background/runtime_unknown_action.test.ts` を実行します。popup と options の正規送信元、content script と他 origin の拒否、無効 payload、トークンなしで fetch が起きないこと、異なるフォームの並行保存と同じフォームの競合、書き込み失敗後の継続を登録済み listener 経由で確認します。

## タスク4 · ナビゲーションと Options

- [ ] `panes.ts` に `pane-notion` と `popup` を追加し、`navigation-items.ts` のリンク作成の直後に `labelKey`・`ariaLabelKey`・`icon` を追加します。`components/icon.tsx` とアイコン一覧に Lucide `Bookmark` を登録します。`App.tsx` の TabsPanel に `{ navigate, notify, runtime, surface }` で NotionPane を組み込みます。画面文言には `navigation.notion`、`notionPane` と `settings.notion` の日本語キーを使います。
- [ ] `PaneNavigateOptions.focus` に `notion-token` と `notion-forms` を追加し、`parsePaneHash` で列挙値を読みます。`runtime_tabs.ts` は `#pane-settings?focus=<値>` を作ります。`App.tsx` は Options 初回表示、hash 変更、同一 surface の navigate のすべてで正しいコントロールへフォーカスを移します。Settings 描画後に入力欄またはフォーム領域へフォーカスし、既存の `?focus=token` は AI トークン欄に届くことを確認します。
- [ ] `token_guard.ts` の Notion 用ガードは local のトークンを確認し、未設定と読み取り失敗を区別します。操作時の未設定通知に「設定を開く」を付けます。フォームが0件の案内と一覧の「フォームを管理」は `notion-forms`、未設定案内と通知は `notion-token` へ遷移させます。
- [ ] `SettingsNotionSection` を「テーマ」の次に配置します。既存の Settings card、入力、ボタンを使い、専用 hook に local の状態を持たせます。入力は仮の値として保持し、保存成功後に接続テストを使えるようにします。接続テストの結果をカード内へ表示します。結果待ちにトークンが変わった場合には古い結果を表示しません。トークン情報は実際の拡張機能または Storybook のインメモリ runtime で扱い、Web ページ上のフォールバックストレージへ保存しません。
- [ ] 同カードのフォーム領域で「新規フォーム」、編集、削除を提供します。エディター表示と明示の再取得で候補を読み、選ばれた source のスキーマで入力欄を描画します。`NotionPropertyFields` を popup と Options で共用し、初期値編集ではタイトルと URL の空欄を許容します。別の source に変えたら旧入力と旧リクエストの結果を破棄します。削除は同じカード内でフォーム名、削除、キャンセルを表示して確定します。
- [ ] 設定カードの順序、別 surface の遷移、直接ハッシュからのフォーカスを既存テストで確認します。`pnpm exec vitest run tests/popup/panes.test.ts tests/popup/navigation.dom.test.tsx tests/popup/options_token_focus.dom.test.tsx tests/popup/cross_surface_navigation.dom.test.tsx tests/popup/token_guard.test.ts tests/popup/settings_pane.dom.test.ts` を実行します。

## タスク5 · クリップと状態表示

- [ ] `useNotionClip` はローカル読み込み、一覧、項目取得、入力、保存中、成功を扱います。初回はトークン有無とフォーム配列だけを読みます。`useTemplatesState.ts` の前例と同様に local の `chrome.storage.onChanged` を購読し、解除も行います。別の画面による変更を一覧に反映し、編集中フォームの revision が変わったら入力を保持して再読込を案内します。
- [ ] フォーム選択時にスキーマとタブ情報を並行で取得します。`getActiveTab` に任意引数 `fallbackToWebTab` を追加し、既定の呼び出しは現在の fallback を使います。Notion の popup 経路のみ `false` を渡します。Notion は HTTP(S) を検証し、採取できなかった値は初期値または空欄で表示します。選択を切り替えたり一覧へ戻ったりした後に、先行した非同期応答で表示を上書きしません。
- [ ] 入力は最新スキーマと照合してから送信します。重複送信を同期的に抑止し、HTTP(S) URL、文字数、日付、選択肢などの問題は対応する欄へ表示します。スキーマが変わったときは最新の欄に更新し、ID・型・選択肢が有効な値とタイトル・元 URL を残します。再送はユーザーの操作で開始します。
- [ ] 保存中のボタン位置と表示された入力値を保持します。`OverlayProgressStatus.tsx` からローダー・経過時間のマークアップと専用クラスを `ProgressStatus.tsx` に移し、既存の `overlay-content.css` のスタイルを利用します。overlay 側の既存コンポーネント名とステータスの親要素はそのまま使います。Notion の待機表示は `role="status"` で通知し、タイマーと装飾を読み上げ対象から外します。キーボード遷移、reduced motion、ライト／ダークを確認します。
- [ ] 成功後にページ URL をプレーンテキストで表示し、`runtime.openUrl` に渡す前に HTTPS の URL として再検証します。ページ URL へ自動遷移しません。確定したエラー、接続切れで結果不明、保存先の消失を設計表に沿って表示します。入力の表示とフォーカスを維持し、成功時は結果の見出しへ移します。
- [ ] `NotionPane.stories.tsx` と Settings の stories には `createStoryPopupRuntime` で local の値と各 action の応答を明示登録します。フォームの選択、入力して保存、結果リンク、トークン未設定、0件、許可エラー、保留中、接続テスト、フォーム作成と削除を操作して確認します。Chrome も実 API も使用しません。
- [ ] `pnpm exec vitest run --project=dom tests/popup/notion_pane.dom.test.tsx tests/popup/runtime.dom.test.ts` と `pnpm exec vitest run --project=storybook src/popup/panes/NotionPane.stories.tsx src/popup/panes/SettingsPane.stories.tsx` を実行します。入力を変更して送信できること、連打で二重に送信しないこと、古い応答と対象外タブの fallback を防げること、エラー後に入力が残ることを確認します。

## タスク6 · 利用案内と出荷前検証

- [ ] README の日常操作を6タブ、Options を全11タブとして実際のナビゲーションと揃えます。Notion 接続、フォーム作成、ポップアップ保存、エラー時の再接続を記載します。プライバシーポリシーには local のトークンとフォーム、Notion へ送るプロパティと目的、ホスト権限の用途を記載します。手動 E2E チェックリストにテスト用 DB とトークンを使う条件を追加します。
- [ ] 手動 E2E で接続済みの DB にフォームを2つ以上作り、選び分けて保存します。作成先、設定した各プロパティ、成功リンク、本文が空であることを Notion 側で確認します。トークン未設定、DB 未接続、フォーム0件、API エラー、保存中の抑止とフォーカス移動を実画面またはモックの対応する検証で確認します。
- [ ] `mise run ci` で lint、型チェック、ユニットテスト、Storybook、build を実行します。実 DB の疎通結果とコマンドによる検証結果を分けて記録し、`git diff --check` と対象ファイルを確認します。
