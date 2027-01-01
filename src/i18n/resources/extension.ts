import { api } from "@/i18n/resources/api";

export const background = {
  actionExecutor: {
    emptyPrompt: "プロンプトが空です",
  },
  api,
  contextActions: {
    actionFailedTitle: "{{title}}に失敗しました",
    actionMissing:
      "アクションが見つかりません（ポップアップの「アクション」タブで保存し直してください）",
    calendarFailedTitle: "カレンダー登録に失敗しました",
    calendarInitialTitle: "カレンダー登録（{{source}}）",
    calendarTargetMissing:
      "カレンダー登録先が未選択です（ポップアップの「カレンダー」タブで設定してください）",
    selectionPrefix: "選択範囲:\n{{text}}",
    source: {
      page: "ページ本文",
      selection: "選択範囲",
    },
    summarizeFailed: "要約に失敗しました",
  },
  copyTitleLink: {
    badgeTitle:
      "{{appName}}: このページではコピーできません\n{{pageLabel}}\n（ポップアップ「リンク作成」からコピーできます）",
    copied: "コピーしました",
    copyFailed: "コピーに失敗しました",
    emptyContent: "コピーする内容がありません",
    fallbackHint: "ポップアップの「リンク作成」タブからコピーできます。",
    fallbackPage: "このページ",
    fallbackSecondary:
      "自動コピーに失敗しました。上のボタンでコピーしてください。",
    title: "タイトルとリンクをコピー",
  },
  debug: {
    clearFailed: "デバッグログのクリアに失敗しました",
    downloadFailed: "デバッグログのダウンロードに失敗しました",
    getLogsFailed: "デバッグログの取得に失敗しました",
    statsFailed: "デバッグログ統計の取得に失敗しました",
  },
  geminiResearch: {
    copyFallbackSuccess:
      "Geminiへの自動入力に失敗したため、プロンプトをコピーしました",
  },
  messaging: {
    pageUnavailable: "このページでは実行できません（{{message}}）",
  },
  notionClip: {
    popupNotOpened:
      "ポップアップを自動で開けませんでした。ツールバーの Browser Toolkit アイコンを押すと、このページのクリップ画面が開きます。",
    popupNotOpenedTitle: "Notion に保存",
  },
  qrCode: {
    displayFailed: "QRコードの表示に失敗しました",
    missingUrl: "このページのURLを取得できませんでした",
    pageUnavailable: "このページではQRコードを表示できませんでした",
    reloadAndRetry: "ページを再読み込みしてから、もう一度お試しください。",
    unavailableTitle: "QRコードを表示できません",
  },
  runtime: {
    actionFailed: "アクションの実行に失敗しました",
    actionFailedTitle: "{{title}}に失敗しました",
    actionMissing:
      "アクションが見つかりません（ポップアップの「アクション」タブで保存し直してください）",
    chatFailed: "チャット応答に失敗しました",
    eventSummaryFailed: "イベント要約に失敗しました",
    forbiddenSender: "この画面からは実行できない操作です",
    invalidRequest: "リクエストの形式が正しくありません",
    openSettingsFailed: "設定画面を開けませんでした",
    tokenHint:
      "API トークンや ChatGPT プランが未設定の場合は、設定画面で設定してください。",
    tokenTestFailed: "トークン確認に失敗しました",
    unknownAction: "不明なアクションです",
  },
  storage: {
    quotaFallbackMessage:
      "設定データが上限を超えたため、この端末のみ（非同期）に保存しました。",
    quotaMessage:
      "設定データが上限を超えたため（{{key}}: {{sizeKB}}KB）、この端末のみ（非同期）に保存しました。",
    quotaTitle: "ストレージ制限",
  },
} as const;

export const common = {
  add: "追加",
  cancel: "キャンセル",
  close: "閉じる",
  copy: "コピー",
  delete: "削除",
  dragRowToReorder: "「{{name}}」をドラッグして並び替え",
  dragToReorder: "ドラッグして並び替え",
  edit: "編集",
  listLoadFailed: "一覧を読み込めませんでした。",
  listLoading: "一覧を読み込んでいます…",
  reload: "再読み込み",
  resetToDefaults: "デフォルトに戻す",
  save: "保存",
  unknownError: "不明なエラー",
} as const;

