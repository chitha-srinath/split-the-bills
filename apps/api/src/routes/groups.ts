import type { FastifyInstance, FastifyPluginOptions, FastifyRequest } from "fastify";
import type { RequireAuth } from "../plugins/require-auth.js";
import {
  GROUP_CATEGORIES,
  isOwnLedgerBill,
  isSelfParticipant,
  MAX_USER_GROUPS,
  resolveSelfAliases,
  sameName,
  summarizeGroups,
  SUPPORTED_CURRENCIES,
  toGroupId,
  uniqueNames,
  type Bill,
  type SupportedCurrencyCode,
  type CreateGroupInput,
  type GroupSummary,
  type MemberLink,
} from "@bill-splitter/core";
import { z } from "zod";
import type { Notifier } from "../notifier.js";
import type { GroupRepository, SavedGroup } from "../repositories/group-repository.js";
import { hideShareToken, type BillRepository } from "../repositories/bill-repository.js";
import type { FriendRepository } from "../repositories/friend-repository.js";
import type { ProfileRepository } from "../repositories/profile-repository.js";
import type { DirectoryUser, UserDirectory } from "../repositories/user-directory.js";

export interface GroupsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
  groupRepository: GroupRepository;
  profileRepository: ProfileRepository;
  friendRepository: FriendRepository;
  userDirectory: UserDirectory;
  notifier: Notifier;
  requireAuth: RequireAuth;
}

const memberName = z.string().trim().min(1).max(100);
const userId = z.string().min(1).max(100);
const groupInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  category: z.enum(GROUP_CATEGORIES),
  members: z.array(memberName).min(1).max(100),
  memberLinks: z
    .array(z.strictObject({ name: memberName, userId }))
    .max(100)
    .optional(),
});
const linkInput = z.strictObject({ userId, name: memberName.optional() });

/** Groups shared with you get their own id space, so they never collide with your group names. */
const SHARED_ID = /^s-([0-9a-f]{24})$/;
export const sharedGroupId = (id: string) => `s-${id}`;

type Request = FastifyRequest<{ Querystring: { currency?: string } }>;

function mergeGroups(
  summaries: GroupSummary[],
  saved: (CreateGroupInput & { memberLinks?: MemberLink[] })[],
): GroupSummary[] {
  const groups = new Map(summaries.map((group) => [group.id, group]));
  for (const { name, category, members, memberLinks = [] } of saved) {
    const id = toGroupId(name);
    const summary = groups.get(id);
    groups.set(id, {
      billCount: 0,
      totalSpendDisplay: 0,
      netBalanceDisplay: 0,
      currencies: [],
      transfers: [],
      ...summary,
      name,
      category,
      memberLinks,
      id,
      members: uniqueNames([...members, ...(summary?.members ?? [])]),
    });
  }
  return [...groups.values()];
}

/** Links must name group members, once each, and point at the caller's accepted friends. */
async function invalidLinks(
  friendRepository: FriendRepository,
  me: string,
  members: string[],
  links: MemberLink[],
): Promise<string | null> {
  if (links.length === 0) return null;
  if (links.some((link) => !members.includes(link.name)))
    return "Every linked friend must be a member of the group.";
  if (
    new Set(links.map((l) => l.userId)).size !== links.length ||
    new Set(links.map((l) => l.name)).size !== links.length
  )
    return "Link each friend to one member name.";
  const friends = new Set(await friendRepository.friendIds(me));
  return links.every((link) => friends.has(link.userId)) ? null : "You can only add your friends.";
}

/** Members are names: a photo needs the name to be linked to an account, or to be the owner's. */
function memberPhotos(
  members: string[],
  links: MemberLink[] = [],
  ownerId: string,
  people: Map<string, DirectoryUser>,
) {
  const owner = people.get(ownerId);
  const ownerAliases = owner
    ? resolveSelfAliases({ userName: owner.name, handle: owner.handle })
    : [];
  return members.map((member) => {
    const link = links.find((l) => sameName(l.name, member));
    const person = link
      ? people.get(link.userId)
      : isSelfParticipant(member, ownerAliases)
        ? owner
        : undefined;
    return person?.avatar ?? null;
  });
}

