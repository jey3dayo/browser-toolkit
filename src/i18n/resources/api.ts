export const api = {
  apiTimeout:
    "API呼び出しがタイムアウトしました（{{seconds}}秒）。テキストを短くして再試行してください。",
  connectionTimeout: "ChatGPT への接続がタイムアウトしました",
  disallowedEndpoint:
    "セキュリティエラー: 許可されていないAPIエンドポイント ({{origin}})",
  emptyResponse: "応答が空でした",
  incompleteResponse: "応答が途中で終了しました",
  ineligible:
    "このアカウントまたはワークスペースでは ChatGPT プランを利用できません",
  invalidUrl: "不正なURL",
  providerError: "{{provider}} APIエラー: {{status}}",
  reauthRequired: "ChatGPT の再サインインが必要です",
  requestFailed: "APIへのリクエストに失敗しました",
  requestTimeout:
    "リクエストがタイムアウトしました（{{seconds}}秒）。テキストを短くして再試行してください。",
  retryAfterTimeout:
    "ChatGPT への接続がタイムアウトしました。時間をおいて再試行してください",
  unavailable:
    "ChatGPT プランを一時的に利用できません。時間をおいて再試行してください",
  unsupportedCapability: "未対応のモデルまたは機能です: {{message}}",
  usageLimit:
    "ChatGPT プランの利用上限に達しました。{{url}} で利用状況を確認してください",
} as const;
