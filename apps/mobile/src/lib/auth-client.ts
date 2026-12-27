import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { WEB_ORIGIN } from "./config";
import { appHeaders, OFFLINE_TEXT, TIMEOUT_MS } from "./http";
import { createStore } from "./store";

/** The phone's own cookie store holds the session, so it survives a restart. */
export const authClient = createAuthClient({
  baseURL: WEB_ORIGIN,
  fetchOptions: { credentials: "include", headers: appHeaders, timeout: TIMEOUT_MS },
  plugins: [emailOTPClient()],
});

/** True between creating an account and saving its handle, so the sign-up form stays open. */
export const authSetup = createStore(false);

/** Auth client calls reject (instead of returning `error`) when the request never reaches the server. */
export const offlineAuthError = () => ({
  error: { code: "OFFLINE", message: OFFLINE_TEXT, status: 0 },
});

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export function useUser() {
  return authClient.useSession().data?.user;
}