const GROUP_LIMIT = `You can have up to ${MAX_USER_GROUPS} groups.`;

export async function groupsRoute(app: FastifyInstance, options: GroupsRouteOptions) {
  const {
    billRepository,
    groupRepository,
    profileRepository,
    friendRepository,
    userDirectory,
    notifier,
    requireAuth,
  } = options;

  // shortcut: count-then-write, so parallel saves can pass the cap by a few; fine for a soft quota.
  const atGroupLimit = async (userId: string) =>
    (await groupRepository.count(userId)) >= MAX_USER_GROUPS;

  app.addHook("preHandler", requireAuth);

  /** Adding and removing someone over and over leaves them one notice per group: the latest. */
  const accessKey = (groupId: string) => `access:${groupId}`;

  async function announce(group: SavedGroup, links: MemberLink[], fromName: string | null) {
    await notifier.notify(
      group.ownerId,
      links.map((link) => link.userId),
      "added_to_group",
      { fromName: fromName ?? "A friend", groupName: group.name, groupId: sharedGroupId(group.id) },
      { members: group.members, key: accessKey(group.id) },
    );
  }

  app.post<{ Body: unknown }>("/groups", async (request, reply) => {
    const parsed = groupInput.safeParse(request.body);
    if (!parsed.success)
      return reply.status(400).send({ error: "Enter a group name, category, and members." });
    const members = uniqueNames(parsed.data.members);
    const memberLinks = (parsed.data.memberLinks ?? []).map((link) => ({
      ...link,
      name: members.find((member) => sameName(member, link.name)) ?? link.name,
    }));
    const group = { ...parsed.data, members, memberLinks };
    const linkError = await invalidLinks(
      friendRepository,
      request.userId,
      group.members,
      memberLinks,
    );
    if (linkError) return reply.status(400).send({ error: linkError });
    if (await atGroupLimit(request.userId)) return reply.status(409).send({ error: GROUP_LIMIT });
    if (
      (await billRepository.hasGroup(request.userId, group.name)) ||
      !(await groupRepository.create(request.userId, group))
    ) {
      return reply.status(409).send({ error: "A group with that name already exists." });
    }
    const saved = await groupRepository.findOwned(request.userId, group.name);
    if (saved) await announce(saved, memberLinks, request.userName);
    return reply.status(201).send({ ...mergeGroups([], [group])[0], role: "owner" });
  });

  async function currencyFor(request: Request) {
    const requested = parseCurrency(request.query.currency);
    const profile = await profileRepository.getOrCreateDefault(request.userId, requested);
    return {
      profile,
      currency: request.query.currency === undefined ? profile.defaultCurrency : requested,
    };
  }

  /** Every group the user owns, with totals in the requested (or default) currency. */
  async function loadOwnGroups(request: Request) {
    const { profile, currency } = await currencyFor(request);
    if (!currency) return null;
    // shortcut: loads every bill the user has on each request; page or pre-aggregate past a few thousand bills.
    const bills = await billRepository.listByUser(request.userId);
    const selfAliases = resolveSelfAliases({ userName: request.userName, handle: profile.handle });
    const groups = mergeGroups(
      summarizeGroups(
        bills.filter((bill) => isOwnLedgerBill(bill, request.userId)),
        selfAliases,
        currency,
      ),
      await groupRepository.list(request.userId),
    ).map((group): GroupSummary => ({ ...group, role: "owner" }));
    return { groups, currency };
  }

  /**
   * The caller's own group with this id, from saved groups and bill group names. `saved` is the
   * stored group row, absent for groups that so far exist only as a bill's group name.
   */
  async function ownGroup(userId: string, groupId: string) {
    const [savedGroups, billGroups] = await Promise.all([
      groupRepository.list(userId),
      billRepository.groupNames(userId),
    ]);
    const saved = savedGroups.find((g) => toGroupId(g.name) === groupId);
    const name = saved?.name ?? billGroups.find((n) => toGroupId(n) === groupId);
    return name === undefined ? undefined : { name, saved };
  }

  /** A group someone else owns, summarized from the viewer's linked member name. */
  function sharedView(
    group: SavedGroup,
    me: string,
    currency: SupportedCurrencyCode,
    people: Map<string, DirectoryUser>,
    groupBills: Bill[],
  ): { group: GroupSummary; bills: Bill[] } {
    const selfName = group.memberLinks.find((link) => link.userId === me)!.name;
    const bills = groupBills.map((bill) => hideShareToken(bill, me));
    const summary = mergeGroups(summarizeGroups(bills, [selfName], currency), [group])[0]!;
    return {
      group: {
        ...summary,
        id: sharedGroupId(group.id),
        memberLinks: undefined,
        role: "member",
        ownerId: group.ownerId,
        ownerName: people.get(group.ownerId)?.name ?? null,
        ownerPhoto: people.get(group.ownerId)?.avatar ?? null,
        memberPhotos: memberPhotos(summary.members, group.memberLinks, group.ownerId, people),
        selfName,
      },
      bills,
    };
  }

  /** The accounts behind these groups' owners and linked members. */
  const peopleIn = (groups: { ownerId: string; memberLinks?: MemberLink[] }[]) =>
    userDirectory.describe(
      groups.flatMap((group) => [
        group.ownerId,
        ...(group.memberLinks ?? []).map((link) => link.userId),
      ]),
    );

  app.get<{ Querystring: { currency?: string } }>("/groups", async (request, reply) => {
    const own = await loadOwnGroups(request);
    if (!own) return reply.status(400).send({ error: "Unsupported currency" });
    const shared = await groupRepository.listShared(request.userId);
    const [people, billLists] = await Promise.all([
      peopleIn([
        ...shared,
        ...own.groups.map(({ memberLinks }) => ({ ownerId: request.userId, memberLinks })),
      ]),
      billRepository.listGroups(shared),
    ]);
    const views = shared.map((group, i) =>
      sharedView(group, request.userId, own.currency, people, billLists[i]!),
    );
    const ownViews = own.groups.map((group) => ({
      ...group,
      memberPhotos: memberPhotos(group.members, group.memberLinks, request.userId, people),
    }));
    // Newest activity first; groups without bills have none and stay last. ISO strings sort by time.
    return [...ownViews, ...views.map((view) => view.group)].sort((a, b) =>
      (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? ""),
    );
  });

  app.get<{ Params: { groupId: string }; Querystring: { currency?: string } }>(
    "/groups/:groupId",
    async (request, reply) => {
      const sharedMatch = SHARED_ID.exec(request.params.groupId);
      if (sharedMatch) {
        const { currency } = await currencyFor(request);
        if (!currency) return reply.status(400).send({ error: "Unsupported currency" });
        // The membership check lives in the query: non-members get the same 404 as a bad id.
        const group = await groupRepository.findShared(sharedMatch[1]!, request.userId);
        if (!group) return reply.status(404).send({ error: "Group not found" });
        const [people, [bills]] = await Promise.all([
          peopleIn([group]),
          billRepository.listGroups([group]),
        ]);
        return sharedView(group, request.userId, currency, people, bills!);
      }

      const { profile, currency } = await currencyFor(request);
      if (!currency) return reply.status(400).send({ error: "Unsupported currency" });
      const own = await ownGroup(request.userId, request.params.groupId);
      if (!own) return reply.status(404).send({ error: "Group not found" });
      const { name, saved } = own;

      const [groupBills = []] = await billRepository.listGroups([
        { ownerId: request.userId, name },
      ]);
      groupBills.sort((a, b) => {
        const timeCompare = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        return timeCompare !== 0 ? timeCompare : a.id.localeCompare(b.id);
      });
      const selfAliases = resolveSelfAliases({
        userName: request.userName,
        handle: profile.handle,
      });
      const summary = mergeGroups(
        summarizeGroups(groupBills, selfAliases, currency),
        saved ? [saved] : [],
      )[0]!;
      const people = await peopleIn([
        { ownerId: request.userId, memberLinks: summary.memberLinks },
      ]);
      return {
        group: {
          ...summary,
          role: "owner",
          memberPhotos: memberPhotos(summary.members, summary.memberLinks, request.userId, people),
        },
        bills: groupBills.map((bill) => hideShareToken(bill, request.userId)),
      };
    },
  );

  /** Owner gives a friend access, linked to a member name (the friend's name by default). */
  app.post<{ Params: { groupId: string }; Body: unknown }>(
    "/groups/:groupId/members",
    async (request, reply) => {
      const parsed = linkInput.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send({ error: "Choose a friend to add." });
      const own = await ownGroup(request.userId, request.params.groupId);
      if (!own) return reply.status(404).send({ error: "Group not found" });
      const friend = (await userDirectory.describe([parsed.data.userId])).get(parsed.data.userId);
      const name = parsed.data.name ?? friend?.name ?? "";
      const known = [
        ...(own.saved?.memberLinks.map((l) => l.name) ?? []),
        ...(own.saved?.members ?? []),
      ];
      const link = {
        userId: parsed.data.userId,
        name: known.find((member) => sameName(member, name)) ?? name,
      };
      const linkError = friend
        ? await invalidLinks(friendRepository, request.userId, [link.name], [link])
        : "You can only add your friends.";
      if (linkError) return reply.status(400).send({ error: linkError });
      // Linking to a group known only from its bills saves it as a new group.
      if (!own.saved && (await atGroupLimit(request.userId)))
        return reply.status(409).send({ error: GROUP_LIMIT });
      const saved = await groupRepository.linkMember(request.userId, own.name, link);
      if (!saved)
        return reply.status(409).send({ error: "That friend or member name is already linked." });
      await announce(saved, [link], request.userName);
      return reply.status(201).send({ memberLinks: saved.memberLinks });
    },
  );

  /** Owner removes a friend's access, or a member leaves a shared group (userId = themself). */
  app.delete<{ Params: { groupId: string; userId: string } }>(
    "/groups/:groupId/members/:userId",
    async (request, reply) => {
      const { groupId, userId: target } = request.params;
      const sharedMatch = SHARED_ID.exec(groupId);
      let group: SavedGroup | null | undefined;
      if (sharedMatch) {
        if (target === request.userId)
          group = await groupRepository.findShared(sharedMatch[1]!, target);
      } else {
        group = (await ownGroup(request.userId, groupId))?.saved;
      }
      // Before unlinking: if either write fails, the member is still there to remove again.
      if (group) await billRepository.handOver(target, group.ownerId, group.name);
      if (!group || !(await groupRepository.unlinkMember(group.id, target)))
        return reply.status(404).send({ error: "Member not found" });
      // Again, for a bill they saved between the two writes above; later ones hand themselves over.
      await billRepository.handOver(target, group.ownerId, group.name);
      // No groupId: the link would only lead to "Group not found".
      if (target !== request.userId)
        await notifier.notify(
          request.userId,
          [target],
          "removed_from_group",
          { fromName: request.userName ?? "A friend", groupName: group.name },
          { key: accessKey(group.id) },
        );
      return reply.status(204).send();
    },
  );
}

export function parseCurrency(code: unknown): SupportedCurrencyCode | null {
  return typeof code === "string" && Object.hasOwn(SUPPORTED_CURRENCIES, code)
    ? (code as SupportedCurrencyCode)
    : null;
}
