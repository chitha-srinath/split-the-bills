import { passkeyClient } from "@better-auth/passkey/client";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { useSyncExternalStore } from "react";
import { getApiBaseUrl } from "./api-base";

export const authClient = createAuthClient({
  baseURL: getApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : ""),
  plugins: [emailOTPClient(), passkeyClient()],
});

let authSetupPending = false;
const authSetupListeners = new Set<() => void>();

export function subscribeAuthSetup(listener: () => void): () => void {
  authSetupListeners.add(listener);
  return () => {
    authSetupListeners.delete(listener);
  };
}

export function isAuthSetupPending(): boolean {
  return authSetupPending;
}

function notifyAuthSetupListeners(): void {
  for (const listener of Array.from(authSetupListeners)) {
    listener();
  }
}

export function beginAuthSetup(): void {
  if (authSetupPending) {
    return;
  }
  authSetupPending = true;
  notifyAuthSetupListeners();
}

export function endAuthSetup(): void {
  if (!authSetupPending) {
    return;
  }
  authSetupPending = false;
  notifyAuthSetupListeners();
}

export function useAuthSetupPending(): boolean {
  return useSyncExternalStore(subscribeAuthSetup, isAuthSetupPending, () => false);
}
