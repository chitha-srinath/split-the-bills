import { billBalance, canEditBill, isSettled, openCurrencies } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Plus, Users } from "lucide-react-native";
import { useState } from "react";
import { ApproxNote, BillRow, GroupCard } from "../../components/bits";
import { PageHeader } from "../../components/header";
import { EmptyState, ErrorState, Loading } from "../../components/states";
import {
  Button,
  Card,
  Chips,
  ErrorText,
  Input,
  Row,
  Screen,
  Select,
  T,
  Title,
} from "../../components/ui";
import { useCurrency } from "../../hooks/use-currency";
import { useSelfAliases } from "../../hooks/use-self-aliases";
import { billsQueryOptions, groupsQueryOptions } from "../../lib/api";
import { useUser } from "../../lib/auth-client";

const FILTERS = ["All", "Owed to you", "You owe", "Settled"] as const;
const SORTS = [
  // The API lists groups in activity order, so "recent" keeps it as-is.
  { value: "recent", label: "Recent activity" },
  { value: "balance", label: "Highest balance" },
  { value: "name", label: "Alphabetical (A–Z)" },
  { value: "items", label: "Most bill items" },
] as const;

export default function AllGroupsPage() {
  const router = useRouter();
  const user = useUser();
  const { currency, format } = useCurrency();
  const groups = useQuery(groupsQueryOptions(user?.id, currency));
  const bills = useQuery(billsQueryOptions(user?.id));
  const { selfAliases, isSelf } = useSelfAliases();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("recent");
  const refresh = () => Promise.all([groups.refetch(), bills.refetch()]);

  // Not isError: a failed refresh keeps the groups already on screen.
  if (!groups.data)
    return (
      <>
        <PageHeader title="All groups" />
        <Screen>
          {groups.isPending ? (
            <Loading label="Loading your groups…" />
          ) : (
            <ErrorState
              title="Could not load your groups"
              retrying={groups.isFetching}
              onRetry={() => void refresh()}
            />
          )}
        </Screen>
      </>
    );

  const all = groups.data;
  const active = all.filter((group) => !isSettled(group)).length;
  const needle = query.trim().toLowerCase();
  const matches = (name: string, net: number, settled: boolean) =>
    name.toLowerCase().includes(needle) &&
    (filter === "All" ||
      (filter === "Owed to you" ? net > 0 : filter === "You owe" ? net < 0 : settled));
  const ungrouped = (bills.data ?? []).filter((bill) => {
    const net = billBalance(bill, selfAliases);
    return !bill.group && matches(bill.title, net, net === 0);
  });
  const visible = all.filter((group) =>
    matches(group.name, group.netBalanceDisplay, isSettled(group)),
  );
  // Among debts, the biggest one is the highest balance.
  const size = (net: number) => (filter === "You owe" ? -net : net);
  if (sort === "balance")
    visible.sort((a, b) => size(b.netBalanceDisplay) - size(a.netBalanceDisplay));
  if (sort === "name")
    visible.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (sort === "items") visible.sort((a, b) => b.billCount - a.billCount);
  const sections = [
    { title: "Your groups", list: visible.filter((group) => group.role !== "member") },
    { title: "Shared with you", list: visible.filter((group) => group.role === "member") },
  ].filter(({ list }) => list.length > 0);
  const createGroup = () => router.push("/groups/new");

  return (
    <>
      <PageHeader
        title="All groups"
        subtitle={`${active} active ${active === 1 ? "group" : "groups"}`}
      >
        <Button small kind="primary" icon={Plus} label="Create group" onPress={createGroup} />
      </PageHeader>
      <Screen onRefresh={refresh}>
        <ApproxNote currencies={openCurrencies(all)} currency={currency} />
        <Input
          accessibilityLabel="Search groups"
          placeholder="Search groups…"
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          returnKeyType="search"
        />
        <Chips
          label="Filter groups by balance"
          value={filter}
          options={FILTERS.map((value) => ({
            value,
            label: value === "All" ? `All (${all.length})` : value,
          }))}
          onChange={setFilter}
        />
        <Row>
          <Select label="Sort" value={sort} options={SORTS} onChange={setSort} />
        </Row>
        {all.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No groups yet"
            body="Create one to start splitting bills."
          >
            <Button kind="primary" icon={Plus} label="Create group" onPress={createGroup} />
          </EmptyState>
        ) : (
          visible.length + ungrouped.length === 0 && (
            <Card>
              <T>Nothing matches your search or filter.</T>
            </Card>
          )
        )}
        {sections.map(({ title, list }) => (
          <Row key={title} wrap gap={12} style={{ alignItems: "stretch" }}>
            <Title size={16} style={{ width: "100%" }}>
              {title}
            </Title>
            {list.map((group) => (
              <GroupCard key={group.id} group={group} format={format} showAge />
            ))}
          </Row>
        ))}
        {/* These bills are on no group page, so this is the only place to edit or share them. */}
        {bills.isError && !bills.data && (
          <>
            <ErrorText>Could not load your bills without a group.</ErrorText>
            <Button
              label="Try again"
              busy={bills.isFetching}
              onPress={() => void bills.refetch()}
            />
          </>
        )}
        {ungrouped.length > 0 && <Title size={16}>No group</Title>}
        {ungrouped.map((bill) => (
          <BillRow
            key={bill.id}
            bill={bill}
            aliases={selfAliases}
            isSelf={isSelf}
            format={format}
            canEdit={canEditBill(bill, user?.id)}
          />
        ))}
      </Screen>
    </>
  );
}
