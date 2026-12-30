import { selfIdentity } from "@bill-splitter/core";
import { authClient } from "../lib/auth-client";
import { profileQueryOptions } from "../lib/api-client";
import { useQuery } from "@tanstack/react-query";

export function useSelfAliases() {
  const user = authClient.useSession().data?.user;
  const { data: profile } = useQuery(profileQueryOptions(user?.id));
  return selfIdentity(user?.name, profile?.handle);
}
