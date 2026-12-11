import type { FastifyInstance, FastifyPluginOptions } from "fastify";
import type { RequireAuth } from "../plugins/require-auth.js";
import { z } from "zod";
import type { NotificationRepository } from "../repositories/notification-repository.js";

export interface NotificationsRouteOptions extends FastifyPluginOptions {
  notificationRepository: NotificationRepository;
  requireAuth: RequireAuth;
}

const readInput = z
  .object({
    ids: z.array(z.string()).max(100).optional(),
    before: z.string().datetime().optional(),
  })
  .strict();

export async function notificationsRoute(app: FastifyInstance, options: NotificationsRouteOptions) {
  const { notificationRepository, requireAuth } = options;
  app.addHook("preHandler", requireAuth);

  app.get("/notifications", (request) => notificationRepository.list(request.userId));

  /** Marks the given ids read, or all of them when no ids are sent; `before` skips newer ones the client has not seen. */
  app.post<{ Body: unknown }>("/notifications/read", async (request, reply) => {
    const parsed = readInput.safeParse(request.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: "Invalid notification ids." });
    const { ids, before } = parsed.data;
    await notificationRepository.markRead(
      request.userId,
      ids,
      before ? new Date(before) : undefined,
    );
    return reply.status(204).send();
  });
}