export const content = {
  messageHandlers: {
    copyFailed: "コピーに失敗しました",
    pasteTemplateFailed: "テンプレートの貼り付けに失敗しました",
  },
  overlay: {
    chatFailed: "チャット応答に失敗しました",
    chatResponseFailed: "応答の取得に失敗しました",
    errorPrefix: "エラー: {{message}}",
  },
  summaryTarget: {
    omitted: "(以下略)",
  },
} as const;

export const contextMenu = {
  batchSearch: "まとめて検索",
  calendar: "カレンダー登録",
  copyTitleLink: "タイトルとリンクをコピー",
  geminiResearch: "Geminiで要約",
  qrCode: "QRコードを表示",
  search: "検索",
  settings: "設定",
  templates: "テンプレートを貼り付け",
} as const;

export const debug = {
  clear: "クリア",
  description: "開発者向けのデバッグ機能です",
  disabledDescription: "OFFの場合は、通常のconsole.logのように動作します。",
  download: "ダウンロード",
  emptyLogs: "（ログはありません）",
  enabledDescription:
    "ONにすると、デバッグログをストレージに保存しファイルとしてダウンロードできます。",
  errors: {
    loadFailed: "ログの読み込みに失敗しました",
    saveFailed: "保存に失敗しました",
    statsLoadFailed: "ログ統計の読み込みに失敗しました",
  },
  logActions: "ログ操作",
  logContent: "ログ内容",
  mode: "デバッグモード",
  modeToggle: "デバッグモードを有効にする",
  searchBlocklist: {
    blockedCount: "ブロック件数",
    detectedCount: "検出件数",
    empty: "対象のタブでは検索結果ブロックが動作していません",
    engineId: "エンジン",
    loading: "確認中です…",
    noSearchTab: "Google 検索結果のタブが開いていません",
    ruleRevision: "ルール世代",
    title: "検索結果ブロック診断",
    unavailable: "取得できませんでした",
  },
  showLogs: "ログを表示",
  stats: "ログ件数: {{entryCount}} / 1000（サイズ: {{sizeKB}}KB）",
  success: {
    cleared: "クリアしました",
    downloaded: "ダウンロードしました",
    saved: "保存しました",
  },
} as const;

export const navigation = {
  actions: "アクション",
  calendar: "カレンダー",
  createLink: "リンク作成",
  history: "履歴",
  historyAria: "アクション履歴",
  home: "Notion 保存",
  searchBlocklist: "検索ブロック",
  searchEngines: "検索エンジン",
  searchGroups: "まとめて検索",
  settings: "設定",
  table: "サイト別機能",
  templates: "テンプレート",
} as const;

export const notifications = {
  chatgptPlanAvailable: "ChatGPT プランを利用できます",
  chatgptSignedIn: "ChatGPT にサインインしました",
  chatgptSignInFailed: "ChatGPT へのサインインに失敗しました",
  copyFailed: "コピーに失敗しました",
  copySuccess: "コピーしました",
  downloadFailed: "ダウンロードに失敗しました",
  downloadSuccess: "ダウンロードしました",
} as const;

