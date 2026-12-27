import { balanceSentence, billBalance, canEditBill, sameName } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Plus } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { ApproxNote, BillRow } from "../../components/bits";
import { GroupMembersButton, LeaveGroupButton, SharedGroupBanner } from "../../components/friends";
import { PageHeader } from "../../components/header";
import { ErrorState, GroupNoAccess, Loading } from "../../components/states";
import { Amount, Avatar, Button, Card, Chips, Row, Screen, T, Title } from "../../components/ui";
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
    </>
  );
  if (query.isPending) return message(<Loading label="Loading group…" />);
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

  return (
    <>
      <PageHeader
        title={group.name}
        subtitle={
          member
            ? `Shared group · ${count} ${count === 1 ? "member" : "members"}`
            : `${group.billCount} bill ${group.billCount === 1 ? "item" : "items"} · Total spend ${format(group.totalSpendDisplay)}`
        }
      >
        {!member && <GroupMembersButton group={group} />}
      </PageHeader>
      <Screen onRefresh={() => query.refetch()}>
        {member && <SharedGroupBanner group={group} />}
        <Card tone="card" style={{ padding: 20 }}>
          <Row between>
            <T size={12} weight="500" color="mutedForeground">
              {member ? "Your balance" : "Group balance"}
            </T>
            <Row gap={2} style={{ flexShrink: 1 }}>
              {group.members.slice(0, 5).map((name, i) => (
                <Avatar key={name} name={name} photo={group.memberPhotos?.[i]} size={28} />
              ))}
              {count > 5 && <Avatar name="more" text={`+${count - 5}`} size={28} />}
            </Row>
          </Row>
          <View>
            <T>{balanceSentence(net, group.transfers, isSelf, group.hasOpenDebts)}</T>
            <Amount
              font="display"
              weight="700"
              size={30}
              color={net > 0 ? "success" : net < 0 ? "primary" : "foreground"}
            >
              {format(Math.abs(net))}
            </Amount>
          </View>
          <ApproxNote currencies={group.currencies} currency={currency} />
          <Button
            kind="primary"
            icon={Plus}
            label="Add bill"
            onPress={() => router.push({ pathname: "/split", params: { groupId: group.id } })}
          />
        </Card>
        {member ? (
          <Title size={16}>Bills ({bills.length})</Title>
        ) : (
          <Chips even label="Filter bills" value={filter} options={FILTERS} onChange={setFilter} />
        )}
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
        {member && <LeaveGroupButton group={group} />}
      </Screen>
    </>
  );
}
