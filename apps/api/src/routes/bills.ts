import {
  createBillSchema,
  settleBillSchema,
  shareBillSchema,
  updateBillSchema,
} from "@bill-splitter/core";
import { z } from "zod";
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import type {} from "../types/fastify.js";
import { type BillRepository, RepositoryValidationError } from "../repositories/bill-repository.js";

type RequireAuth = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface BillsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
  requireAuth: RequireAuth;
}

const compile = (z as { compile?: <T>(schema: T) => T }).compile ?? ((schema) => schema);

const compiledCreateBillSchema = compile(createBillSchema);
const compiledUpdateBillSchema = compile(updateBillSchema);
const compiledSettleBillSchema = compile(settleBillSchema);
const compiledShareBillSchema = compile(shareBillSchema);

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
  const { billRepository, requireAuth } = options;

  app.addHook("preHandler", requireAuth);

  app.get<{ Querystring: { q?: string; group?: string; status?: string; currency?: string } }>(
    "/bills",
    async (request, reply) => {
      try {
        const bills = await billRepository.listByUser(request.userId, {
          q: request.query.q,
          group: request.query.group,
          status:
            request.query.status === "settled" || request.query.status === "unsettled"
              ? request.query.status
              : undefined,
          currency: request.query.currency,
        });
        return { bills };
      } catch (error) {
        return handleRepositoryError(reply, error);
      }
    },
  );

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
    const result = compiledCreateBillSchema.safeParse(request.body);
    if (!result.success) {
      return sendInvalidBillData(reply, result.error.issues);
    }

    try {
      const bill = await billRepository.create(request.userId, result.data);
      return reply.status(201).send(bill);
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });

  app.patch<{ Params: { id: string }; Body: unknown }>("/bills/:id", async (request, reply) => {
    const result = compiledUpdateBillSchema.safeParse(request.body);
    if (!result.success) {
      return sendInvalidBillData(reply, result.error.issues);
    }

    try {
      const bill = await billRepository.updateOwned(request.params.id, request.userId, result.data);
      if (!bill) {
        return reply.status(404).send({ error: "Bill not found" });
      }
      return bill;
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/settle",
    async (request, reply) => {
      const result = compiledSettleBillSchema.safeParse(request.body);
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
      const result = compiledShareBillSchema.safeParse(request.body);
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
