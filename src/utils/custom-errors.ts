import { t } from "@/i18n";

export class FetchTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(t("background.api.apiTimeout", { seconds: timeoutMs / 1000 }));
    this.name = "FetchTimeoutError";
  }
}

export class ClientTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(t("background.api.requestTimeout", { seconds: timeoutMs / 1000 }));
    this.name = "ClientTimeoutError";
  }
}
