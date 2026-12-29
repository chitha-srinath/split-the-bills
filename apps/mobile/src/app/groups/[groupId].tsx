import { balanceSentence, billBalance, canEditBill, sameName } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { ApproxNote, BillRow } from "../../components/bits";
import {
  GroupMembersButton,
  GroupOptionsButton,
  SharedGroupBanner,
} from "../../components/friends";
import { GroupsTabBar, PageHeader, ThemeButton } from "../../components/header";
import { ErrorState, GroupNoAccess, Loading } from "../../components/states";
import {
  Avatar,
  AvatarStack,
  Button,
  Card,
  Chips,
  Row,
  Screen,
  T,
  Title,
} from "../../components/ui";
import { useCurrency } from "../../hooks/use-currency";
import { useSelfAliases } from "../../hooks/use-self-aliases";
import { groupQueryOptions } from "../../lib/api";
import { useUser } from "../../lib/auth-client";
import { ApiError } from "../../lib/http";

const FILTERS = [
  { value: "all", label: "All items" },
  { value: "owed", label: "Owed to you" },
  { value: "owe", label: "You owe" },
] as const;

export default function GroupPage() {
  const router = useRouter();
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const user = useUser();
  const { currency, format } = useCurrency();
  const own = useSelfAliases();
  const query = useQuery(groupQueryOptions(user?.id, groupId, currency));
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("all");
  const message = (content: ReactNode) => (
    <>
      <PageHeader title="Group" />
      <Screen>{content}</Screen>
      <GroupsTabBar />
    </>
  );
  if (query.isPending) return message(<Loading shape="rows" label="Loading group…" />);
  if (query.error instanceof ApiError && query.error.status === 404)
    return message(<GroupNoAccess />);
  // A failed refresh keeps the bills already on screen.
  if (!query.data)
    return message(
      <ErrorState
        title="Could not load this group"
        retrying={query.isFetching}
        onRetry={() => void query.refetch()}
      />,
    );

  const { group, bills } = query.data;
  // In a group shared with you, "you" is the member name the owner linked you to.
  const selfName = group.role === "member" ? group.selfName : undefined;
  const member = selfName !== undefined;
  const aliases = member ? [selfName] : own.selfAliases;
  const isSelf = member ? (name: string) => sameName(name, selfName) : own.isSelf;
  const visible = bills.filter((bill) => {
    const balance = billBalance(bill, aliases);
    return filter === "all" || (filter === "owed" ? balance > 0 : balance < 0);
  });
  const net = group.netBalanceDisplay;
  const count = group.members.length;
  const sentence = balanceSentence(net, group.transfers, isSelf, group.hasOpenDebts);
  const balance = net === 0 ? sentence : `${sentence} ${format(Math.abs(net))}`;
  const tone = net > 0 ? "success" : net < 0 ? "primary" : "foreground";
  const addBill = (
    <Button
      small
      kind="primary"
      label="Add bill"
      onPress={() => router.push({ pathname: "/split", params: { groupId: group.id } })}
    />
  );

  return (
    <>
      {member ? (
        <PageHeader
          title={group.name}
          subtitle={`Shared group · ${count} ${count === 1 ? "member" : "members"}`}
          theme={false}
        >
          <ThemeButton small />
          <GroupOptionsButton group={group} />
        </PageHeader>
      ) : (
        <PageHeader brand title={group.name}>
          <GroupMembersButton group={group} />
        </PageHeader>
      )}
      <Screen gap={member ? 16 : 24} onRefresh={() => query.refetch()}>
        {member ? (
          <>
            <SharedGroupBanner group={group} />
            <Card tone="card" style={{ padding: 24 }}>
              <Row between gap={12}>
                <View style={{ flex: 1, gap: 4 }}>
                  <T size={12} weight="500" color="mutedForeground">
                    Your balance
                  </T>
                  <T font="display" weight="700" size={20} color={tone}>
                    {balance}
                  </T>
                </View>
                <Avatar name={group.ownerName ?? "a friend"} photo={group.ownerPhoto} />
              </Row>
              <ApproxNote currencies={group.currencies} currency={currency} />
              {addBill}
            </Card>
          </>
        ) : (
          <Card tone="card" style={{ padding: 24 }}>
            <View style={{ gap: 4 }}>
              <Row between style={{ alignItems: "flex-start" }}>
                <Title size={24} style={{ flex: 1 }}>
                  {group.name}
                </Title>
                <AvatarStack
                  names={group.members}
                  photos={group.memberPhotos}
                  max={4}
                  shown={3}
                  size={32}
                  ring="card"
                />
              </Row>
              <T color="mutedForeground">
                {group.billCount} bill {group.billCount === 1 ? "item" : "items"} · Total spend{" "}
                {format(group.totalSpendDisplay)}
              </T>
            </View>
            <Card style={{ padding: 12, borderRadius: 16, boxShadow: undefined }}>
              <Row between>
                <View style={{ flex: 1 }}>
                  <T size={12} weight="500" color="mutedForeground">
                    Group balance
                  </T>
                  <T font="display" weight="600" size={16} color={tone}>
                    {balance}
                  </T>
                </View>
                {addBill}
              </Row>
            </Card>
            <ApproxNote currencies={group.currencies} currency={currency} />
          </Card>
        )}
        {!member && (
          <Chips label="Filter bills" value={filter} options={FILTERS} onChange={setFilter} />
        )}
        <View style={{ gap: 8 }}>
          {member && <Title size={16}>Bills ({bills.length})</Title>}
          {visible.length === 0 && (
            <Card>
              <T>
                {bills.length ? "No expenses match this filter." : "No expenses in this group yet."}
              </T>
            </Card>
          )}
          {/* shortcut: every bill is drawn at once, fine for a few hundred; use a FlatList past that. */}
          {visible.map((bill) => (
            <BillRow
              key={bill.id}
              bill={bill}
              aliases={aliases}
              isSelf={isSelf}
              format={format}
              readOnly={member}
              canEdit={canEditBill(bill, user?.id)}
            />
          ))}
        </View>
      </Screen>
      <GroupsTabBar />
    </>
  );
}
