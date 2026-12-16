export const chatgptAuth = {
  accountMismatch:
    "前回と別の ChatGPT アカウントが選ばれました。もう一度サインインすると、このアカウント用に新しく登録します",
  audienceMismatch: "ID トークンの対象クライアントが一致しません",
  clientMismatch:
    "サインインの応答が別のクライアント登録のものでした。もう一度サインインしてください",
  codeExpired:
    "サインインの有効期限が切れました。もう一度サインインしてください",
  connectionFailed: "ChatGPT への接続に失敗しました",
  idTokenExpired: "ID トークンの有効期限が切れています",
  invalidCallbackUrl: "サインインの応答URLを解釈できませんでした",
  invalidIdToken: "ID トークンの形式が不正です",
  invalidTokenResponse: "ChatGPT のトークン応答の形式が不正です",
  issuerMismatch: "ID トークンの発行元が一致しません",
  missingClient: "サインインの応答にクライアント登録が含まれていません",
  missingCode: "サインインの応答に認可コードが含まれていません",
  missingIdToken: "ChatGPT のトークン応答に ID トークンが含まれていません",
  missingUserId: "ID トークンにユーザー識別子が含まれていません",
  navigationFailed: "サインイン画面へ移動できませんでした",
  nonceMismatch: "ID トークンの nonce が一致しません",
  openTabFailed: "サインイン用のタブを開けませんでした",
  planDenied:
    "ChatGPT プランの利用が許可されませんでした。サインインをやり直してください",
  planRequired:
    "このアカウントでは ChatGPT プランを利用できません（Plus / Pro が必要です）",
  readStateFailed: "ChatGPT のサインイン状態を取得できませんでした",
  refreshFailed: "ChatGPT のトークン更新に失敗しました",
  sessionExpired:
    "ChatGPT のセッションが切れました。設定画面から再度サインインしてください",
  signOutFailed: "サインアウトに失敗しました",
  startFailed: "サインインを開始できませんでした",
  stateMismatch:
    "サインインの state が一致しません。もう一度サインインしてください",
  tokenRequestFailed: "ChatGPT のトークン取得に失敗しました ({{code}})",
} as const;
