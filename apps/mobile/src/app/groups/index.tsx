import { billBalance, canEditBill, isSettled, openCurrencies } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Plus, Search, UserPlus, Users } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { ApproxNote, BillRow, GroupCard } from "../../components/bits";
import { GroupsTabBar, NotificationsButton, PageHeader } from "../../components/header";
import { EmptyState, ErrorState, Loading } from "../../components/states";
import {
  Button,
  Card,
  Chips,
  ErrorText,
  Input,
  Row,
  Screen,
  Section,
  Select,
  T,
} from "../../components/ui";
import { useCurrency } from "../../hooks/use-currency";
import { useSelfAliases } from "../../hooks/use-self-aliases";
import { billsQueryOptions, groupsQueryOptions } from "../../lib/api";
import { useUser } from "../../lib/auth-client";
import { useColors } from "../../theme";

const FILTERS = ["All", "Owed to you", "You owe", "Settled"] as const;
const SORTS = [
  // The API lists groups in activity order, so "recent" keeps it as-is.
  { value: "recent", label: "Recent activity", short: "Recent" },
  { value: "balance", label: "Highest balance", short: "Highest" },
  { value: "name", label: "Alphabetical (A–Z)", short: "A–Z" },
  { value: "items", label: "Most bill items", short: "Most items" },
] as const;

export default function AllGroupsPage() {
  const c = useColors();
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
            <Loading shape="groups" label="Loading your groups…" />
          ) : (
            <ErrorState
              title="Could not load your groups"
              retrying={groups.isFetching}
              onRetry={() => void refresh()}
            />
          )}
        </Screen>
        <GroupsTabBar />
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
        <Button tiny kind="primary" icon={UserPlus} label="Create group" onPress={createGroup} />
        <NotificationsButton small />
      </PageHeader>
      <Screen gap={12} onRefresh={refresh}>
        <ApproxNote currencies={openCurrencies(all)} currency={currency} />
        <Card style={{ padding: 12, gap: 8 }}>
          <Row gap={4}>
            <View style={{ flex: 1 }}>
              <Input
                accessibilityLabel="Search groups"
                placeholder="Search groups…"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
                returnKeyType="search"
                style={{
                  minHeight: 30,
                  borderRadius: 999,
                  paddingLeft: 36,
                  paddingVertical: 4,
                  backgroundColor: c.card,
                }}
              />
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: 12,
                  top: 0,
                  bottom: 0,
                  justifyContent: "center",
                }}
              >
                <Search size={18} color={c.mutedForeground} />
              </View>
            </View>
            <View
              style={{
                borderRadius: 999,
                borderWidth: 1,
                borderColor: c.input,
                backgroundColor: c.card,
              }}
            >
              <Select compact label="Sort" value={sort} options={SORTS} onChange={setSort} />
            </View>
          </Row>
          <Chips
            tiny
            label="Filter groups by balance"
            value={filter}
            options={FILTERS.map((value) => ({
              value,
              label: value === "All" ? `All (${all.length})` : value,
            }))}
            onChange={setFilter}
          />
        </Card>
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
          <Section key={title} title={title}>
            <Row wrap gap={12} style={{ alignItems: "stretch" }}>
              {list.map((group) => (
                <GroupCard key={group.id} group={group} format={format} showAge />
              ))}
            </Row>
          </Section>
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
        {ungrouped.length > 0 && (
          <Section title="No group">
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
          </Section>
        )}
      </Screen>
      <GroupsTabBar />
    </>
  );
}
