import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import { resolveSelfAliases, summarizeGroups, toGroupId } from "@bill-splitter/core";
import type { BillRepository } from "../repositories/bill-repository.js";
import type { ProfileRepository } from "../repositories/profile-repository.js";

type RequireAuth = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface GroupsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
  profileRepository: ProfileRepository;
  requireAuth: RequireAuth;
}

export async function groupsRoute(app: FastifyInstance, options: GroupsRouteOptions) {
  const { billRepository, profileRepository, requireAuth } = options;

  app.addHook("preHandler", requireAuth);

  app.get<{ Querystring: { currency?: string } }>("/groups", async (request) => {
    const profile = await profileRepository.getOrCreateDefault(request.userId);
    const bills = await billRepository.listByUser(request.userId, {});

    const selfAliases = resolveSelfAliases({
      userName: request.userName,
      handle: profile.handle,
    });

    const currency = request.query.currency || profile.defaultCurrency;

    const groups = summarizeGroups(bills, selfAliases, currency);
    return { groups };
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

      const currency = request.query.currency || profile.defaultCurrency;
      const groups = summarizeGroups(bills, selfAliases, currency);

      const group = groups.find((g) => g.id === request.params.groupId);
      if (!group) {
        return reply.status(404).send({ error: "Group not found" });
      }

      const groupBills = bills
        .filter((b) => toGroupId(b.group || "") === request.params.groupId)
        .sort((a, b) => {
          const timeCompare = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          return timeCompare !== 0 ? timeCompare : a.id.localeCompare(b.id);
        });

      return { group, bills: groupBills };
    },
  );
}
