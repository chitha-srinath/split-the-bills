/**
 * Normalize VITE_API_URL so unset values fall back to Vite's same-origin `/api` proxy
 * and configured origins never keep trailing slashes.
 */
export function getApiBaseUrl(): string {
  const rawBaseUrl = import.meta.env.VITE_API_URL;
  if (typeof rawBaseUrl !== "string") {
    return "";
  }
  return rawBaseUrl.trim().replace(/\/+$/, "");
}
