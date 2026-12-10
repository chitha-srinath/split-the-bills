import { createBillSchema, settleBillSchema, shareBillSchema } from "@bill-splitter/core";
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import type {} from "../types/fastify.js";
import { type BillRepository, RepositoryValidationError } from "../repositories/bill-repository.js";
import type { GroupRepository } from "../repositories/group-repository.js";
import type { Notifier } from "../notifier.js";
import { sharedGroupId } from "./groups.js";

type RequireAuth = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface BillsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
  groupRepository: GroupRepository;
  notifier: Notifier;
  requireAuth: RequireAuth;
}

function sendInvalidBillData(
  reply: FastifyReply,
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
) {
  return reply.status(400).send({
    error: "Invalid bill data",
    issues: issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  });
}

function handleRepositoryError(reply: FastifyReply, error: unknown) {
  if (error instanceof RepositoryValidationError) {
    return reply.status(400).send({
      error: error.message,
      issues: error.issues ?? [],
    });
  }
  throw error;
}

export async function billsRoute(app: FastifyInstance, options: BillsRouteOptions) {
  const { billRepository, groupRepository, notifier, requireAuth } = options;

  app.addHook("preHandler", requireAuth);

  app.get("/bills", async (request, reply) => {
    try {
      return { bills: await billRepository.listByUser(request.userId) };
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>("/bills/:id", async (request, reply) => {
    try {
      const bill = await billRepository.findOwnedById(request.params.id, request.userId);
      if (!bill) {
        return reply.status(404).send({ error: "Bill not found" });
      }
      return bill;
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });

  app.post<{ Body: unknown }>("/bills", async (request, reply) => {
    const result = createBillSchema.safeParse(request.body);
    if (!result.success) {
      return sendInvalidBillData(reply, result.error.issues);
    }

    try {
      const bill = await billRepository.create(request.userId, result.data);
      const group = bill.group ? await groupRepository.findOwned(request.userId, bill.group) : null;
      await Promise.all(
        (group?.memberLinks ?? []).map((link) =>
          notifier.notify(link.userId, "bill_added", {
            fromName: request.userName ?? "A friend",
            groupName: group!.name,
            groupId: sharedGroupId(group!.id),
            billTitle: bill.title,
          }),
        ),
      );
      return reply.status(201).send(bill);
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/settle",
    async (request, reply) => {
      const result = settleBillSchema.safeParse(request.body);
      if (!result.success) {
        return sendInvalidBillData(reply, result.error.issues);
      }

      try {
        const bill = await billRepository.toggleSettle(
          request.params.id,
          request.userId,
          result.data,
        );
        if (!bill) {
          return reply.status(404).send({ error: "Bill not found" });
        }
        return bill;
      } catch (error) {
        return handleRepositoryError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/share",
    async (request, reply) => {
      const result = shareBillSchema.safeParse(request.body);
      if (!result.success) {
        return sendInvalidBillData(reply, result.error.issues);
      }

      try {
        const bill = await billRepository.setShareToken(
          request.params.id,
          request.userId,
          result.data,
        );
        if (!bill) {
          return reply.status(404).send({ error: "Bill not found" });
        }
        return bill;
      } catch (error) {
        return handleRepositoryError(reply, error);
      }
    },
  );

  app.delete<{ Params: { id: string } }>("/bills/:id", async (request, reply) => {
    try {
      const deleted = await billRepository.deleteOwned(request.params.id, request.userId);
      if (!deleted) {
        return reply.status(404).send({ error: "Bill not found" });
      }
      return { success: true };
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });
}
