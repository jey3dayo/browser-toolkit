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
    rulesToRemoveEmpty: "(なし)",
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
    patternRequired: "パターンを入力してください",
    purgeFailed: "読めないルールの削除に失敗しました",
    saveFailed: "保存に失敗しました",
  },
  info: {
    duplicate: "既に同じパターンが登録されています",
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
  description: "選択したテキストを検索エンジンで検索できます。",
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
    resetFailed: "リセットに失敗しました",
    saveFailed: "保存に失敗しました",
    urlTemplateRequired: "URLテンプレートを入力してください",
  },
  info: {
    duplicate: "既に同じ名前の検索エンジンが存在します",
  },
  namePlaceholder: "検索エンジン名（例: Google）",
  success: {
    added: "追加しました",
    deleted: "削除しました",
    reordered: "並び替えを保存しました",
    reset: "デフォルトに戻しました",
  },
  title: "検索エンジン",
  urlTemplateHint:
    "URLテンプレートには {{query}} を含めてください。必要に応じて {url} と {title} も使えます。",
} as const;

export const searchGroups = {
  cancelName: "取消",
  collapseAria: "{{name}}を折りたたみ",
  description: "複数の検索エンジンをまとめて実行できます。",
  editAria: "{{name}}を編集",
  empty: "グループが登録されていません",
  enableAria: "{{name}}を有効化",
  errors: {
    addFailed: "追加に失敗しました",
    deleteFailed: "削除に失敗しました",
    enginesNotLoaded: "検索エンジンが読み込まれていません",
    max: "グループは最大{{count}}個までです",
    minEngine: "少なくとも1つの検索エンジンが必要です",
    nameRequired: "グループ名を入力してください",
    reorderFailed: "並び替えの保存に失敗しました",
    resetFailed: "リセットに失敗しました",
    saveFailed: "保存に失敗しました",
    updateFailed: "更新に失敗しました",
  },
  example: "例: 「日用品系」グループでAmazon、楽天、価格.comなどを一括検索",
  expandAria: "{{name}}を展開",
  includeEngineAria: "{{group}}に{{engine}}を含める",
  info: {
    duplicate: "既に同じ名前のグループが存在します",
  },
  namePlaceholder: "グループ名（例: 日用品系）",
  saveName: "保存",
  success: {
    added: "追加しました",
    deleted: "削除しました",
    reordered: "並び替えを保存しました",
    reset: "デフォルトに戻しました",
  },
  title: "まとめて検索",
} as const;

export const homeSearch = {
  enginesLegend: "検索エンジン",
  groupsLegend: "まとめて検索",
  label: "検索語",
  openFailed: "検索を開けませんでした",
  placeholder: "検索語を入力（Enter で先頭のエンジンを開く）",
} as const;