export const popup = {
  actions: {
    invalidBackgroundResponse: "バックグラウンドの応答が不正です",
    invalidResultFormat: "結果の形式が不正です",
  },
  copyTitleLinkRecovery: {
    failed: "このページでは自動コピーできませんでした。",
    hint: "このポップアップ「リンク作成」からコピーできます。",
    title: "タイトル: {{title}}",
    url: "URL: {{url}}",
  },
  currentTabReadFailed: "現在のタブの情報を取得できませんでした。",
  currentTabReading: "現在のタブの情報を確認しています…",
  currentTabUnavailable:
    "対象ページを開いて、ポップアップを開き直してください。",
  retryTabRead: "タブ情報を再取得",
  runtime: {
    backgroundSendFailed: "バックグラウンドへのメッセージ送信に失敗しました",
    diagnosticMissing: "診断結果を取得できませんでした",
    extensionRequired: "拡張機能として開いてください（chrome-extension://...）",
    localReadFailed: "ローカルストレージの読み込みに失敗しました",
    localRemoveFailed: "ローカルストレージの削除に失敗しました",
    localSaveFailed: "ローカルストレージの保存に失敗しました",
    openOptionsFailed: "設定ページを開けませんでした",
    reloadFailed: "タブの再読み込みに失敗しました",
    searchTabsReadFailed: "検索結果タブの取得に失敗しました",
    syncReadFailed: "同期ストレージの読み込みに失敗しました",
    syncSaveFailed: "同期ストレージの保存に失敗しました",
    tabReadFailed: "タブ情報の取得に失敗しました",
    tabSendFailed: "タブへのメッセージ送信に失敗しました",
  },
  summaryTarget: {
    activeTabMissing:
      "対象の Web ページを表示して、ポップアップを開き直してください。",
    cancel: "キャンセル",
    checking: "対象を確認中…",
    confirmCalendarPageDescription:
      "抽出のため、本文・タイトル・URL を設定中の AI に送信します。カレンダーへの登録は抽出後に操作できます。",
    confirmPageDescription:
      "本文を設定中の AI に送信します。アクションによってページのタイトルや URL も含まれます。",
    confirmPageTitle: "ページ本文を AI に送信しますか？",
    documentCheckTimedOut:
      "対象ページの応答がありません。ページの読み込みを確認して、もう一度実行してください。",
    emptyText:
      "ページに送信できる本文がありません。テキストを選択して再試行してください。",
    fetchFailed:
      "対象テキストを読み取れませんでした。テキストを選択し直して実行してください。",
    loading: "ページの読み込みが終わってから、もう一度実行してください。",
    moreUrl: "スクロールして URL の全文を確認できます。",
    pageUrl: "対象ページの URL",
    reloadPage: "ページを再読み込みしてください。",
    sendPage: "本文を送信",
    tabLookupFailed:
      "現在のタブの情報を取得できませんでした。同じ操作をもう一度実行してください。",
    targetChanged:
      "対象ページが変わりました。新しい対象で実行し直してください。",
    targetReadTimedOut:
      "対象テキストを取得できませんでした。ページの読み込みを確認して、もう一度実行してください。",
    waitingForResult: "結果を待っています。",
  },
  tokenGuard: {
    loadFailed: "AI設定の読み込みに失敗しました。",
    missingToken: "API トークンまたは ChatGPT プランが未設定です",
    openSettings: "→ 設定を開く",
  },
} as const;

