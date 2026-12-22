import {
  type Bill,
  type CreateBillInput,
  type NotificationType,
  IMAGE_DATA_URL,
  MAX_BILL_PHOTO_BYTES,
  MAX_BILL_PHOTOS,
  MAX_USER_PHOTOS,
  createBillSchema,
  isSelfParticipant,
  resolveSelfAliases,
  settleBillSchema,
  shareBillSchema,
  toGroupId,
} from "@bill-splitter/core";
import type { FastifyInstance, FastifyPluginOptions, FastifyReply } from "fastify";
import type { RequireAuth } from "../plugins/require-auth.js";
import type {} from "../types/fastify.js";
import {
  type BillRepository,
  hideShareToken,
  RepositoryValidationError,
} from "../repositories/bill-repository.js";
import type { GroupRepository } from "../repositories/group-repository.js";
import type { UserDirectory } from "../repositories/user-directory.js";
import type { Notifier } from "../notifier.js";
import { parseImageDataUrl } from "../photo-storage.js";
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
/**
 * Emails about added and edited bills one user can cause in a day. All emails share one sending
 * quota with sign-up and password resets; past this, friends still get the in-app notification.
 */
export const BILL_EMAIL_DAILY_LIMIT = 50;
/** Names match ignoring case and outer spaces, like the balance math in core. */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const shareOf = (bill: Bill, name: string) =>
  bill.splits?.find((split) => sameName(split.participant, name))?.amount;

