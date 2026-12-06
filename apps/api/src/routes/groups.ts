import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import {
  resolveSelfAliases,
  summarizeGroups,
  SUPPORTED_CURRENCIES,
  toGroupId,
  type SupportedCurrencyCode,
  type CreateGroupInput,
  type GroupSummary,
} from "@bill-splitter/core";
import { z } from "zod";
import type { GroupRepository } from "../repositories/group-repository.js";
import type { BillRepository } from "../repositories/bill-repository.js";
import type { ProfileRepository } from "../repositories/profile-repository.js";

type RequireAuth = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface GroupsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
  groupRepository: GroupRepository;
  profileRepository: ProfileRepository;
  requireAuth: RequireAuth;
}

const groupInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    category: z.enum(["Home", "Dining", "Groceries", "Friends"]),
    members: z.array(z.string().trim().min(1).max(100)).min(1).max(100),
  })
  .strict();

function mergeGroups(summaries: GroupSummary[], saved: CreateGroupInput[]): GroupSummary[] {
  const groups = new Map(summaries.map((group) => [group.id, group]));
  for (const group of saved) {
    const id = toGroupId(group.name);
    const summary = groups.get(id);
    groups.set(id, {
      billCount: 0,
      totalSpendDisplay: 0,
      netBalanceDisplay: 0,
      currencies: [],
      transfers: [],
      ...summary,
      ...group,
      id,
      members: [...new Set([...group.members, ...(summary?.members ?? [])])],
    });
  }
  return [...groups.values()];
}

export async function groupsRoute(app: FastifyInstance, options: GroupsRouteOptions) {
  const { billRepository, groupRepository, profileRepository, requireAuth } = options;

  app.addHook("preHandler", requireAuth);

  app.post<{ Body: unknown }>("/groups", async (request, reply) => {
    const parsed = groupInput.safeParse(request.body);
    if (!parsed.success)
      return reply.status(400).send({ error: "Enter a group name, category, and members." });
    const group = { ...parsed.data, members: [...new Set(parsed.data.members)] };
    const bills = await billRepository.listByUser(request.userId, {});
    if (
      bills.some((bill) => bill.group?.trim() === group.name) ||
      !(await groupRepository.create(request.userId, group))
    ) {
      return reply.status(409).send({ error: "A group with that name already exists." });
    }
    return reply.status(201).send(mergeGroups([], [group])[0]);
  });

  app.get<{ Querystring: { currency?: string } }>("/groups", async (request, reply) => {
    const profile = await profileRepository.getOrCreateDefault(request.userId);
    const bills = await billRepository.listByUser(request.userId, {});

    const selfAliases = resolveSelfAliases({
      userName: request.userName,
      handle: profile.handle,
    });

    const currency = resolveCurrency(request.query.currency, profile.defaultCurrency);
    if (!currency) return reply.status(400).send({ error: "Unsupported currency" });

    return mergeGroups(
      summarizeGroups(bills, selfAliases, currency),
      await groupRepository.list(request.userId),
    );
  });

  app.get<{ Params: { groupId: string }; Querystring: { currency?: string } }>(
    "/groups/:groupId",
    async (request, reply) => {
      const profile = await profileRepository.getOrCreateDefault(request.userId);
      const bills = await billRepository.listByUser(request.userId, {});

      const selfAliases = resolveSelfAliases({
        userName: request.userName,
        handle: profile.handle,
      });

      const currency = resolveCurrency(request.query.currency, profile.defaultCurrency);
      if (!currency) return reply.status(400).send({ error: "Unsupported currency" });
      const groups = mergeGroups(
        summarizeGroups(bills, selfAliases, currency),
        await groupRepository.list(request.userId),
      );

      const group = groups.find((g) => g.id === request.params.groupId);
      if (!group) {
        return reply.status(404).send({ error: "Group not found" });
      }

      const groupBills = bills
        .filter((b) => typeof b.group === "string" && b.group.trim().length > 0)
        .filter((b) => toGroupId(b.group!) === request.params.groupId)
        .sort((a, b) => {
          const timeCompare = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          return timeCompare !== 0 ? timeCompare : a.id.localeCompare(b.id);
        });

      return { group, bills: groupBills };
    },
  );
}

function resolveCurrency(
  explicit: string | undefined,
  fallback: SupportedCurrencyCode,
): SupportedCurrencyCode | null {
  if (explicit === undefined) return fallback;
  if (typeof explicit !== "string" || explicit.length === 0) return null;
  return Object.hasOwn(SUPPORTED_CURRENCIES, explicit) ? (explicit as SupportedCurrencyCode) : null;
}