export const settings = {
  apiToken: "{{provider}} API トークン",
  apiTokenGeneric: "API トークン",
  auth: "認証",
  chatgpt: {
    errors: {
      failedFallback: "サインインに失敗しました",
    },
    failedTitle: "サインインできませんでした",
    legend: "ChatGPT プラン",
    loading: "確認中です…",
    manageUsage: "利用状況を管理",
    manageUsageLabel: "利用状況を管理（新しいタブで開く）",
    openingBrowser: "ブラウザを開いています…",
    pendingTitle: "ブラウザでサインインを続けてください",
    readFailedTitle: "アカウントの状態を確認できませんでした",
    reopenSignIn: "サインイン画面を開く",
    retryAuth: "状態を再確認",
    retrySignIn: "もう一度サインイン",
    signedInHint: "利用状況と上限は ChatGPT の設定で管理できます。",
    signedInTitle: "ChatGPT プランを使用中",
    signedOutDescription:
      "API キーの代わりに、ChatGPT（Plus / Pro）の利用枠で AI 機能を使います。",
    signIn: "ChatGPT で続行",
    signOut: "サインアウト",
    signOutRevokeUnconfirmed:
      "サインアウトしました。OpenAI 側での失効は確認できなかったため、必要なら ChatGPT の設定から接続を解除してください。",
    signOutSuccess: "サインアウトしました",
    testConnection: "接続テスト",
  },
  connectionTestDiscarded:
    "プロバイダーの切替により、進行中の接続テストの結果表示を取り消しました。",
  customPrompt: "追加指示",
  customPromptLegend: "追加指示（オプション）",
  debugSection: "デバッグ",
  description: "AI設定はこの端末のみに保存され、同期されません。",
  errors: {
    connectionRequiresReload: "設定の再読み込みが必要です。",
    deleteFailed: "削除に失敗しました",
    invalidBackgroundResponse: "バックグラウンドの応答が不正です",
    loadFailed:
      "端末に保存されたAI設定を読み込めませんでした。再読み込みしてください。",
    modelReloadRequired:
      "モデルを変更するには、保存済みの設定を再読み込みしてください。",
    modelSaveFailed:
      "モデルを保存できなかったため、元の選択に戻しました。もう一度選択してください。",
    providerChanged:
      "保存済みのプロバイダーが変更されました。設定画面を開き直してから接続をテストしてください。",
    providerMismatch:
      "別の画面で保存済みのプロバイダーが変更されました。設定を再読み込みしてください。",
    providerSaveFailed:
      "{{attempted}}への切替を保存できなかったため、{{restored}}に戻しました。もう一度選択してください。",
    reloadDiscardsToken: "再読み込みすると、入力中のトークンは破棄されます。",
    saveFailed: "保存に失敗しました",
    tokenLoadFailed:
      "{{attempted}}のトークンを読み込めなかったため、{{restored}}に戻しました。もう一度選択してください。",
    tokenTestFailed: "{{provider}}の接続テストに失敗しました。",
  },
  hideToken: "トークンを隠す",
  model: "モデル",
  modelUnknown: "未確定",
  notion: {
    addBlock: "ブロックを追加",
    addField: "フィールドを追加",
    blockLimit: "追加できるブロックは {{count}} 件までです。",
    blockPosition: "入れる場所",
    blockPositionAfter: "本文の後",
    blockPositionBefore: "本文の前",
    blockRow: "ブロック {{index}}（{{type}}）",
    blocks: "ページに入れるブロック",
    blocksHint:
      "クリップしたページの本文の前後に、決まった内容を差し込みます。例：末尾に出典リンクを入れる、先頭に区切り線を入れる。",
    blockText: "テキストの内容",
    blockTextError: "テキストを2,000文字以内で入力してください。",
    blockUrl: "URL",
    cancel: "キャンセル",
    changeDestination: "保存先を変更",
    checkingCreatedDestination: "保存先を確認中",
    chooseUrlProperty: "URL 列を選択",
    clearDestinationSearch: "検索をクリア",
    clipAction: "内容",
    clipForm: "このフォームでクリップ",
    clipNamedForm: "「{{name}}」でクリップ",
    clipSource: "元のタブは「{{title}}」（{{url}}）です。",
    clipSourceWithoutTitle: "元のタブは {{url}} です。",
    columnDestination: "Notion の列",
    columnValue: "入れる値",
    completeNewForm:
      "各列に入れる値を確認し、「フォームを保存」を押してください。",
    connected: "{{name}} に接続できました。",
    connectedWithoutName: "Notion に接続できました。",
    connecting: "接続を確認中",
    connectionSettings: "連携トークンの設定",
    connectionTestHint:
      "接続テストではトークンが使えるかを確認します。保存先を使うには、Notion でデータベースを開き、右上の「•••」から連携を追加してください。",
    content: "本文",
    contentImage: "本文の先頭に置く画像",
    contentImageNone: "なし",
    contentPaused:
      "「リンクのみ」では本文を保存しません。「Web ページ」を選ぶと、この設定で保存します。",
    deleteConfirm: "「{{name}}」を削除しますか？",
    deleteForm: "「{{name}}」を削除",
    destination: "保存先",
    destinationChanges:
      "保存先を変更すると、次の割当や固定値が消えます。{{fields}}",
    destinationIncomplete:
      "一部の保存先を取得できませんでした。再取得してください。",
    destinationMissingHint:
      "保存先が一覧に出ないときは、Notion でそのデータベースに連携を追加して「再取得」を押してください。",
    destinationNoMatch: "検索に一致する保存先がありません。",
    destinationResolving: "残りの保存先を確認しています…",
    destinationSearching: "保存先を検索しています…",
    detectExistingPages: "既存ページを検出",
    detectionHint:
      "保存の前に、元ページの URL が同じページを保存先から探します。見つかったときは保存せず、既存ページを示します。",
    detectionNeedsUrlColumn: "検出には URL 列の割当が必要です。",
    detectionTurnsOnWithUrlColumn: "URL 列を割り当てると検出が有効になります。",
    editForm: "「{{name}}」を編集",
    editFormMissing:
      "編集するフォームが見つかりません。削除された可能性があります。",
    editorEdit: "フォームを編集",
    emptyForms:
      "フォームはまだありません。フォームは、保存先のデータベースと、各列に入れる値の組み合わせです。",
    fieldSource: "「{{name}}」の値の取得元",
    firstForm: "最初のフォームを作成",
    formCreated: "「{{name}}」を作成しました",
    formCreatedWithoutName: "フォームを作成しました",
    formSettings: "フォーム設定",
    forms: "フォーム",
    heading: "Notion",
    mappings: "フィールド",
    menu: {
      edit: "値を編集",
      hidden: "クリップ画面で非表示",
      hiddenUnavailable: "「保存時に選択する」の列は非表示にできません",
      remove: "フィールドを外す",
      removeBlock: "ブロックを外す",
      replace: "別のフィールドに差し替え",
      required: "必須",
    },
    newForm: "新規フォーム",
    noDestinations:
      "選べる保存先がありません。保存先のデータベースを Notion で開き、右上の「•••」から連携を追加して、「再取得」を押してください。",
    noInitialValue: "初期値なし",
    pageContentRow: "ページ本文",
    pageContentRowOn: "記事の本文",
    pageTitle: "ページタイトル",
    refresh: "再取得",
    repairDestination: "保存先の確認が必要です",
    retryCreatedDestination:
      "保存先を確認できません。フォーム一覧で保存先を再取得してください。",
    returnToConnectionSettings: "連携トークンの設定に戻る",
    reviewDefaults: "保存先で変更された項目の初期値を見直してください。",
    reviewUrlProperty: "元ページの URL を入れる列を選び直してください。",
    rowEdit: "「{{name}}」の値の編集",
    rowHidden: "非表示",
    rowRequired: "必須",
    rowSettings: "「{{name}}」の設定",
    rowToggle: "「{{name}}」の編集欄",
    savedReopenPopup:
      "保存しました。元の記事のタブに戻って、ポップアップを開き直してください。",
    saveFirst: "変更したトークンを先に保存してください。",
    saveForm: "フォームを保存",
    saveFormFailed: "フォームを保存できませんでした。もう一度お試しください。",
    searchDestination: "保存先を検索",
    setFallback: "取得できないときの値を設定",
    showAllDestinations: "すべての保存先を表示",
    summary: {
      atSave: "保存時に選択",
      coverNone: "なし",
      fallback: "なければ「{{value}}」",
      fixed: "固定値: {{value}}",
      fixedCount: "{{count}} 件の固定値",
      fixedUnset: "固定値（未設定）",
      more: "ほか {{count}} 件",
      none: "クリップ時に入力",
    },
    testConnection: "接続テスト",
    textTitleFallback: "「{{name}}」のタイトル取得失敗時の固定値",
    titleFallback: "取得できない場合のタイトル",
    titleLinkDestination: "タイトルのリンク",
    token: "連携トークン",
    tokenHelp: {
      connectDatabase: "データベースへの接続",
      createIntegration: "内部連携の作成",
      label: "Notion ヘルプ:",
    },
    tokenHint:
      "Notion で内部インテグレーションを作成し、コンテンツの読み取りと挿入を許可して、その API トークンをここに保存します。",
    tokenWriteFailed: "連携トークンを変更できませんでした。",
    tryClip: "クリップ画面で試す",
    tryClipHint:
      "同じウィンドウで最後に表示した Web タブを使います。試したい記事のタブを開いてここに戻り、保存前にタイトルと URL を確認してください。",
    unavailableChoice: "{{field}}（{{option}}）",
    unavailableProperty: "利用できなくなった項目",
    unknownChoice: "利用できなくなった選択肢",
    urlFallback: "取得できない場合の URL",
    urlProperty: "元ページの URL を入れる列",
    valueSource: {
      "at-save": "保存時に選択する",
      atSaveUnavailable: "非表示の列では使えません",
      fixed: "固定値",
      none: "なし",
      page: "ページから取得",
    },
  },
  progress: {
    loading: "AI設定を読み込み中",
    readingToken: "{{provider}}のトークンを読み込み中",
    savingModel: "モデルを保存中",
    savingProvider: "{{provider}}への切替を保存中",
    testingConnection: "{{provider}}の接続を確認中",
    waitingForAuth: "設定を更新中",
  },
  provider: "AIプロバイダー",
  reload: "再読み込み",
  showToken: "トークンを表示",
  success: {
    deleted: "削除しました",
    saved: "保存しました",
    tokenOk: "{{provider}}の接続を確認しました。",
  },
  testToken: "トークン確認",
  theme: "テーマ",
  token: "トークン",
  transfer: {
    confirm: {
      cancel: "キャンセル",
      confirm: "置き換える",
      counts:
        "取り込み後:\n検索エンジン {{engines}}件\nテンプレート {{templates}}件\nNotion フォーム {{forms}}件",
      description:
        "ファイルの内容で設定、保存先、API キーを置き換えます。ファイルにない設定は初期値に戻り、ファイルにない API キーや Notion の連携トークンは削除されます。{{unsaved}}この操作は取り消せません。残しておく場合は、キャンセルして先にエクスポートしてください。",
      fileName: "ファイル: {{name}}",
      title: "現在の設定を置き換えますか？",
      unsaved: "編集中の内容も破棄されます。",
    },
    description: "設定や保存先を JSON ファイルで別の端末に移せます。",
    errors: {
      exportFailed: "設定を書き出せませんでした。もう一度お試しください。",
      invalid: "設定ファイルの形式が正しくありません。",
      invalidData:
        "設定データに壊れた項目があるため書き出せませんでした。該当する設定を確認してください。",
      migration: "設定を移行できませんでした。",
      newer: "新しいバージョンの設定です。拡張機能を更新してください。",
      read: "JSON ファイルを読み込めませんでした。",
      restoreFailed: "設定の復元に失敗しました。現在の設定を確認してください。",
      rolledBack: "設定を取り込めませんでした。元の設定に戻しました。",
      tooLarge:
        "ファイルが大きすぎます。5 MB 以下の設定ファイルを選んでください。",
      unknown: "取り込み結果は不明です。現在の設定を確認してください。",
    },
    export: "エクスポート",
    import: "インポート",
    legend: "設定のエクスポート・インポート",
    progress: {
      exporting: "設定を書き出しています",
      importing: "設定を取り込んでいます",
      validating: "ファイルを確認しています",
    },
    secretHint:
      "ファイルには API キーや Notion の連携トークンが平文で含まれます。第三者と共有しないでください。ChatGPT プランは移行先で再サインインが必要です。",
    success: {
      exportStarted: "設定のダウンロードを開始しました",
      imported: "設定を取り込みました",
    },
  },
} as const;

export const sidebar = {
  menu: "メニュー",
} as const;

export const theme = {
  auto: "自動",
  buttonLabel: "テーマ: {{current}}（クリックで{{next}}へ）",
  dark: "ダーク",
  light: "ライト",
} as const;
