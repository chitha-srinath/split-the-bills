/** A fetch call flattened for assertions: axios passes a Request, older callers pass (url, init). */
export interface FetchCall {
  url: string;
  method: string;
  credentials: RequestCredentials;
  headers: Record<string, string>;
  body?: string;
}

export async function toFetchCall(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<FetchCall> {
  const request =
    input instanceof Request
      ? input.clone()
      : new Request(new URL(String(input), window.location.origin), init);
  const url = request.url.startsWith(window.location.origin)
    ? request.url.slice(window.location.origin.length)
    : request.url;
  const body = (await request.text()) || undefined;
  return {
    url,
    method: request.method,
    credentials: request.credentials,
    headers: Object.fromEntries(request.headers),
    body,
  };
}

export function fetchCalls(spy: { mock: { calls: Parameters<typeof fetch>[] } }) {
  return Promise.all(spy.mock.calls.map(([input, init]) => toFetchCall(input, init)));
}
