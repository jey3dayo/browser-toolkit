# Notion Web クリップ MVP 設計

対象は個人用 Chrome 拡張機能の Bookmark 保存です。現在の Web ページを開いた状態でポップアップを開き、保存先を確かめて Notion のプロパティを入力し、ページを作成します。Form はこの文書では「フォーム」と書きます。フォームは名前・保存先・プロパティの初期値・Clip Action を記憶するプリセットです。[Issue #247](https://github.com/jey3dayo/browser-toolkit/issues/247)

実装の順序とファイル構成は [実装プラン](../plans/2026-11-29-notion-clip.md) に記載します。挿入箇所は main の `9dd9010` で確認しました。Notion API の記述は公式資料で確認済みです。実トークンと実 DB での確認は、実装プランのスパイクに含めます。

## 画面と導線

| 項目 | 設計と理由 |
| --- | --- |
| 保存 | ポップアップに日常操作の6つ目として `pane-notion` を追加します。元のページから離れずに保存する操作は、リンク作成と同じく開いているタブで始めるためです。README の「日常操作はポップアップ、管理は Options」という方針を維持し、機能数と一覧を実装時に更新します。現行の surface 仕様に沿って Options にも同じ Pane を表示します。 |
| ナビゲーション | **Notion保存** をライト・ダーク共通の表示名、画面見出し、アクセシブル名に使います。リンク作成の次に置き、96px のレール内で1行に収めます。Lucide の `Bookmark` を共有 `Icon` に登録します。保存の意味がアイコンから伝わり、既存のピン留めや文書を示すアイコンとも区別できます。 |
| フォーム管理 | Options の「設定」内の Notion カードに作成・編集・削除をまとめます。ポップアップの一覧には「フォームを管理」を置き、カードのフォーム領域へ直接移動します。保存先の選択や初期値の設定は確認する項目が多く、Options の幅を使う方が編集しやすいためです。 |
| トークン管理 | Options の設定で「テーマ」と「デバッグ」の間に独立した Notion カードを置きます。カード上部に「連携トークン」、下部に「フォーム」を置きます。AI プロバイダーとは別の状態で動作します。 |
| トークン未設定 | 一覧の位置に「Notion の連携トークンを設定してください」と「設定を開く」を表示します。保存などの操作中に未設定を検出したら、`token_guard.ts` の前例どおり同じアクション付き通知を出します。本文と通知の「設定を開く」は `navigate("pane-settings", { focus: "notion-token" })` を使い、Options の Notion トークン欄にフォーカスを移します。表示時は本文で案内し、通知の読み上げは操作中の失敗に限ります。 |

日常操作は同じ Pane 内で「入力 → 保存結果」と進みます。ポップアップでは最後に使ったフォームの入力画面を直接開き、上部に保存先名と「保存先を切り替え」を、下端に「（保存先名）に保存」を置きます。「保存先を切り替え」で開く一覧の行には保存先を表示します。最後に使ったフォームの記録がなく、フォームが2件以上あるときは、自動で選ばず一覧で選択を求めます。自動で開いたときはフォーカスを動かしません。一覧で選んで入力へ進んだら見出しに、一覧へ戻ったら直前に選んだ行にフォーカスを移します。条件の詳細は [導線の確定判断](2026-11-30-notion-clip-flow-rework.md#確定判断2026-12-01) を参照してください。

フォーム選択時に、保存先の最新スキーマと Web タブの情報を取得します。編集可能なタイトルと URL を先頭に置き、その下に Notion の対応プロパティを並べます。ポップアップでは現在のタブの HTTP(S) URL だけを採用します。Chrome 内部ページなどで取得できない場合は、フォームの初期値か空欄を表示し、手入力できます。Options では、同じウィンドウで直近に使った Web タブを選ぶ既存の処理を利用します（Issue #386 の指示で、当初の「同じウィンドウの直近の Web タブから入力」という取得元の表示は取り除いた）。取得失敗時は入力欄の近くで理由を示します。取得はフォーム選択時の一度に限り、編集中の値を上書きしません。

保存中はタイトル・URL・プロパティ欄の位置を保ち、同じ位置の主ボタンを「保存中」に切り替えます。送信の再実行とフォーム切り替えを抑止し、読み上げ可能なステータスで進行を伝えます。秒単位の待機表示には `DESIGN.md` の進行表示を使います。画面遷移や連続するキー操作のための専用アニメーションは設けません。押下・フォーカス・選択には共有部品のフィードバックを使います。移動の演出を省き、ボタンの応答と表示内容から現在の状態が分かるようにします。[UI 設計ルール](../../../DESIGN.md)

| 状態 | 画面での扱い |
| --- | --- |
| ローカル設定の読み込み | 「読み込み中」を表示します。読み込み完了後に未設定や0件を判定します。読み出しに失敗したら、設定を取得できなかったことと「再試行」を表示します。 |
| トークンあり・フォーム0件 | 「フォームを作成」から Options のフォーム管理に移ります。トークン未設定ならトークン設定の案内を先に表示します。 |
| 接続済みの保存先が0件 | Options の選択欄に「Notion で元のデータベースをこの連携に接続してください」と「再取得」を表示します。連携直後は検索結果への反映に時間がかかることがあります。 |
| フォームの保存先が使えない | 共有解除・削除・ゴミ箱・権限不足などで取得や作成を拒否されたら、保存を止めます。Notion で接続を確認し、再取得するか「フォームを管理」で保存先を直せます。入力中の値は同じ画面に残します。 |
| API がエラーを返す | 操作に応じた日本語の案内と、検証・伏字処理した API の `code` と `message` を本文に表示します。認証エラーならトークン設定、権限エラーなら共有・権限設定に誘導します。入力の修正や再取得のあと、ユーザーが保存を実行できます。 |
| 保存成功 | Pane 内に「Notion に保存しました」と API が返したページの URL を表示します。「Notion で開く」で別タブに開きます。保存先名もあわせて表示します。ポップアップでは「クリップ画面に戻る」で同じフォームの次の保存を始め、Options では「一覧に戻る」で一覧に戻ります。成功は状態として表示し、短時間で消える通知に頼りません。 |
| 保存結果が不明 | 保存が完了した可能性を伝え、先に Notion 上の保存先を確認するよう案内します。入力値を維持し、利用者が確認してから再度保存できます。ポップアップを閉じるとその画面の入力と結果表示は終了します。閉じたことを保存のキャンセルとは扱いません。 |

### Options での管理

トークン欄はマスク表示とし、既存の共有部品で表示切り替えを提供します。「保存」「接続テスト」「削除」を置きます。空白を除いたトークンをローカルに保存し、接続テストは保存済みの値で行います。編集中の入力が保存済みの値と異なる場合は、先に保存するよう案内します。テスト結果には成功時の bot 名（未設定なら取得成功の表示）か、接続失敗の理由を表示します。トークンの置き換え・削除後は前回のテスト結果を消します。削除時にフォームは保持します。接続テストはトークンの認証を確認する操作で、対象 DB の共有とページ作成権限は別に確認します。

フォーム管理には一覧と「新規フォーム」を置き、作成と編集に同じエディターを使います。名前、接続済みの保存先、プロパティの初期値を入力します。Clip Action は `Bookmark` に固定します。作成・編集時の保存先一覧は、エディターを開いたときと「再取得」で読み込みます。対象が変わったときは、選んだ保存先のスキーマでプロパティと初期値を入力し直します。削除を選ぶと、同じカードに対象のフォーム名と「削除」「キャンセル」を表示します。確定すると該当するローカルのフォームを削除し、フォーカスは次のフォーム行か「新規フォーム」へ戻ります。

## Notion API

すべての通信で `Notion-Version: 2026-03-11` と Internal Integration トークンの Bearer 認証を使います。確認時点で公式の現行バージョンです。`2025-09-03` の database と data source の分離を引き継ぎ、ゴミ箱の判定には `in_trash` を使います。Notion 側の連携にはコンテンツの読み取りと挿入を許可し、元のデータベースを接続します。[バージョン指定](https://developers.notion.com/reference/versioning) · [2025-09-03 移行ガイド](https://developers.notion.com/guides/get-started/upgrade-guide-2025-09-03) · [2026-03-11 移行ガイド](https://developers.notion.com/guides/get-started/upgrade-guide-2026-03-11) · [連携の権限](https://developers.notion.com/reference/capabilities)

| 操作 | リクエストと応答 |
| --- | --- |
| 接続テスト | `GET /v1/users/me`。bot の `id`、`type`、任意の `name` を検証し、表示用の名前を返します。[Bot user](https://developers.notion.com/reference/get-self) |
| 接続済み DB の候補 | `POST /v1/search` に `filter` の `property: "object"`、`value: "data_source"` を指定します。`query` は省略し、`has_more` と `next_cursor` に従ってすべてのページを順に取得します。各結果の source ID と親 database ID を使います。選択欄には data source のタイトルを表示し、同名・無名の場合は ID の末尾を添えて区別します。親 ID を取得できない部分応答やゴミ箱の項目は候補から外し、同じ source ID は1件にまとめます。DB に複数 source があれば別々の保存先として選べます。[Search](https://developers.notion.com/reference/post-search) · [検索の制限](https://developers.notion.com/reference/search-optimizations-and-limitations) · [Database の取得](https://developers.notion.com/reference/retrieve-database) |
| スキーマ取得 | `GET /v1/data_sources/{data_source_id}` の `properties` を取得します。応答の ID・親 DB・ゴミ箱状態を照合します。DB のコンテナとその内訳は `GET /v1/databases/{database_id}` で確認できます。候補の一覧取得にこの呼び出しを全件分追加する必要はありません。[Data source の取得](https://developers.notion.com/reference/retrieve-a-data-source) |
| ページ作成 | `POST /v1/pages` の `parent` を `{ type: "data_source_id", data_source_id: <ID> }` とし、`properties` に入力値を渡します。MVP の書き込み対象はプロパティに限り、`children` とテンプレート指定は付けません。成功時は page の `id` と安全に開ける HTTPS の `url` を使います。[ページ作成](https://developers.notion.com/reference/post-page.md) · [Page object](https://developers.notion.com/reference/page) |

### プロパティと初期値

値は Notion のプロパティ ID で対応付けます。API が返す ID はエンコード済みの形で保持します。プロパティ名の変更後も保存先をたどれます。Notion 側でプロパティを削除したり型や選択肢を変えたりした場合は、最新スキーマで照合し、残せる入力を保持して該当項目の見直しを促します。送信時にも background で最新スキーマを照合します。元 URL の保存先として登録した列が消えた場合は、フォーム管理に戻って保存先を設定し直します。[ページのプロパティ値](https://developers.notion.com/reference/page-property-values)

| 型 | 入力と作成時の値 |
| --- | --- |
| `title` | 必須の単一行。タブのタイトル、フォームの初期値、空欄の順で初期値を決め、手入力で変更できます。型は `title` のテキスト配列です。 |
| `url` | 保存先の URL 列をフォーム作成時に指定します。URL 列が1つなら自動選択、複数なら選択します。その列にタブの URL を入れ、取得できなければフォームの初期値を使います。保存する元ページの URL は必須の HTTP(S) とし、他の URL 列は通常の任意項目として扱います。 |
| `rich_text` | プレーンテキストを1つのテキスト要素で送ります。 |
| `select` / `multi_select` / `status` | スキーマにある選択肢の ID を送ります。`status` は単一選択です。選択肢をフォームから増やす機能は対象外です。 |
| `checkbox` | チェックしたときだけ `true` を送ります。未チェックのときはプロパティを送りません。Notion 側では未チェック表示になり、明示的な `false` と実質的に変わらないためです（[本人決定](https://github.com/jey3dayo/browser-toolkit/issues/386#issuecomment-7397486055)）。 |
| `date` | 日付のみを選び、`date.start` に `YYYY-MM-DD` を送ります。 |

各型の任意欄は空ならリクエストから省きます。タイトルと元ページ URL は入力値を検証します。テキスト要素と URL は各2,000文字、複数選択は100件を上限とし、送信 JSON は500 KB以内にします。数式や関連付けなどの対象外プロパティは入力欄にも作成リクエストにも含めません。[Notion リクエスト上限](https://developers.notion.com/reference/request-limits#size-limits)

### 決定（2026-11-30、タイトルリンク案）

**URL 列のない DB での元ページ URL の保存先。** タイトルのテキストに元ページ URL をリンクとして付けます。フォームの画面に固定の説明は出しません（2026-12-08 に削除）。これにより、URL 列のない DB でもプロパティだけで保存できます。実 DB でタイトルにリンクが保持され、開けることは未確認です。[Title の値](https://developers.notion.com/reference/page-property-values#title) · [Rich text のリンク](https://developers.notion.com/reference/rich-text)

## データと実行境界

| 区分 | 契約 |
| --- | --- |
| トークン | `LocalStorageData.notionApiToken?: string`。トークンは Settings が保存・削除し、background が各 API 操作の開始時に `storageLocalGetTyped` で読みます。空欄は未設定とし、不正な型は設定エラーにします。トークンをメッセージ・ログ・同期ストレージに載せません。 |
| フォーム | `LocalStorageData.notionForms?: NotionForm[]`。1件に `id`、`revision`、`name`、`databaseId`、`dataSourceId`、`destinationLabel`、`defaults`（プロパティ ID と型付きの値）、`clipAction: "bookmark"` を保持します。`urlPropertyId` と `defaultUrl` は任意です。URL 列のない保存先では、フォーム編集時に入力した HTTP(S) の URL を `defaultUrl` に保存し、空欄なら省きます。フォーム選択時に Web タブの URL を取得できなければ、登録した `defaultUrl` を初期値に使います。未登録は空配列です。削除・更新は変更対象の revision を照合します。 |
| 入力中の値と結果 | Pane 内に保持します。フォームの初期値や操作履歴への自動保存は行いません。フォーム編集の書き込みは個々の操作を background へ送り、最新配列を読んで対象フォームだけを変更します。フォームの一覧はローカルの変更を購読し、編集中フォームの削除・更新を検知したら再読込を案内します。 |
| ストレージ互換 | 新規キーは optional です。既存データの変換や初期フォームの挿入は不要です。Valibot で読み出し時に検証し、壊れた保存値をユーザーが気付かないうちに空配列へ置き換えません。 |

Notion API 呼び出しは background の `src/background/notion.ts` に集約します。URL はクライアント内部の固定 origin とパスから組み立て、`isAllowedApiOrigin` で確認して fetch します。Notion の origin を許可リスト、manifest の `host_permissions`、CSP の `connect-src` に同じ差分で追加します。トークンを付ける fetch ではリダイレクトを拒否します。Notion メッセージは popup／options の拡張ページから受け付けます。コンテンツスクリプトへの Notion の配線と既存の local ストレージのアクセス範囲の変更は対象外です。[Chrome の拡張機能からの外部通信](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) · [Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage#storage_areas) · [Release / Permission Review](../../../AGENTS.md#release--permission-review)

| runtime action | 入力 → 成功時の応答 |
| --- | --- |
| `notionTestConnection` | なし → bot の識別子と表示名 |
| `notionListDatabases` | なし → `databaseId`・`dataSourceId`・`label` を持つ候補の一覧 |
| `notionGetDatabaseSchema` | `databaseId`・`dataSourceId` → 対応プロパティの ID・名前・型・選択肢 |
| `notionCreatePage` | `formId`・`revision`・編集済みのタイトルと URL・型付きの追加プロパティ値 → `pageId`・`url`。background がローカルのフォームから保存先を決めます。 |
| `notionMutateForm` | 作成・更新・削除のいずれかと操作対象（更新・削除は既存 revision を含む） → 保存後のフォーム一覧。ローカルストレージ専用です。 |

`src/schemas/notion.ts` の Valibot スキーマで外部 JSON を検証し、画面へ渡すデータを最小限に変換します。background は失敗を分類して返し、popup は通信自体の `Result` と、応答内の処理結果を順に判定します。認証エラーとストレージの読み取りエラーは区別します。404 は共有解除と対象消失を区別できないため、両方を案内します。429 と 529 の Retry-After があれば、次の試行が可能な時刻を表示します。保存 POST の送信後に接続が切れた場合、タイムアウト、5xx（明示の過負荷拒否を除く）、または成功応答を解析できない場合は、保存結果が不明です。自動で POST を繰り返しません。503 で `committed_resource_id` が返れば、同じトークンでページを1度取得して結果を確認します。失敗の詳細は UI にプレーンテキストで表示し、ログは HTTP ステータス・エラーコードなどの診断情報に限ります。[Notion のエラー](https://developers.notion.com/reference/status-codes) · [書き込み後の 503](https://developers.notion.com/reference/request-limits#retry-a-write-that-returns-503)

## MVP の範囲

タブのタイトル、URL、利用者が選んだプロパティを、明示操作の後に Notion へ送ります。Clip Action の選択肢は Bookmark のみです。全文 blocks、画像アップロード、スクリーンショット、範囲選択、OAuth、中継サーバー、チーム共有は後続フェーズで扱います。

## 再設計（2026-11-30、おすすめ案で確定）

本家 Save to Notion の実物画面と、本人の実 DB（Web Clips）の着地データを確認したうえでの寄せ。色味や部品の見た目はアプリのデザインシステムを優先し、導線と操作感だけを本家に寄せます。実 DB のプロパティ（status・multi_select・url・rich_text・checkbox）は現行実装で対応済みで、URL 列があるため通常ルートで保存します。

1. フォーム一覧は行全体を1つのボタンにし、右端にシェブロンを置きます。「選択」ボタンは置きません。
2. 入力画面の保存操作は下部固定のバーに置きます。保存中表示（経過時間）はバー内の固定高スロットに出し、表示の有無でボタンの位置を動かしません。
3. 追加プロパティは段階表示にします。タイトルと URL は常時表示し、追加プロパティは「初期値があるもの」と「スキーマ順の先頭3件」を出し、残りは「さらにN件のフィールド」に畳みます。畳んだ先にエラーがある場合は自動で開きます。

フォローアップとして別 Issue に切るもの：select・multi_select・status のチップ型コンボボックス化とクリップ時の新規オプション作成（共有 Select の作り替えと、ページ作成時に新しい選択肢が作られるかの実 DB 確認が前提）、Clip Action への Webpage Content（ページ本文の blocks 保存）の追加。

## 既存ページの上書き（background 処理）

重複検出で見つかった既存ページを、クリップ画面の入力で更新する処理です。background の処理と要求の受け付けだけを実装し、画面（重複検出の画面の「上書きする」）からはまだ呼びません。

### 更新の範囲

第 1 段はプロパティと表紙だけを更新します。`PATCH /v1/pages/{page_id}` に `properties` と、表紙があれば `cover` だけを送ります。`parent`、`erase_content`、`template`、`children` は送らず、ページ本文（ブロック）には触れません。「Web ページ」で上書きしても本文はそのまま残ります。上書きの要求は `blocks` も `allowDuplicate` も持ちません。

`PATCH` は送ったプロパティだけを更新し、送らなかったプロパティの値は変えません。配列（multi_select・files）は配列全体を置き換えます。タグ（multi_select）は和集合にせず、クリップ画面で選んだ値に置き換えます。

### 送る列と送らない列

検証は作成と同じ規則で入力の全体に対して行います（型、選択肢、必須列、500KB の上限）。そのうえで、実際に送る列を次に絞ります。

| 列 | 扱い |
| --- | --- |
| 表紙 | 送る |
| タイトル | 送る。ただしフォームの固定タイトル（`defaults` のタイトル）と同じ値なら、ほかの固定値と同じく送らない |
| 元ページの URL を入れる列 | 送らない。再検出の照合に使った列で、すでに一致している値だからです。検出の直後に Notion 側で URL が変えられても、古い URL を書き戻しません |
| フォームの固定値（`defaults`）と同じ値の列 | 送らない。Notion で手直しした値（ステータスなど）を戻さないため |
| 固定値と違う値の列（ページから取った値、クリップ画面で人が変えた値、保存時に選ぶ列） | 送る |
| 空の値、チェックを外したチェックボックス | 送らない（作成と同じ規則） |

送る列がなく表紙もないときは `PATCH` を送らず、再検出で見つけたページの ID と URL を成功として返します。固定値かどうかは保存済みのフォームの `defaults` と、要求の `values` を background で突き合わせて決めます。popup が「触った列」を申告する項目は設けません。multi_select は並び順を無視して比べます。

### 手順

1. 保存済みのフォームの `revision` と、保存先の `connectionId` を確認します。違えば `stale-form`、`stale-connection` を返します。
2. 保存先の列定義を取得し、入力を検証して本体を組み立てます。元ページの URL を入れる列（`urlPropertyId`）がないフォームは `invalid-request` です。
3. 同じ照会を再実行し、要求の `pageId` を探します。表示用の先頭 5 件の制限は使わず、1 回に 100 件を取り、見つからなければ `next_cursor` をたどって最大 5 回の照会で探します。最後の結果まで見て対象がなければ、`PATCH` を送らずに `page-not-found` を返します。5 回で終わらないとき、または続きがあるのにカーソルがないときは、判断できないので `invalid-response` に `step: "existing-pages"` を付けて返します。照会に失敗したときも同じ印を付け、`PATCH` は送りません。
4. `PATCH /v1/pages/{pageId}` を 1 回だけ送ります。自動では再送しません。
5. 応答の `id` と `parent.data_source_id` を、作成と同じ検証（`parseCreatedPage`）で照合します。一致しなければ書き込みは済んでいるので `unknown-outcome` にします。

成功したときだけ、`notionLastFormId` と `notionSiteForms`（`sourceUrl` があるとき）を作成と同じ規則で記録します。

### エラー種別

| 事象 | 種別 | 書き込み |
| --- | --- | --- |
| 対象が再検出に含まれない、`PATCH` が 404 | `page-not-found`（新設） | されていない |
| `PATCH` が 403（連携に「コンテンツを更新」の権限がない） | `update-forbidden`（新設） | されていない |
| `PATCH` が 409 | `conflict` | されていない |
| `PATCH` が 429 | `rate-limited` | されていない |
| `PATCH` が 400 | `validation` | されていない |
| `PATCH` が 401 | `unauthorized` | されていない |
| 通信断、5xx（529 を除く）、応答の形式や照合の不一致 | `unknown-outcome` | 不明 |

`forbidden` と `not-found` は保存先を失った印として保存先のキャッシュを消す種別です。ページ単位の 403 と 404 でキャッシュを消さないように、上書きでは別の種別にしています。再検出の照会が返す 403 と 404 は、保存先の問題なので従来の `forbidden` と `not-found` のままです。作成の 503 にある `committed_resource_id` の確認は上書きでは行いません。

### 要求の受け付け

`notionOverwritePage` は拡張ページ（`popup.html` / `options.html`）専用です。`NotionRequestSchema` の `strictObject` で検証し、`version` も必須です。余計なキーは `invalid-request` で拒否します。Notion 系のアクションは `RUNTIME_GUARDS` を通らず、`src/background/runtime.ts` で送信元とスキーマを検証してから handler に渡します。

### 残る制約

- 人が固定値と同じ値を選び直しても、固定値と区別できないので送りません。
- 検出から `PATCH` までの間に、Notion 側でほかの列が手で編集されると、その列に送った値で上書きされます。Notion API には条件付きの `PATCH`（更新時刻や版の照合）がないため、防げません。送る列を、固定値でない列に絞ることで影響を小さくしています。
- 検出の直後に URL 列が書き換えられても、URL 列は送らないので、書き戻しません。ただし、そのとき対象は URL が一致しないページになっていて、ほかの列は更新されます。
- 値を空にした列とチェックを外したチェックボックスは送らないので、上書きで Notion 側の値を消すことはできません。
- 本文は更新しません。更新する場合は `erase_content`（API では元に戻せない）か追記かを別に決めます。
