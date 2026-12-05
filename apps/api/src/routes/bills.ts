import {
  createBillSchema,
  settleBillSchema,
  shareBillSchema,
  updateBillSchema,
} from "@bill-splitter/core";
import type { FastifyInstance, FastifyPluginOptions } from "fastify";
import type { IncomingHttpHeaders } from "node:http";
import { type BillRepository, RepositoryValidationError } from "../repositories/bill-repository.js";

export interface BillsRouteOptions extends FastifyPluginOptions {
  billRepo: BillRepository;
  sessionResolver: (headers: IncomingHttpHeaders) => Promise<{ user: { id: string } } | null>;
}

export async function billsRoute(app: FastifyInstance, options: BillsRouteOptions) {
  const { billRepo, sessionResolver } = options;

  app.addHook("preHandler", async (request, reply) => {
    const session = await sessionResolver(request.headers);

    if (!session) {
      return reply.status(401).send({ error: "Unauthorized" });
    }

    request.userId = session.user.id;
  });

  app.get<{ Querystring: { q?: string; group?: string; status?: string; currency?: string } }>(
    "/bills",
    async (request) => {
      const bills = await billRepo.listByUser(request.userId, {
        q: request.query.q,
        group: request.query.group,
        status:
          request.query.status === "settled" || request.query.status === "unsettled"
            ? request.query.status
            : undefined,
        currency: request.query.currency,
      });
      return { bills };
    },
  );

  app.get<{ Params: { id: string } }>("/bills/:id", async (request, reply) => {
    const bill = await billRepo.findOwnedById(request.params.id, request.userId);
    if (!bill) {
      return reply.status(404).send({ error: "Bill not found" });
    }
    return bill;
  });

  app.post<{ Body: unknown }>("/bills", async (request, reply) => {
    const result = createBillSchema.safeParse(request.body);
    if (!result.success) {
      return reply.status(400).send({
        error: "Invalid bill data",
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const bill = await billRepo.create(request.userId, result.data);
    return reply.status(201).send(bill);
  });

  app.patch<{ Params: { id: string }; Body: unknown }>("/bills/:id", async (request, reply) => {
    const result = updateBillSchema.safeParse(request.body);
    if (!result.success) {
      return reply.status(400).send({
        error: "Invalid bill data",
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    try {
      const bill = await billRepo.updateOwned(request.params.id, request.userId, result.data);
      if (!bill) {
        return reply.status(404).send({ error: "Bill not found" });
      }
      return bill;
    } catch (error) {
      if (error instanceof RepositoryValidationError) {
        return reply.status(400).send({
          error: error.message,
          issues: error.issues ?? [],
        });
      }
      throw error;
    }
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/settle",
    async (request, reply) => {
      const result = settleBillSchema.safeParse(request.body);
      if (!result.success) {
        return reply.status(400).send({
          error: "Invalid bill data",
          issues: result.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        });
      }

      try {
        const bill = await billRepo.toggleSettle(request.params.id, request.userId, result.data);
        if (!bill) {
          return reply.status(404).send({ error: "Bill not found" });
        }
        return bill;
      } catch (error) {
        if (error instanceof RepositoryValidationError) {
          return reply.status(400).send({
            error: error.message,
            issues: error.issues ?? [],
          });
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/share",
    async (request, reply) => {
      const result = shareBillSchema.safeParse(request.body);
      if (!result.success) {
        return reply.status(400).send({
          error: "Invalid bill data",
          issues: result.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        });
      }

      const existing = await billRepo.findOwnedById(request.params.id, request.userId);
      if (!existing) {
        return reply.status(404).send({ error: "Bill not found" });
      }

      const bill = await billRepo.setShareToken(request.params.id, request.userId, result.data);
      if (!bill) {
        return reply.status(404).send({ error: "Bill not found" });
      }
      return bill;
    },
  );

  app.delete<{ Params: { id: string } }>("/bills/:id", async (request, reply) => {
    const deleted = await billRepo.deleteOwned(request.params.id, request.userId);
    if (!deleted) {
      return reply.status(404).send({ error: "Bill not found" });
    }
    return { success: true };
  });
}
