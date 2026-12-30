import { selfIdentity } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { profileQueryOptions } from "../lib/api";
import { useUser } from "../lib/auth-client";

export function useSelfAliases() {
  const user = useUser();
  const { data: profile } = useQuery(profileQueryOptions(user?.id));
  return selfIdentity(user?.name, profile?.handle);
}
