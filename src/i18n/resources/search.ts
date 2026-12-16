export const searchBlocklist = {
  countBar: {
    hide: "非表示にする",
    reveal: "表示",
    summary: "{{count}}件のサイトを非表示にしました",
  },
  description:
    "検索結果から非表示にしたいサイトをパターンで登録できます（例: example.com）。この端末のみに保存され、同期されません。",
  dialog: {
    blockAction: "ブロック",
    cancelAction: "キャンセル",
    detailsEngine: "検索エンジン",
    detailsTitle: "詳細",
    detailsTitleField: "タイトル",
    detailsUrl: "URL",
    hostnameFallback: "このサイト",
    openSettingsAria: "検索結果ブロックの設定を開く",
    rulesToAdd: "追加するルール",
    rulesToAddPlaceholder: "1行につき1件のパターンを入力",
    rulesToRemove: "解除するルール",
    rulesToRemoveEmpty: "（なし）",
    titleBlock: "このサイトをブロック",
    titleUnblock: "このサイトのブロックを解除",
    triggerAria: "この検索結果をブロック",
    unblockAction: "解除する",
  },
  empty: "まだルールが登録されていません",
  errors: {
    addFailed: "追加に失敗しました",
    corrupted:
      "ルールデータが壊れているか上限を超えています。一覧を確認してください。",
    corruptedCount:
      "{{count}}件のルールが読み取れず、検索結果には適用されていません。一覧に表示されるルールは削除するか正しいパターンへ修正してください。一覧に表示されないルールは一括削除で取り除けます。",
    deleteFailed: "削除に失敗しました",
    hostRequired: "ホストを含むパターンを入力してください",
    hostWildcardFormat:
      "ホストのワイルドカードは *.example.com 形式のみ対応しています",
    invalidSchemeFormat: "スキームを含む形式で解釈できませんでした",
    pathFormat: "パスは / から始まる形式で入力してください",
    patternRequired: "パターンを入力してください",
    patternTooLong: "パターンは{{max}}文字以内で入力してください",
    portUnsupported: "ポート指定は未対応です",
    purgeFailed: "読めないルールの削除に失敗しました",
    regexUnsupported: "正規表現ルールは v1 未対応です",
    saveFailed: "保存に失敗しました",
    schemeUnsupported: "スキームは http/https のみ対応しています",
    tooManyRules: "ルール件数が上限({{max}}件)を超えています",
    tooManyWildcards: "ワイルドカード(*)は{{max}}個までです",
    userInfoUnsupported: "ユーザー情報を含むパターンは未対応です",
  },
  info: {
    duplicate: "同じパターンがすでに登録されています",
  },
  listAria: "登録済みブロックルール",
  purgeCorrupted: "読めないルールを一括削除",
  success: {
    added: "追加しました",
    deleted: "削除しました",
    purged: "読めないルールを削除しました",
    updated: "更新しました",
  },
} as const;

export const searchEngines = {
  description: "検索エンジンを登録すると、右クリックメニューから検索できます。",
  empty: "検索エンジンが登録されていません",
  enableAria: "{{name}}を有効化",
  encoding: "エンコーディング",
  errors: {
    addFailed: "追加に失敗しました",
    deleteFailed: "削除に失敗しました",
    max: "検索エンジンは最大{{count}}個までです",
    nameRequired: "検索エンジン名を入力してください",
    queryRequired: "URLテンプレートに {query} を含めてください",
    reorderFailed: "並び替えの保存に失敗しました",
    resetFailed: "デフォルトに戻せませんでした",
    saveFailed: "保存に失敗しました",
    urlTemplateRequired: "URLテンプレートを入力してください",
  },
  info: {
    duplicate: "同じ名前の検索エンジンがすでに登録されています",
  },
  namePlaceholder: "新しい検索エンジン名（例: Wikipedia）",
  success: {
    added: "追加しました",
    deleted: "削除しました",
    reordered: "並び替えを保存しました",
    reset: "デフォルトに戻しました",
  },
  urlTemplateHint:
    "URLテンプレートには {{query}} を含めてください。必要に応じて {url} と {title} も使えます。",
  urlTemplatePlaceholder:
    "URLテンプレート（例: https://ja.wikipedia.org/w/index.php?search={query}）",
} as const;

export const searchGroups = {
  cancelName: "キャンセル",
  collapseAria: "{{name}}の検索エンジンを隠す",
  description:
    "複数の検索エンジンをグループにまとめ、右クリックメニューから一度に検索できます。",
  disabledEngines:
    "{{names}} は無効です。「検索エンジン」で有効にしてください。",
  editAria: "{{name}}の名前を変更",
  empty: "グループが登録されていません",
  enableAria: "{{name}}を有効化",
  enginesLabel: "このグループに含める検索エンジン",
  errors: {
    addFailed: "追加に失敗しました",
    deleteFailed: "削除に失敗しました",
    enginesNotLoaded: "検索エンジンが読み込まれていません",
    max: "グループは最大{{count}}個までです",
    minEngine: "グループには1つ以上の検索エンジンが必要です",
    nameRequired: "グループ名を入力してください",
    reorderFailed: "並び替えの保存に失敗しました",
    resetFailed: "デフォルトに戻せませんでした",
    saveFailed: "保存に失敗しました",
    updateFailed: "更新に失敗しました",
  },
  expandAria: "{{name}}の検索エンジンを表示",
  includeEngineAria: "{{group}}に{{engine}}を含める",
  info: {
    duplicate: "同じ名前のグループがすでにあります",
  },
  namePlaceholder: "新しいグループ名（例: 調べ物）",
  noEnabledEngines:
    "右クリックメニューに表示するには、グループに有効な検索先が必要です。",
  openFailed: "開けなかった検索先",
  saveName: "保存",
  success: {
    added: "追加しました",
    deleted: "削除しました",
    reordered: "並び替えを保存しました",
    reset: "デフォルトに戻しました",
  },
  usageHint:
    "グループをクリックすると、含める検索エンジンを選べます。OFFにしたグループは表示されません。",
} as const;
