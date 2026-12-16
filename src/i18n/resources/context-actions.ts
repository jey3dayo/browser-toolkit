export const actions = {
  editor: {
    clear: "クリア",
    eventHelpAria: "種類の説明",
    eventHelpDescription:
      "event は日時・場所・概要などを抽出し、カレンダー登録用の形式で返します。text はプロンプトに従って要約や翻訳などを行います。",
    eventHelpTitle: "event とは",
    kind: "種類",
    newAction: "新規作成",
    prompt: "プロンプト",
    target: "対象",
    title: "アクション編集",
    titleField: "タイトル",
  },
  errors: {
    deleteFailed: "削除に失敗しました",
    notFound: "アクションが見つかりません",
    promptRequired: "プロンプトを入力してください",
    resetFailed: "デフォルトに戻せませんでした",
    saveFailed: "保存に失敗しました",
    titleRequired: "タイトルを入力してください",
  },
  kind: {
    event: "イベント",
    text: "テキスト",
  },
  output: {
    copy: "コピー",
    defaultTitle: "出力",
    empty: "アクションを実行すると結果がここに表示されます",
    running: "実行中…",
  },
  reorder: {
    description:
      "ドラッグ&ドロップで並び替えできます。右クリックメニューの順序に反映されます。",
    empty: "アクションがありません",
    saved: "並び替えを保存しました",
    saveFailed: "並び替えの保存に失敗しました",
    title: "並び順編集",
  },
  success: {
    completed: "完了しました",
    deleted: "削除しました",
    reset: "デフォルトに戻しました",
    saved: "保存しました",
  },
  target: {
    copiedAriaLabel: "コピーしました",
    copyTextAriaLabel: "テキストをコピー",
    omitted: "（以下省略）",
    pageTitle: "ページ本文",
    selectionTitle: "選択したテキスト",
    source: "使用元: {{source}}",
    truncated: "長文のため先頭4,000文字のみ表示",
  },
  templateVars: "テンプレート変数:",
} as const;

export const calendarPane = {
  artifacts: {
    description: "概要:",
    icsFailed: ".ics の生成に失敗しました",
    invalidDate:
      "日時の解析に失敗しました（Googleカレンダーリンクを生成できません）",
    location: "場所: {{location}}",
    time: "日時: {{time}}",
    title: "タイトル: {{title}}",
  },
  description:
    "選択したテキストからイベントを抽出します。ページ本文を使う場合は、AI に送信する前に確認します。",
  errors: {
    clipboardUnavailable: "この環境ではクリップボードにコピーできません",
    copyFailed: "コピーに失敗しました",
    googleCalendarUrlFailed:
      "予定の日時を読み取れず、Google カレンダーの登録リンクを作成できませんでした。日時を含むテキストを選んで、もう一度抽出してください。",
    icsDownloadFailed: ".ics のダウンロードに失敗しました",
    icsGenerationFailed:
      ".ics を作成できませんでした。予定の日時を含むテキストを選んで、もう一度抽出してください。",
    saveFailed: "保存に失敗しました",
    targetRequired: "登録先を1つ以上選択してください",
  },
  eventOutputTitle: "イベント内容",
  googleCalendar: "Googleカレンダー",
  outputTitle: "出力",
  run: "抽出する",
  running: "抽出中…",
  success: {
    completed: "完了しました",
    copied: "コピーしました",
    downloaded: "ダウンロードしました",
    saved: "保存しました",
  },
  target: "登録先",
} as const;

export const history = {
  clearAll: "全削除",
  description: "直近20件のアクション実行結果を保存します。",
  empty: "履歴がありません",
  errors: {
    clearFailed: "履歴の削除に失敗しました",
    copyFailed: "コピーに失敗しました",
    saveFailed: "履歴の保存に失敗しました",
  },
  success: {
    cleared: "履歴を削除しました",
    copied: "コピーしました",
  },
  title: "アクション履歴",
} as const;

export const overlay = {
  actions: {
    copy: "コピー",
    openGoogleCalendar: "Googleカレンダーに登録",
    openSettings: "設定を開く",
  },
  chat: {
    assistant: "AI",
    inputLabel: "フォローアップの質問",
    jumpToLatest: "最新の応答へ移動",
    placeholder: "質問を入力（Enter で送信、Shift+Enter で改行）",
    send: "フォローアップを送信",
    thinking: "考え中…",
    transcriptLabel: "フォローアップの会話履歴",
    user: "あなた",
  },
  close: {
    description: "オーバーレイを閉じます。",
  },
  event: {
    fields: {
      datetime: "日時",
      description: "概要",
      location: "場所",
      title: "タイトル",
    },
  },
  fallback: {
    emptyResult: "結果が空でした",
    failed: "処理に失敗しました",
  },
  hints: {
    processingMayTakeSeconds: "処理に数秒かかることがあります。",
  },
  markdown: {
    description: "Markdown表示とシンプル表示を切り替えます。",
    title: "表示切り替え",
    toMarkdown: "Markdown表示に切り替え",
    toSimple: "シンプル表示に切り替え",
  },
  pin: {
    description: "右上に固定します。もう一度クリックすると解除されます。",
    pinAriaLabel: "右上に固定",
    title: "ピン留め",
    unpinAriaLabel: "右上の固定を解除",
  },
  selectionText: "選択したテキスト",
  source: {
    page: "ページ本文",
    selection: "選択範囲",
  },
  status: {
    elapsedMinutes: "{{minutes}}分{{seconds}}秒",
    elapsedSeconds: "{{seconds}}秒",
    error: "エラー",
    loading: "処理中…",
  },
  theme: {
    description: "自動・ライト・ダークを順に切り替えます。",
    title: "テーマ切り替え",
  },
} as const;
