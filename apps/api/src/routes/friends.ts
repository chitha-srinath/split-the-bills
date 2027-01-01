import type { FriendEntry, FriendLookup, FriendsResponse } from "@bill-splitter/core";
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import type { RequireAuth } from "../plugins/require-auth.js";
import { z } from "zod";
import type { Notifier } from "../notifier.js";
import type { BillRepository } from "../repositories/bill-repository.js";
import type { FriendRepository, Friendship } from "../repositories/friend-repository.js";
import type { GroupRepository } from "../repositories/group-repository.js";
import type { UserDirectory } from "../repositories/user-directory.js";

export interface FriendsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
  friendRepository: FriendRepository;
  groupRepository: GroupRepository;
  userDirectory: UserDirectory;
  notifier: Notifier;
  requireAuth: RequireAuth;
  rateLimit?: boolean;
}

/** Lookups by email reveal whether an account exists, so each user gets a small hourly budget. */
export const ADD_FRIEND_LIMIT = 20;
const HOUR = 60 * 60 * 1000;

const addFriendInput = z.strictObject({ query: z.string().trim().min(2).max(254) });
const isEmail = (value: string) => z.email().safeParse(value).success;
/**
 * A request `me` sent by email. Only its addressee may see it: `me` gets the same invite entry as
 * for an email without an account, or the two together would tell whose email it is.
 */
const isHiddenRequest = (row: Friendship, me: string) =>
  row.requesterId === me && row.status === "pending" && row.inviteEmail !== null;

