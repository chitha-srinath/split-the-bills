import {
  type Bill,
  type NotificationType,
  IMAGE_DATA_URL,
  MAX_BILL_PHOTO_BYTES,
  MAX_BILL_PHOTOS,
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
// base64 is 4/3 the size of the bytes; the decoded size is checked again after parsing.
const photoInput = z.strictObject({
  dataUrl: z
    .string()
    .max(Math.ceil((MAX_BILL_PHOTO_BYTES * 4) / 3) + 64, "Photo is too large")
    .regex(IMAGE_DATA_URL, "Photo must be a JPEG, PNG or WebP image"),
});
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
    before?: Bill,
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
          ...(before
            ? {
                previousAmount: before.splits?.find((split) => split.participant === link.name)
                  ?.amount,
                photoCount: bill.photos?.length ?? 0,
              }
            : {}),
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

  app.put<{ Params: { id: string }; Body: unknown }>("/bills/:id", async (request, reply) => {
    const result = createBillSchema.safeParse(request.body);
    if (!result.success) {
      return sendInvalidBillData(reply, result.error.issues);
    }
    try {
      const updated = await billRepository.update(request.params.id, request.userId, result.data);
      if (!updated) return reply.status(404).send({ error: "Bill not found" });
      await notifyMembers(
        request.userId,
        request.userName,
        updated.after,
        "bill_updated",
        undefined,
        updated.before,
      );
      return updated.after;
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });

  app.post<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/photos",
    { bodyLimit: Math.ceil((MAX_BILL_PHOTO_BYTES * 4) / 3) + 1024 },
    async (request, reply) => {
      const parsed = photoInput.safeParse(request.body);
      if (!parsed.success) return sendInvalidBillData(reply, parsed.error.issues);
      const [, mime, base64] = /^data:(image\/[a-z]+);base64,(.*)$/.exec(parsed.data.dataUrl)!;
      const data = Buffer.from(base64!, "base64");
      if (data.length > MAX_BILL_PHOTO_BYTES)
        return reply.status(413).send({ error: "Photo is too large" });
      const bill = await billRepository.addPhoto(request.params.id, request.userId, {
        mime: mime!,
        data,
      });
      if (bill) return reply.status(201).send(bill);
      const exists = await billRepository.findOwnedById(request.params.id, request.userId);
      return exists
        ? reply.status(409).send({ error: `A bill can have up to ${MAX_BILL_PHOTOS} photos.` })
        : reply.status(404).send({ error: "Bill not found" });
    },
  );

  // The owner, or a friend the owner linked to the bill's group, can view its photos.
  app.get<{ Params: { id: string; photoId: string } }>(
    "/bills/:id/photos/:photoId",
    async (request, reply) => {
      const found = await billRepository.findWithOwner(request.params.id);
      const allowed =
        found &&
        found.bill.photos?.includes(request.params.photoId) &&
        (found.ownerId === request.userId ||
          (found.bill.group &&
            (await groupRepository.findOwned(found.ownerId, found.bill.group))?.memberLinks.some(
              (link) => link.userId === request.userId,
            )));
      const photo = allowed
        ? await billRepository.findPhoto(request.params.id, request.params.photoId)
        : null;
      if (!photo) return reply.status(404).send({ error: "Photo not found" });
      return reply
        .header("Content-Type", photo.mime)
        .header("Cache-Control", "private, max-age=86400, immutable")
        .header("X-Content-Type-Options", "nosniff")
        .send(photo.data);
    },
  );

  app.delete<{ Params: { id: string; photoId: string } }>(
    "/bills/:id/photos/:photoId",
    async (request, reply) => {
      const bill = await billRepository.removePhoto(
        request.params.id,
        request.userId,
        request.params.photoId,
      );
      return bill ?? reply.status(404).send({ error: "Bill not found" });
    },
  );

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
