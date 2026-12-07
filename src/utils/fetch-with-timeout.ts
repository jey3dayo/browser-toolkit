import { API_FETCH_TIMEOUT_MS } from "@/constants/timeouts";
import { FetchTimeoutError } from "@/utils/custom-errors";

export function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit = {},
  timeoutMs = API_FETCH_TIMEOUT_MS
): Promise<Response> {
  const timeoutController = new AbortController();
  const callerSignal = init.signal;
  const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

  return fetchFn(url, {
    ...init,
    signal: callerSignal
      ? AbortSignal.any([timeoutController.signal, callerSignal])
      : timeoutController.signal,
  })
    .then((response) => {
      clearTimeout(timeoutId);
      return response;
    })
    .catch((error: unknown) => {
      clearTimeout(timeoutId);
      if (timeoutController.signal.aborted && !callerSignal?.aborted) {
        throw new FetchTimeoutError(timeoutMs);
      }
      throw error;
    });
}
