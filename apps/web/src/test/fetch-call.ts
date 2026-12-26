/** A fetch call flattened for assertions: better-auth may pass a Request, the app passes (url, init). */
export interface FetchCall {
  url: string;
  method: string;
  credentials: RequestCredentials;
  headers: Record<string, string>;
  body?: string;
}

/** What a browser would send: Node's own Request refuses the app's same-origin paths. */
export const toRequest = (input: RequestInfo | URL, init?: RequestInit) =>
  input instanceof Request
    ? input.clone()
    : new Request(new URL(String(input), window.location.origin), init);

export async function toFetchCall(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<FetchCall> {
  const request = toRequest(input, init);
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
