import {
  type Bill,
  type NotificationType,
  createBillSchema,
  settleBillSchema,
  shareBillSchema,
} from "@bill-splitter/core";
import type { FastifyInstance, FastifyPluginOptions, FastifyReply } from "fastify";
import type { RequireAuth } from "../plugins/require-auth.js";
import type {} from "../types/fastify.js";
import { type BillRepository, RepositoryValidationError } from "../repositories/bill-repository.js";
import type { GroupRepository } from "../repositories/group-repository.js";
import type { Notifier } from "../notifier.js";
import { sharedGroupId } from "./groups.js";
import { z } from "zod";

const remindInput = z.strictObject({ participant: z.string().trim().min(1) });
/** One reminder per person per bill a day, so the Remind button can't be used to flood an inbox. */
export const REMIND_COOLDOWN_MS = 24 * 60 * 60 * 1000;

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
  // shortcut: per-process memory, so cooldowns reset on restart and are per instance; store the
  // last reminder on the split when the API runs on several instances.
  const lastReminder = new Map<string, number>();

  /**
   * Notifies the group members linked to a bill, each with their own share.
   * `only` limits it to one participant (settle, remind); returns how many were notified.
   */
  async function notifyMembers(
    userId: string,
    fromName: string | null | undefined,
    bill: Bill,
    type: NotificationType,
    only?: string,
  ) {
    const group = bill.group ? await groupRepository.findOwned(userId, bill.group) : null;
    if (!group) return 0;
    const links = group.memberLinks.filter((link) => !only || link.name === only);
    await Promise.all(
      links.map((link) =>
        notifier.notify([link.userId], type, {
          fromName: fromName ?? "A friend",
          groupName: group.name,
          groupId: sharedGroupId(group.id),
          billTitle: bill.title,
          amount: bill.splits?.find((split) => split.participant === link.name)?.amount,
          currency: bill.currency,
        }),
      ),
    );
    return links.length;
  }

  app.addHook("preHandler", requireAuth);

  app.get("/bills", async (request) => ({
    bills: await billRepository.listByUser(request.userId),
  }));

  app.get<{ Params: { id: string } }>("/bills/:id", async (request, reply) => {
    const bill = await billRepository.findOwnedById(request.params.id, request.userId);
    if (!bill) {
      return reply.status(404).send({ error: "Bill not found" });
    }
    return bill;
  });

  app.post<{ Body: unknown }>("/bills", async (request, reply) => {
    const result = createBillSchema.safeParse(request.body);
    if (!result.success) {
      return sendInvalidBillData(reply, result.error.issues);
    }

    try {
      const bill = await billRepository.create(request.userId, result.data);
      await notifyMembers(request.userId, request.userName, bill, "bill_added");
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
        if (result.data.settled)
          await notifyMembers(
            request.userId,
            request.userName,
            bill,
            "bill_settled",
            result.data.participant.trim(),
          );
        return bill;
      } catch (error) {
        return handleRepositoryError(reply, error);
      }
    },
  );

  // Emails/notifies one participant who still owes on the bill.
  app.post<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/remind",
    async (request, reply) => {
      const parsed = remindInput.safeParse(request.body);
      if (!parsed.success) return sendInvalidBillData(reply, parsed.error.issues);
      const bill = await billRepository.findOwnedById(request.params.id, request.userId);
      if (!bill) return reply.status(404).send({ error: "Bill not found" });
      const { participant } = parsed.data;
      const split = bill.splits?.find((s) => s.participant === participant);
      if (!split || split.settled || split.amount <= 0)
        return reply
          .status(400)
          .send({ error: `${participant} doesn't owe anything on this bill.` });
      const key = `${bill.id}:${participant}`;
      const wait = (lastReminder.get(key) ?? -Infinity) + REMIND_COOLDOWN_MS - Date.now();
      if (wait > 0) {
        reply.header("Retry-After", String(Math.ceil(wait / 1000)));
        return reply
          .status(429)
          .send({ error: `You already reminded ${participant} today. Try again tomorrow.` });
      }
      const sent = await notifyMembers(
        request.userId,
        request.userName,
        bill,
        "payment_reminder",
        participant,
      );
      if (!sent)
        return reply.status(409).send({
          error: `${participant} isn't linked to a friend's account, so there's no one to remind.`,
        });
      lastReminder.set(key, Date.now());
      return { status: "reminded" };
    },
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/share",
    async (request, reply) => {
      const result = shareBillSchema.safeParse(request.body);
      if (!result.success) {
        return sendInvalidBillData(reply, result.error.issues);
      }

      const bill = await billRepository.setShareToken(
        request.params.id,
        request.userId,
        result.data,
      );
      if (!bill) {
        return reply.status(404).send({ error: "Bill not found" });
      }
      return bill;
    },
  );

  app.delete<{ Params: { id: string } }>("/bills/:id", async (request, reply) => {
    const deleted = await billRepository.deleteOwned(request.params.id, request.userId);
    if (!deleted) {
      return reply.status(404).send({ error: "Bill not found" });
    }
    return { success: true };
  });
}
