import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { create } from "zustand";
import { getApiBaseUrl } from "./api-base";

export const authClient = createAuthClient({
  baseURL: getApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : ""),
  plugins: [emailOTPClient()],
});

/** True between creating an account and saving its handle, so the sign-up form stays open. */
export const useAuthSetupPending = create(() => false);
export const beginAuthSetup = () => useAuthSetupPending.setState(true, true);
export const endAuthSetup = () => useAuthSetupPending.setState(false, true);
