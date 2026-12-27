import {
  type Bill,
  type CreateBillInput,
  IMAGE_DATA_URL,
  MAX_BILL_PHOTO_BYTES,
  MAX_BILL_PHOTOS,
  MAX_USER_BILLS,
  MAX_USER_PHOTOS,
  createBillSchema,
  isSelfParticipant,
  resolveSelfAliases,
  sameName,
  settleBillSchema,
  shareBillSchema,
  toGroupId,
} from "@bill-splitter/core";
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import type { RequireAuth } from "../plugins/require-auth.js";
import type {} from "../types/fastify.js";
import {
  type BillRepository,
  hideShareToken,
  RepositoryValidationError,
} from "../repositories/bill-repository.js";
import type { GroupRepository } from "../repositories/group-repository.js";
import type { UserDirectory } from "../repositories/user-directory.js";
import type { Notifier, PersonalNotification, SentNotificationType } from "../notifier.js";
import { parseImageDataUrl } from "../photo-storage.js";
import { sharedGroupId } from "./groups.js";
import { z } from "zod";

// base64 is 4/3 the size of the bytes; the decoded size is checked again after parsing.
const photoInput = z.strictObject({
  dataUrl: z
    .string()
    .max(Math.ceil((MAX_BILL_PHOTO_BYTES * 4) / 3) + 64, "Photo is too large")
    .regex(IMAGE_DATA_URL, "Photo must be a JPEG, PNG or WebP image"),
});
/** One "settled" email per person per bill a day, so toggling settled can't flood an inbox. */
const SETTLED_COOLDOWN_MS = 24 * 60 * 60 * 1000;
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
  // last notice on the split when the API runs on several instances.
  const lastNotified = new Map<string, number>();
  const coolingDown = (key: string) =>
    Date.now() - (lastNotified.get(key) ?? -Infinity) < SETTLED_COOLDOWN_MS;
  /** Records a notification and drops expired entries, so the map stays bounded. */
  const markNotified = (key: string) => {
    const now = Date.now();
    for (const [k, at] of lastNotified) if (now - at >= SETTLED_COOLDOWN_MS) lastNotified.delete(k);
    lastNotified.set(key, now);
  };

  /**
   * Notifies everyone else with access to the bill's group, each with their own share.
   * `only` picks which member names to notify (default: all); returns how many were notified.
   * `settle` is the share that was marked: the bill's payer is told about that share, not their own.
   */
  async function notifyMembers(
    userId: string,
    fromName: string | null | undefined,
    bill: Bill,
    type: SentNotificationType,
    only?: (name: string) => boolean,
    before?: Bill,
    settle?: { participant: string; reopened: boolean; inAppOnly: boolean; key: string },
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
    await notifier.notifyEach(
      userId,
      type,
      links.map((link): PersonalNotification => {
        const paidBack = settle !== undefined && !sameName(link.name, settle.participant);
        const shareName = paidBack ? settle.participant : link.name;
        return {
          userId: link.userId,
          data: {
            fromName: fromName ?? "A friend",
            groupName: group.name,
            groupId: link.groupId,
            billTitle: bill.title,
            amount: shareOf(bill, shareName),
            ...(paidBack ? { paidShareOf: shareName } : {}),
            ...(settle?.reopened ? { reopened: true } : {}),
            ...(before
              ? {
                  previousAmount: shareOf(before, link.name),
                  photoCount: bill.photos?.length ?? 0,
                }
              : {}),
            currency: bill.currency,
          },
          details: {
            totalAmount: bill.totalAmount,
            paidBy: bill.paidBy,
            splitMode: bill.splitMode,
            participant: shareName,
            previousPhotoCount: before?.photos?.length ?? 0,
            inAppOnly: settle?.inAppOnly,
            // Repeated edits replace the earlier notice, so they can't fill anyone's list.
            key: settle?.key ?? (before && `updated:${bill.id}`),
          },
        };
      }),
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

  /**
   * For a bill just saved in a shared group: if the user lost access meanwhile, the bill missed the
   * handover to the group's owner and nobody could change it, so hand it over now.
   */
  async function handOverIfLeft(
    userId: string,
    sharedGroupId: string | undefined,
    { input, groupOwnerId }: { input: CreateBillInput; groupOwnerId?: string },
  ) {
    if (!sharedGroupId || !groupOwnerId) return;
    try {
      if (!(await groupRepository.findShared(sharedGroupId.slice(2), userId)))
        await billRepository.handOver(userId, groupOwnerId, input.group ?? undefined);
    } catch (error) {
      // The bill is saved: an error here must not read as a failed save.
      app.log.error(error, "checking group access after saving a bill failed");
    }
  }

  async function saveEdit(
    request: FastifyRequest,
    reply: FastifyReply,
    id: string,
    input: CreateBillInput,
  ) {
    const filed = await fileInGroup(request.userId, input);
    if (!filed) return reply.status(404).send({ error: "Group not found" });
    const updated = await billRepository.update(
      id,
      request.userId,
      filed.input,
      filed.groupOwnerId,
    );
    if (!updated) return reply.status(404).send({ error: "Bill not found" });
    const { before, after } = updated;
    await handOverIfLeft(request.userId, input.sharedGroupId, filed);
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
  }

  /** Leaving a shared group ends changes to the bills you added there: they count in its balances. */
  async function leftBillsGroup(userId: string, billId: string) {
    const found = await billRepository.findWithOwner(billId);
    // Other people's bills are refused by each route's own ownership check.
    if (!found?.bill.groupOwnerId || found.ownerId !== userId) return false;
    const group = await groupRepository.findOwned(found.bill.groupOwnerId, found.bill.group ?? "");
    return !group?.memberLinks.some((link) => link.userId === userId);
  }
  const sendLeftGroup = (reply: FastifyReply) =>
    reply.status(403).send({ error: "You're no longer in this bill's group." });

  app.addHook("preHandler", requireAuth);

  app.addHook<{ Params: { id?: string } }>("preHandler", async (request, reply) => {
    const { id } = request.params;
    if (request.method === "GET" || request.method === "HEAD" || !id) return;
    if (await leftBillsGroup(request.userId, id)) return sendLeftGroup(reply);
  });

  /** `include=shared` adds the bills others filed in groups shared with the user. */
  app.get<{ Querystring: { include?: string } }>("/bills", async (request) => {
    const mine = await billRepository.listByUser(request.userId);
    const shared =
      request.query.include === "shared" ? await groupRepository.listShared(request.userId) : [];
    const lists = await billRepository.listGroups(shared);
    // The owner's own bills store no groupOwnerId; without it they'd read as the viewer's ledger.
    const others = lists.flatMap((bills, i) =>
      bills
        .filter((bill) => bill.createdBy !== request.userId)
        .map((bill) => ({ ...bill, groupOwnerId: shared[i]!.ownerId })),
    );
    return { bills: [...mine, ...others].map((bill) => hideShareToken(bill, request.userId)) };
  });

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
      // Sent again after a lost reply: the first try did add the bill, so this changes that one.
      const { requestId } = result.data;
      const earlierId =
        requestId && (await billRepository.findIdByRequest(request.userId, requestId));
      if (earlierId) {
        // The hook above only sees bills named in the address.
        if (await leftBillsGroup(request.userId, earlierId)) return sendLeftGroup(reply);
        return await saveEdit(request, reply, earlierId, result.data);
      }
      // shortcut: count-then-write, so parallel saves can pass the cap by a few; fine for a soft quota.
      if ((await billRepository.countBills(request.userId)) >= MAX_USER_BILLS)
        return reply
          .status(409)
          .send({ error: `You've added ${MAX_USER_BILLS} bills. Delete some to add more.` });
      const filed = await fileInGroup(request.userId, result.data);
      if (!filed) return reply.status(404).send({ error: "Group not found" });
      const bill = await billRepository.create(request.userId, filed.input, filed.groupOwnerId);
      await handOverIfLeft(request.userId, result.data.sharedGroupId, filed);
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
      return await saveEdit(request, reply, request.params.id, result.data);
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
        const before = await billRepository.findOwnedById(request.params.id, request.userId);
        const bill = await billRepository.toggleSettle(
          request.params.id,
          request.userId,
          result.data,
        );
        if (!bill) {
          return reply.status(404).send({ error: "Bill not found" });
        }
        const participant = result.data.participant.trim();
        const { settled } = result.data;
        const key = `settled:${bill.id}:${participant.toLowerCase()}`;
        const changed = before?.splits?.some(
          (split) => split.participant === participant && split.settled !== settled,
        );
        // The app keeps one notification per share, with the latest state; only the first "settled" of the day is emailed too.
        if (changed) {
          const inAppOnly = !settled || coolingDown(key);
          const sent = await notifySaved(
            request.userId,
            request.userName,
            bill,
            "bill_settled",
            (name) => sameName(name, participant) || sameName(name, bill.paidBy ?? ""),
            undefined,
            { participant, reopened: !settled, inAppOnly, key },
          );
          if (sent && !inAppOnly) markNotified(key);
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
