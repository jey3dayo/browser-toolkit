export const imageZoom = {
  close: "閉じる",
  dialogLabel: "画像ビューア",
  download: "元画像をダウンロード",
  errors: {
    downloadFailed: "画像のダウンロードに失敗しました",
    downloadInvalidUrl: "この画像はダウンロードできません",
    loadFailed: "画像を読み込めませんでした",
  },
} as const;

export const tablePane = {
  diagnostic: {
    defaultDescription:
      "現在のタブでフォーカス維持が有効になっているかを確認できます",
    descriptions: {
      active: "このタブではフォーカス維持が反映済みです",
      failed: "フォーカス維持の診断に失敗しました",
      noMatch: "現在のタブのURLは登録済みパターンに一致しません",
      noPatterns: "まだフォーカス維持パターンが登録されていません",
      reloadRequired:
        "登録済みパターンに一致していますが、まだ反映されていません。再読み込みすると反映されます",
    },
    eyebrow: "現在のタブ診断",
    labels: {
      active: "有効",
      notConfigured: "未設定",
      reloadRequired: "要リロード",
      unavailable: "判定不可",
    },
    loading: "現在のタブを診断中です…",
    matchedPattern: "一致パターン: {{pattern}}",
    notifications: {
      active: "フォーカス維持は有効です",
      notConfigured: "現在のタブはフォーカス維持の対象外です",
      reloadRequired: "このタブを再読み込みすると反映されます",
    },
    pending: "診断待ち",
    pendingUrl: "現在のURLを確認しています",
    refresh: "再診断",
    reload: "このタブを再読み込み",
  },
  empty: {
    patterns: "まだパターンが登録されていません",
  },
  enableCurrentTab: "このタブで有効化",
  errors: {
    addFailed: "追加に失敗しました",
    deleteFailed: "削除に失敗しました",
    hostFormat:
      "フォーカス維持は example.com または *.example.com 形式のホストに対応しています",
    hostRequired: "ホストを含むパターンを入力してください",
    pathFormat: "パスは / から始まる形式で入力してください",
    patternRequired: "パターンを入力してください",
    queryOrHashUnsupported:
      "フォーカス維持はクエリ・ハッシュ付きパターンに未対応です",
    reloadTabMissing: "再読み込みできるタブが見つかりません",
    saveFailed: "保存に失敗しました",
  },
  focus: {
    description:
      "タブを切り替えても、常に表示中として扱いたいサイトを登録できます",
    listAria: "フォーカス維持の登録済みパターン",
    title: "フォーカス維持",
  },
  info: {
    duplicate: "すでに追加されています",
  },
  retrySort: "下の「再診断」から確認できます。",
  rowFilter: {
    aria: "{{pattern}}の行フィルタリング",
    tooltip: "0円・ハイフン・空白・N/A の行を非表示にします",
  },
  status: {
    focus: "フォーカス維持 {{count}} 件",
    urlPatterns: "自動ソート {{count}} 件",
  },
  success: {
    added: "追加しました",
    addedReload: "追加しました。このタブを再読み込みすると反映されます",
    deleted: "削除しました",
    enabled: "テーブルソートを有効化しました",
    reloaded: "このタブを再読み込みしました",
  },
  urlPatterns: {
    description:
      "テーブルの自動ソートを有効にしたいサイトを URL パターンで登録できます。行フィルタはサイトごとに有効化できます。",
    listAria: "登録済みパターン",
    title: "自動ソート対象サイト",
  },
} as const;

export const tableSort = {
  enabledCount: "{{count}}個のテーブルでソートを有効化しました",
  headerTitle: "クリックでソート",
  newTablesEnabledCount: "{{count}}個の新しいテーブルでソートを有効化しました",
} as const;
