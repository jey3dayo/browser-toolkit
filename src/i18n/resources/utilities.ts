export const clipboard = {
  errors: {
    copyFailed: "コピーに失敗しました",
    emptyContent: "コピーする内容がありません",
    unavailable: "この環境ではクリップボードにコピーできません",
    unknown: "不明なエラーが発生しました",
  },
} as const;

export const createLink = {
  copy: "コピー",
  description:
    "現在のタブの URL を選んだ形式でコピーできます（タイトルと URL は編集できます）。",
  errors: {
    clipboardUnavailable: "この環境ではクリップボードにコピーできません",
    copyFailed: "コピーに失敗しました",
    emptyContent: "コピーする内容がありません",
    emptyUrl: "URL を入力してください",
    formatSave: "形式の保存に失敗しました",
    qrGeneration: "QRコードの生成に失敗しました",
  },
  fields: {
    format: "形式",
    title: "タイトル",
    url: "URL",
  },
  panels: {
    preview: "プレビュー",
    qrCode: "QRコード",
  },
  qrCode: "QRコード",
  success: {
    copied: "コピーしました",
  },
  tabUnavailable: "このタブはリンク情報の自動取得に対応していません。",
  title: "リンク作成",
} as const;

export const linkFormat = {
  bbcode: "BBCode",
  github: "GitHub（#番号 + タイトル）",
  html: "HTML <a>",
  markdown: "Markdown",
  org: "Org-mode",
  text: "テキスト（タイトル + URL）",
  url: "URL",
} as const;

export const qrCodeOverlay = {
  close: "閉じる",
  errors: {
    generation: "QRコードの生成に失敗しました",
  },
  title: "QRコード",
} as const;

export const templates = {
  copyFallbackSuccess: "テンプレートをコピーしました",
} as const;

export const templatesPane = {
  contentPlaceholder: "内容（例: LGTM :+1:）",
  description: "右クリックメニューから定型文を貼り付けられます。",
  empty: "テンプレートが登録されていません",
  errors: {
    contentRequired: "内容を入力してください",
    deleteFailed: "削除に失敗しました",
    duplicateTitle: "同じタイトルのテンプレートがすでにあります",
    reorderFailed: "並び替えの保存に失敗しました",
    resetFailed: "デフォルトに戻せませんでした",
    saveFailed: "保存に失敗しました",
    targetNotFound: "編集対象のテンプレートが見つかりません",
    titleRequired: "タイトルを入力してください",
  },
  hiddenDescription: "非表示にしたテンプレートはメニューに表示されません。",
  new: "新規追加",
  success: {
    added: "追加しました",
    deleted: "削除しました",
    reordered: "並び替えを保存しました",
    reset: "デフォルトに戻しました",
    updated: "更新しました",
  },
  title: "テキストテンプレート",
  titlePlaceholder: "タイトル（例: LGTM）",
  visibleAria: "{{title}}を表示",
} as const;
