import { resolveSelfAliases, isSelfParticipant } from "@bill-splitter/core";
import { useSyncExternalStore } from "react";
import { authClient } from "../lib/auth-client";
import { profileQueryOptions } from "../lib/api-client";
import { useQuery } from "@tanstack/react-query";

export function useSelfAliases() {
  const session = authClient.useSession();
  const userId = session.data?.user?.id ?? null;

  const { data: profile } = useQuery({
    ...profileQueryOptions(userId),
  });

  const selfAliases = resolveSelfAliases({
    userName: session.data?.user?.name ?? null,
    handle: profile?.handle ?? null,
  });

  const isSelf = (participant: string) => isSelfParticipant(participant, selfAliases);

  const creatorName = session.data?.user?.name?.trim() || profile?.handle?.trim() || "You";

  return {
    selfAliases,
    isSelf,
    creatorName,
  };
}
