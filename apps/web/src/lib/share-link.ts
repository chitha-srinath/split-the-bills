/** Full public link for a bill's share token, or null when the token is missing. */
export function shareLinkForToken(
  shareToken: string | null | undefined,
  origin: string,
): string | null {
  const token = shareToken?.trim();
  return token ? `${origin}/shared/${encodeURIComponent(token)}` : null;
}
