import { isSelfParticipant, resolveSelfAliases } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { profileQueryOptions } from "../lib/api";
import { useUser } from "../lib/auth-client";

export function useSelfAliases() {
  const user = useUser();
  const { data: profile } = useQuery(profileQueryOptions(user?.id));
  const selfAliases = resolveSelfAliases({
    userName: user?.name ?? null,
    handle: profile?.handle ?? null,
  });
  return {
    selfAliases,
    isSelf: (participant: string) => isSelfParticipant(participant, selfAliases),
    creatorName: user?.name?.trim() || profile?.handle?.trim() || "You",
  };
}
