/** The website: it proxies /api, and every shared, invite and email link opens there. */
export const WEB_ORIGIN = (
  process.env.EXPO_PUBLIC_WEB_ORIGIN ?? "https://tabby-web-f2su.onrender.com"
).replace(/\/+$/, "");

/** The API's own (public) Google client id: the id token must be made for it. */
export const GOOGLE_WEB_CLIENT_ID =
  "848310399931-gaenrpvcre3h2dbuppgjhp9fhsat8bh8.apps.googleusercontent.com";
