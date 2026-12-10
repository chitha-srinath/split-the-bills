import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { NotificationRepository } from "../repositories/notification-repository.js";

type RequireAuth = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface NotificationsRouteOptions extends FastifyPluginOptions {
  notificationRepository: NotificationRepository;
  requireAuth: RequireAuth;
}

const readInput = z.object({ ids: z.array(z.string()).max(100).optional() }).strict();

export async function notificationsRoute(app: FastifyInstance, options: NotificationsRouteOptions) {
  const { notificationRepository, requireAuth } = options;
  app.addHook("preHandler", requireAuth);

  app.get("/notifications", (request) => notificationRepository.list(request.userId));

  /** Marks the given ids read, or all of them when no ids are sent. */
  app.post<{ Body: unknown }>("/notifications/read", async (request, reply) => {
    const parsed = readInput.safeParse(request.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: "Invalid notification ids." });
    await notificationRepository.markRead(request.userId, parsed.data.ids);
    return reply.status(204).send();
  });
}