export interface BillsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
  groupRepository: GroupRepository;
  userDirectory: UserDirectory;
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
  const { billRepository, groupRepository, userDirectory, notifier, requireAuth } = options;
  // shortcut: per-process memory, so cooldowns reset on restart and are per instance; store the
  // last reminder on the split when the API runs on several instances.
  const lastNotified = new Map<string, number>();
  /** Milliseconds left before `key` may notify again; 0 or less means now. */
  const coolingDown = (key: string) =>
    (lastNotified.get(key) ?? -Infinity) + REMIND_COOLDOWN_MS - Date.now();
  /** Records a notification and drops expired entries, so the map stays bounded. */
  const markNotified = (key: string) => {
    const now = Date.now();
    for (const [k, at] of lastNotified) if (now - at >= REMIND_COOLDOWN_MS) lastNotified.delete(k);
    lastNotified.set(key, now);
  };

  // shortcut: per-process memory like the cooldowns above, with the same limit and upgrade.
  const billEmails = new Map<string, { sent: number; resetAt: number }>();
  /** Counts one bill email against the sender's day; false when none are left. */
  const spendBillEmail = (userId: string) => {
    const now = Date.now();
    for (const [k, { resetAt }] of billEmails) if (resetAt <= now) billEmails.delete(k);
    const day = billEmails.get(userId) ?? { sent: 0, resetAt: now + 24 * 60 * 60 * 1000 };
    if (day.sent >= BILL_EMAIL_DAILY_LIMIT) return false;
    billEmails.set(userId, { ...day, sent: day.sent + 1 });
    return true;
  };

  /**
   * Notifies everyone else with access to the bill's group, each with their own share.
   * `only` picks which member names to notify (default: all); returns how many were notified.
   */
  async function notifyMembers(
    userId: string,
    fromName: string | null | undefined,
    bill: Bill,
    type: NotificationType,
    only?: (name: string) => boolean,
    before?: Bill,
  ) {
    const ownerId = bill.groupOwnerId ?? userId;
    const group = bill.group ? await groupRepository.findOwned(ownerId, bill.group) : null;
    if (!group) return 0;
    const people = group.memberLinks
      .filter((link) => link.userId !== userId)
      .map((link) => ({ ...link, groupId: sharedGroupId(group.id) }));
    if (ownerId !== userId) {
      // Owners aren't linked to a member name; find them on the bill by their name or handle.
      const owner = (await userDirectory.describe([ownerId])).get(ownerId);
      const aliases = resolveSelfAliases({ userName: owner?.name, handle: owner?.handle });
      const name = bill.participants.find((p) => isSelfParticipant(p, aliases)) ?? "";
      people.push({ userId: ownerId, name, groupId: toGroupId(group.name) });
    }
    const links = people.filter((person) => !only || only(person.name));
    await Promise.all(
      links.map((link) =>
        notifier.notify(
          [link.userId],
          type,
          {
            fromName: fromName ?? "A friend",
            groupName: group.name,
            groupId: link.groupId,
            billTitle: bill.title,
            amount: shareOf(bill, link.name),
            ...(before
              ? {
                  previousAmount: shareOf(before, link.name),
                  photoCount: bill.photos?.length ?? 0,
                }
              : {}),
            currency: bill.currency,
          },
          {
            totalAmount: bill.totalAmount,
            paidBy: bill.paidBy,
            splitMode: bill.splitMode,
            participant: link.name,
            previousPhotoCount: before?.photos?.length ?? 0,
            // Settled emails and reminders have their own daily limit.
            inAppOnly:
              (type === "bill_added" || type === "bill_updated") && !spendBillEmail(userId),
          },
        ),
      ),
    );
    return links.length;
  }

  /** For bills already saved: a failed notification must not read as a failed save, or people save twice. */
  const notifySaved = (...args: Parameters<typeof notifyMembers>) =>
    notifyMembers(...args).catch((error: unknown) => {
      app.log.error(error, "notifying the bill's group failed");
      return 0;
    });

  /**
   * The bill with its group resolved: a shared group must have the user as a member, and then
   * its stored name and owner win over whatever was sent. Null when they aren't a member.
   */
  async function fileInGroup(userId: string, { sharedGroupId, ...input }: CreateBillInput) {
    if (!sharedGroupId) return { input };
    const group = await groupRepository.findShared(sharedGroupId.slice(2), userId);
    return group && { input: { ...input, group: group.name }, groupOwnerId: group.ownerId };
  }

  app.addHook("preHandler", requireAuth);

  // Leaving a shared group ends changes to the bills you added there: they count in its balances.
  app.addHook<{ Params: { id?: string } }>("preHandler", async (request, reply) => {
    const { id } = request.params;
    if (request.method === "GET" || request.method === "HEAD" || !id) return;
    const found = await billRepository.findWithOwner(id);
    // Other people's bills are refused by each route's own ownership check.
    if (!found?.bill.groupOwnerId || found.ownerId !== request.userId) return;
    const group = await groupRepository.findOwned(found.bill.groupOwnerId, found.bill.group ?? "");
    if (!group?.memberLinks.some((link) => link.userId === request.userId))
      return reply.status(403).send({ error: "You're no longer in this bill's group." });
  });

  app.get("/bills", async (request) => ({
    bills: (await billRepository.listByUser(request.userId)).map((bill) =>
      hideShareToken(bill, request.userId),
    ),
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
      const filed = await fileInGroup(request.userId, result.data);
      if (!filed) return reply.status(404).send({ error: "Group not found" });
      const bill = await billRepository.create(request.userId, filed.input, filed.groupOwnerId);
      await notifySaved(request.userId, request.userName, bill, "bill_added");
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
      const filed = await fileInGroup(request.userId, result.data);
      if (!filed) return reply.status(404).send({ error: "Group not found" });
      const updated = await billRepository.update(
        request.params.id,
        request.userId,
        filed.input,
        filed.groupOwnerId,
      );
      if (!updated) return reply.status(404).send({ error: "Bill not found" });
      const { before, after } = updated;
      // A change everyone sees emails everyone; otherwise only the people whose share moved,
      // so a save that changed nothing emails no one.
      const changedForAll =
        before.title !== after.title ||
        before.totalAmount !== after.totalAmount ||
        before.currency !== after.currency ||
        before.paidBy !== after.paidBy ||
        before.group !== after.group ||
        before.groupOwnerId !== after.groupOwnerId;
      await notifySaved(
        request.userId,
        request.userName,
        after,
        "bill_updated",
        changedForAll ? undefined : (name) => shareOf(before, name) !== shareOf(after, name),
        before,
      );
      return after;
    } catch (error) {
      return handleRepositoryError(reply, error);
    }
  });

  // shortcut: count-then-write, so parallel uploads can pass the cap by a few; fine for a soft quota.
  const atPhotoQuota = async (userId: string) =>
    (await billRepository.countPhotos(userId)) >= MAX_USER_PHOTOS;
  const quotaError = {
    error: `You've stored ${MAX_USER_PHOTOS} receipt photos. Remove some to add more.`,
  };
  async function sendPhotoNotAdded(billId: string, userId: string, reply: FastifyReply) {
    const bill = await billRepository.findOwnedById(billId, userId);
    if (!bill) return reply.status(404).send({ error: "Bill not found" });
    return (bill.photos?.length ?? 0) >= MAX_BILL_PHOTOS
      ? reply.status(409).send({ error: `A bill can have up to ${MAX_BILL_PHOTOS} photos.` })
      : reply.status(404).send({ error: "Photo not found" });
  }

  app.post<{ Params: { id: string }; Body: unknown }>(
    "/bills/:id/photos",
    { bodyLimit: Math.ceil((MAX_BILL_PHOTO_BYTES * 4) / 3) + 1024 },
    async (request, reply) => {
      const parsed = photoInput.safeParse(request.body);
      if (!parsed.success) return sendInvalidBillData(reply, parsed.error.issues);
      const photo = parseImageDataUrl(parsed.data.dataUrl);
      if (photo.data.length > MAX_BILL_PHOTO_BYTES)
        return reply.status(413).send({ error: "Photo is too large" });
      if (await atPhotoQuota(request.userId)) return reply.status(409).send(quotaError);
      const bill = await billRepository.addPhoto(request.params.id, request.userId, photo);
      if (bill) return reply.status(201).send(bill);
      return sendPhotoNotAdded(request.params.id, request.userId, reply);
    },
  );

  // With photo storage the browser asks for a signed upload, sends the photo straight to storage,
  // then PUTs to put it on the bill. Without storage `upload` is null and it uses the POST above.
  app.post<{ Params: { id: string } }>("/bills/:id/photos/upload", async (request, reply) => {
    if (await atPhotoQuota(request.userId)) return reply.status(409).send(quotaError);
    const started = await billRepository.startPhotoUpload(request.params.id, request.userId);
    return started ?? reply.status(404).send({ error: "Bill not found" });
  });

  app.put<{ Params: { id: string; photoId: string } }>(
    "/bills/:id/photos/:photoId",
    async (request, reply) => {
      const { id, photoId } = request.params;
      try {
        const bill = await billRepository.finishPhotoUpload(id, request.userId, photoId);
        return bill ?? (await sendPhotoNotAdded(id, request.userId, reply));
      } catch (error) {
        return handleRepositoryError(reply, error);
      }
    },
  );

  // Whoever added the bill, and everyone with access to its group, can view its photos.
  app.get<{ Params: { id: string; photoId: string } }>(
    "/bills/:id/photos/:photoId",
    async (request, reply) => {
      const found = await billRepository.findWithOwner(request.params.id);
      const groupOwnerId = found?.bill.groupOwnerId ?? found?.ownerId;
      const allowed =
        found &&
        groupOwnerId &&
        found.bill.photos?.includes(request.params.photoId) &&
        (found.ownerId === request.userId ||
          groupOwnerId === request.userId ||
          (found.bill.group &&
            (await groupRepository.findOwned(groupOwnerId, found.bill.group))?.memberLinks.some(
              (link) => link.userId === request.userId,
            )));
      const photo = allowed
        ? await billRepository.findPhoto(request.params.id, request.params.photoId)
        : null;
      if (!photo) return reply.status(404).send({ error: "Photo not found" });
      if ("url" in photo)
        return reply.header("Cache-Control", "private, max-age=3600").redirect(photo.url);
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
        const participant = result.data.participant.trim();
        // Same daily limit as reminders, so toggling settled can't flood an inbox.
        const key = `settled:${bill.id}:${participant.toLowerCase()}`;
        if (result.data.settled && coolingDown(key) <= 0) {
          const sent = await notifySaved(
            request.userId,
            request.userName,
            bill,
            "bill_settled",
            (name) => sameName(name, participant),
          );
          if (sent) markNotified(key);
        }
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
      const split = bill.splits?.find((s) => sameName(s.participant, participant));
      if (!split || split.settled || split.amount <= 0)
        return reply
          .status(400)
          .send({ error: `${participant} doesn't owe anything on this bill.` });
      const key = `${bill.id}:${participant.trim().toLowerCase()}`;
      const wait = coolingDown(key);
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
        (name) => sameName(name, participant),
      );
      if (!sent)
        return reply.status(409).send({
          error: `${participant} isn't linked to a friend's account, so there's no one to remind.`,
        });
      markNotified(key);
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
