export const notionPane = {
  back: "一覧に戻る",
  chooseForm: "「{{name}}」を選択",
  createForm: "フォームを作成",
  empty: "保存先のフォームを作成してください。",
  errors: {
    conflict: "変更が競合しました。再読み込みしてからお試しください。",
    forbidden: "Notion の権限と保存先の共有設定を確認してください。",
    http: "Notion API の処理に失敗しました。",
    invalidRequest: "入力内容を確認してください。",
    invalidResponse: "Notion の応答を読み取れませんでした。",
    network: "Notion に接続できませんでした。",
    notFound:
      "保存先が見つかりません。削除されていないか、連携に共有されているかを確認してください。",
    overloaded: "Notion が混み合っています。時間をおいてお試しください。",
    rateLimited: "Notion の利用上限に達しました。時間をおいてお試しください。",
    retryAt: "{{date}} 以降にお試しください。",
    staleForm: "フォームが変更されました。再読み込みしてください。",
    storage: "Notion の設定を読み込めませんでした。",
    unauthorized: "Notion の連携トークンを確認してください。",
    unavailableDestination:
      "この保存先を利用できません。フォームの保存先を確認してください。",
    unknownOutcome:
      "保存が完了した可能性があります。再度保存する前に Notion を確認してください。",
    validation: "入力したプロパティを確認してください。",
  },
  format: {
    date: "有効な日付を入力してください。",
    multiSelect: "有効な選択肢を100件以内で選んでください。",
    option: "現在の選択肢から選び直してください。",
    text: "2,000文字以内で入力してください。",
    title: "タイトルを1行、2,000文字以内で入力してください。",
    url: "HTTP(S) の URL を2,000文字以内で入力してください。",
  },
  lessFields: "フィールドを閉じる",
  loading: "読み込み中",
  manage: "フォームを管理",
  moreFields: "さらに{{count}}件のフィールド",
  noSelection: "未選択",
  openPage: "Notion で開く",
  openSettings: "設定を開く",
  reloadForm: "フォームを再読み込み",
  retry: "再試行",
  reviewProperties:
    "保存先の項目が変更されました。入力内容を見直してください。",
  saved: "Notion に保存しました",
  saving: "保存中",
  tab: {
    fallback: "同じウィンドウの直近の Web タブから入力",
    readFailed:
      "タブ情報を取得できませんでした。タイトルと URL を確認してください。",
    unsupported:
      "Web タブの情報を取得できませんでした。タイトルと URL は手入力できます。",
  },
  title: "タイトル",
  titleLink: "この保存先ではタイトルにリンクを付けます。",
  tokenMissing: "Notion の連携トークンを設定してください。",
  url: "元ページの URL",
} as const;
