// Like api-client.ts: what createActiveSessions was given does not exist at the top of the file.
"use no memo";

import type * as ReactQuery from "@tanstack/react-query";

export interface ActiveSession {
  id: string;
  token: string;
  updatedAt: Date | string;
  userAgent?: string | null;
}

interface AuthFailure {
  error: { message?: string; status?: number };
}

/** What differs between the website and the phone app. */
export interface ActiveSessionsPlatform {
  query: Pick<typeof ReactQuery, "useMutation" | "useQuery" | "useQueryClient">;
  authClient: {
    listSessions: () => Promise<{ data: ActiveSession[]; error: null } | AuthFailure>;
    revokeSession: (input: { token: string }) => Promise<{ error: null } | AuthFailure>;
    revokeOtherSessions: () => Promise<{ error: null } | AuthFailure>;
  };
  /** Stands in for the reply when the request never reached the server. */
  offlineAuthError: () => AuthFailure;
  reportUnauthorized: (status: number | undefined) => void;
}

export const deviceKind = (userAgent?: string | null): "tablet" | "phone" | "laptop" =>
  /iPad|Tablet/.test(userAgent ?? "")
    ? "tablet"
    : /iPhone|Android.*Mobile|Mobile Safari/.test(userAgent ?? "")
      ? "phone"
      : "laptop";

/** This device first, then the most recently used. */
export const sortSessions = <S extends ActiveSession>(
  sessions: readonly S[],
  currentToken: string,
): S[] =>
  [...sessions].sort(
    (a, b) =>
      Number(b.token === currentToken) - Number(a.token === currentToken) ||
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

/** Every signed-in device, with sign-out per device or for all others. */
export function createActiveSessions({
  query: { useMutation, useQuery, useQueryClient },
  authClient,
  offlineAuthError,
  reportUnauthorized,
}: ActiveSessionsPlatform) {
  function failWith({ error }: AuthFailure, fallback: string): never {
    reportUnauthorized(error.status);
    throw new Error(error.message ?? fallback);
  }

  return function useActiveSessions(currentToken: string) {
    const client = useQueryClient();
    const sessions = useQuery({
      queryKey: ["sessions"],
      queryFn: async () => {
        const result = await authClient.listSessions().catch(offlineAuthError);
        return result.error ? failWith(result, "Couldn't load sessions") : result.data;
      },
    });
    const revoke = useMutation({
      /** One device's token, or null for every other device. */
      mutationFn: async (token: string | null) => {
        const result = await (
          token ? authClient.revokeSession({ token }) : authClient.revokeOtherSessions()
        ).catch(offlineAuthError);
        if (result.error) failWith(result, "Couldn't sign out");
      },
      onSettled: () => client.invalidateQueries({ queryKey: ["sessions"] }),
    });
    return { sessions, revoke, list: sortSessions(sessions.data ?? [], currentToken) };
  };
}