export async function friendsRoute(app: FastifyInstance, options: FriendsRouteOptions) {
  const {
    billRepository,
    friendRepository,
    groupRepository,
    userDirectory,
    notifier,
    requireAuth,
    rateLimit = true,
  } = options;
  app.addHook("preHandler", requireAuth);
  // shortcut: per-process memory, so the budget resets on restart and is per instance; move to Redis when the API runs on several instances.
  const recentAdds = new Map<string, number[]>();

  async function myName(request: FastifyRequest) {
    return (
      request.userName ??
      (await userDirectory.describe([request.userId])).get(request.userId)?.name ??
      "A friend"
    );
  }

  /** New friends need no open email invites between them. Never fails the accept that led here. */
  async function dropInvites(a: string, b: string) {
    try {
      const people = await userDirectory.describe([a, b]);
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const) {
        const person = people.get(to);
        if (person?.emailVerified && person.email)
          await friendRepository.dropInvite(from, person.email.toLowerCase());
      }
    } catch (error) {
      app.log.error(error, "dropping answered invites failed");
    }
  }

  app.get("/friends", async (request): Promise<FriendsResponse> => {
    const me = request.userId;
    const rows = await friendRepository.list(me);
    const people = await userDirectory.describe(
      rows.flatMap((row) => (row.addresseeId ? [row.requesterId, row.addresseeId] : [])),
    );
    const result: FriendsResponse = { friends: [], incoming: [], outgoing: [], invited: [] };
    for (const row of rows) {
      if (row.addresseeId && isHiddenRequest(row, me)) continue;
      if (!row.addresseeId) {
        if (row.inviteEmail) result.invited.push({ id: row.id, email: row.inviteEmail });
        continue;
      }
      const other = people.get(row.requesterId === me ? row.addresseeId : row.requesterId);
      if (!other) continue; // account deleted
      // Never expose another user's email: a pending request may come from a stranger.
      const entry: FriendEntry = {
        id: row.id,
        userId: other.userId,
        name: other.name,
        handle: other.handle,
        avatar: other.avatar,
      };
      if (row.status === "accepted") result.friends.push(entry);
      else (row.requesterId === me ? result.outgoing : result.incoming).push(entry);
    }
    result.friends.sort((a, b) => a.name.localeCompare(b.name));
    return result;
  });

  /** Asking, cancelling and asking again leaves one notice per sender: the latest. */
  const requestKey = (senderId: string) => `friend_request:${senderId}`;
  /**
   * Counts emails per account, whether added by @handle or email. Past the limit the request still
   * shows in the app; answering differently would tell whose email it is.
   */
  const requestDetails = async (senderId: string, userId: string) => ({
    key: requestKey(senderId),
    inAppOnly: !(await notifier.mayInvite(senderId, userId)),
  });

  /** Spends one of the user's hourly lookups; false (and a 429 sent) when none are left. */
  function spendLookup(request: FastifyRequest, reply: FastifyReply) {
    if (!rateLimit) return true;
    const now = Date.now();
    for (const [userId, times] of recentAdds)
      if (now - times.at(-1)! >= HOUR) recentAdds.delete(userId);
    const recent = (recentAdds.get(request.userId) ?? []).filter((at) => now - at < HOUR);
    if (recent.length >= ADD_FRIEND_LIMIT) {
      reply.header("Retry-After", String(Math.ceil((recent[0]! + HOUR - now) / 1000)));
      void reply.status(429).send({ error: "Too many friend lookups. Try again in a while." });
      return false;
    }
    recentAdds.set(request.userId, [...recent, now]);
    return true;
  }

  /** What adding `query` would do, for the Add-a-friend preview. Never reveals emails. */
  app.get<{ Querystring: { q?: string } }>(
    "/friends/lookup",
    async (request, reply): Promise<FriendLookup | FastifyReply> => {
      const parsed = addFriendInput.safeParse({ query: request.query.q ?? "" });
      if (!parsed.success)
        return reply.status(400).send({ error: "Enter an @handle or an email." });
      if (!spendLookup(request, reply)) return reply;
      const { query } = parsed.data;
      const email = isEmail(query) ? query.toLowerCase() : null;
      const target = email
        ? await userDirectory.findByEmail(email)
        : await userDirectory.findByHandle(query);
      if (!target) return email ? { status: "email" } : { status: "not_found" };
      if (target.userId === request.userId) return { status: "self" };
      const { userId, name, handle, avatar } = target;
      const person = { userId, name, handle, avatar };
      const existing = await friendRepository.between(request.userId, target.userId);
      const sent = existing?.status === "pending" && existing.requesterId === request.userId;
      if (email && (!existing || sent)) return { status: "email" };
      if (!existing || isHiddenRequest(existing, request.userId))
        return { status: "found", person };
      if (sent) return { status: "requested", person };
      return { status: existing.status === "accepted" ? "friends" : "incoming", person };
    },
  );

  app.post<{ Body: unknown }>("/friends", async (request, reply) => {
    const parsed = addFriendInput.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: "Enter an @handle or an email." });
    if (!spendLookup(request, reply)) return reply;
    const { query } = parsed.data;
    const email = isEmail(query) ? query.toLowerCase() : null;
    const target = email
      ? await userDirectory.findByEmail(email)
      : await userDirectory.findByHandle(query);
    const me = request.userId;
    const existing =
      target && target.userId !== me ? await friendRepository.between(me, target.userId) : null;

    // An email gets the same reply and invite entry whether or not it has an account, like the
    // lookup preview, so it never reveals who is on the app. Sending again works for both.
    const sent = existing?.status === "pending" && existing.requesterId === me;
    if (email && (!existing || sent) && target?.userId !== me) {
      if (email === request.userEmail?.toLowerCase())
        return reply.status(400).send({ error: "That's your own email." });
      // Sign-up needs no email check, so unverified accounts could mass-mail strangers from our sender.
      if (!request.userEmailVerified)
        return reply.status(403).send({
          error:
            "Inviting by email needs a verified email. Verify yours from your Profile, or add them by @handle.",
        });
      // Before looking at `target`, so the refusal doesn't reveal whether the address has an account.
      if (!(await notifier.canEmail(me)))
        return reply
          .status(429)
          .send({ error: "You've sent a lot of emails today. Try again tomorrow." });
      if (!(await notifier.mayInvite(me, email)))
        return reply
          .status(429)
          .send({ error: "You've invited this person a few times today. Try again tomorrow." });
      const token = await friendRepository.invite(me, email);
      if (target) {
        // Always counted, like an invite: an email held back must not show in the sender's limit.
        const emailPaid = await notifier.spendEmail(me);
        // Null means a request between the two appeared meanwhile; the reply stays the same.
        const row = existing ?? (await friendRepository.request(me, target.userId, email));
        if (row) {
          const details = await requestDetails(me, target.userId);
          await notifier.notify(
            request.userId,
            [target.userId],
            "friend_request",
            { fromName: await myName(request), friendshipId: row.id },
            { ...details, emailPaid, inAppOnly: details.inAppOnly || !emailPaid },
          );
        }
      } else {
        await notifier.invite(me, email, await myName(request), token);
      }
      return reply.status(201).send({ status: "invited" });
    }
    if (!target)
      return reply.status(404).send({ error: `No one on the app has the handle ${query}.` });
    if (target.userId === me) return reply.status(400).send({ error: "You can't add yourself." });

    const person = { userId: target.userId, name: target.name, handle: target.handle };
    if (existing?.status === "accepted")
      return reply.status(409).send({ error: `You're already friends with ${target.name}.` });
    const hidden = existing && isHiddenRequest(existing, me) ? existing : null;
    if (sent && !hidden)
      return reply.status(409).send({ error: `You already sent ${target.name} a request.` });
    if (existing && !hidden) {
      // They already asked us: adding them back is accepting.
      if (!(await friendRepository.accept(existing.id, me)))
        return reply
          .status(409)
          .send({ error: `${target.name}'s request just changed. Refresh to see it.` });
      await dropInvites(me, target.userId);
      await notifier.notify(request.userId, [target.userId], "friend_accepted", {
        fromName: await myName(request),
      });
      return reply.status(201).send({ status: "accepted", friend: person });
    }
    const row = hidden
      ? await friendRepository.showRequest(hidden.id)
      : await friendRepository.request(me, target.userId);
    // Lost a race with a request between the same two people (double click, or both at once).
    if (!row)
      return reply
        .status(409)
        .send({ error: `You and ${target.name} already have a request. Refresh to see it.` });
    await notifier.notify(
      request.userId,
      [target.userId],
      "friend_request",
      { fromName: await myName(request), friendshipId: row.id },
      await requestDetails(me, target.userId),
    );
    return reply.status(201).send({ status: "requested", friend: person });
  });

  app.post<{ Params: { id: string } }>("/friends/:id/accept", async (request, reply) => {
    const row = await friendRepository.accept(request.params.id, request.userId);
    if (!row) return reply.status(404).send({ error: "Friend request not found." });
    await dropInvites(request.userId, row.requesterId);
    await notifier.notify(request.userId, [row.requesterId], "friend_accepted", {
      fromName: await myName(request),
    });
    return { status: "accepted" };
  });

  app.delete<{ Params: { id: string } }>("/friends/:id", async (request, reply) => {
    const row = await friendRepository.find(request.params.id, request.userId);
    if (!row) return reply.status(404).send({ error: "Friend not found." });
    // Group access needs a friendship, so ending one ends both people's access to each other's groups.
    // Revoke access before deleting the row: if any write fails, the row is still there to retry.
    const { requesterId, addresseeId, inviteEmail } = row;
    if (addresseeId) {
      await groupRepository.unlinkBetween(requesterId, addresseeId);
      await billRepository.handOver(requesterId, addresseeId);
      await billRepository.handOver(addresseeId, requesterId);
    } else if (inviteEmail) await friendRepository.dropHiddenRequest(requesterId, inviteEmail);
    await friendRepository.remove(row.id, request.userId);
    return reply.status(204).send();
  });

  /** Who sent an invite, so the app can ask before claiming it. */
  app.get<{ Params: { token: string } }>("/friends/invites/:token", async (request, reply) => {
    const invite = await friendRepository.findInvite(request.params.token, request.userId);
    if (!invite)
      return reply.status(404).send({ error: "This invite has expired or was already used." });
    const from = (await userDirectory.describe([invite.requesterId])).get(invite.requesterId);
    return {
      fromName: from?.name ?? "Someone",
      fromHandle: from?.handle ?? null,
      fromAvatar: from?.avatar ?? null,
    };
  });

  app.post<{ Params: { token: string } }>(
    "/friends/invites/:token/claim",
    async (request, reply) => {
      const row = await friendRepository.claimInvite(request.params.token, request.userId);
      if (!row)
        return reply.status(404).send({ error: "This invite has expired or was already used." });
      // The claimer may be the requester, when their own request was the one waiting.
      const inviter = row.requesterId === request.userId ? row.addresseeId! : row.requesterId;
      await dropInvites(request.userId, inviter);
      await notifier.notify(request.userId, [inviter], "friend_accepted", {
        fromName: await myName(request),
      });
      return { status: "accepted" };
    },
  );
}
