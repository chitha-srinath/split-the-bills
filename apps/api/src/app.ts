import cors from "@fastify/cors";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyPluginAsync,
  type FastifyRequest,
} from "fastify";
import type { BillRepository } from "./repositories/bill-repository.js";
import { createRequireAuth, type GetSession } from "./plugins/require-auth.js";
import { billsRoute } from "./routes/bills.js";
import { publicBillsRoute } from "./routes/public-bills.js";
import { groupsRoute } from "./routes/groups.js";
import { profileRoute } from "./routes/profile.js";
import { healthRoute } from "./routes/health.js";
import { friendsRoute } from "./routes/friends.js";
import { notificationsRoute } from "./routes/notifications.js";
import type { Notifier } from "./notifier.js";
import type { FriendRepository } from "./repositories/friend-repository.js";
import type { NotificationRepository } from "./repositories/notification-repository.js";
import type { UserDirectory } from "./repositories/user-directory.js";
import type { ProfileRepository } from "./repositories/profile-repository.js";

import type { GroupRepository } from "./repositories/group-repository.js";

export interface AppDependencies {
  corsOrigin?: string | string[] | boolean;
  billRepository: BillRepository;
  profileRepository: ProfileRepository;
  groupRepository: GroupRepository;
  friendRepository: FriendRepository;
  notificationRepository: NotificationRepository;
  userDirectory: UserDirectory;
  notifier: Notifier;
  getSession: GetSession;
  authPlugin?: FastifyPluginAsync;
  /** Hourly friend lookup limit; on unless false. */
  rateLimit?: boolean;
  /** Tests pass a stream to read the log. */
  logger?: boolean | { stream: { write(line: string): void } };
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger
      ? {
          ...(deps.logger === true ? {} : deps.logger),
          serializers: {
            // The route pattern, never the address: that can hold share, invite and reset tokens or an email.
            req: (request: FastifyRequest) => ({
              method: request.method,
              route: request.routeOptions?.url,
              remoteAddress: request.ip,
            }),
          },
        }
      : false,
  });
  // Fastify's default also logs the address.
  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ statusCode: 404, error: "Not Found", message: "Not found" }),
  );
  // Fastify's default reply repeats the error text, which can name the database host.
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) return reply.send(error);
    request.log.error({ err: error }, "request failed");
    return reply.status(500).send({
      statusCode: 500,
      error: "Internal Server Error",
      message: "Something went wrong. Try again.",
    });
  });
  const {
    billRepository,
    profileRepository,
    groupRepository,
    friendRepository,
    notificationRepository,
    userDirectory,
    notifier,
    getSession,
  } = deps;

  await app.register(cors, {
    origin: deps.corsOrigin ?? false,
    credentials: true,
    // The plugin allows only GET, HEAD and POST by default.
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
  });

  const requireAuth = createRequireAuth(getSession);

  // Register auth plugin at root if provided (preserves /api/auth/* without double-prefixing)
  if (deps.authPlugin) {
    await app.register(deps.authPlugin);
  }

  // Register public routes under /api (no auth)
  app.register(healthRoute, { prefix: "/api" });
  app.register(publicBillsRoute, { prefix: "/api", billRepository });

  // Register authenticated routes under /api
  app.register(billsRoute, {
    prefix: "/api",
    billRepository,
    groupRepository,
    userDirectory,
    notifier,
    requireAuth,
  });
  app.register(groupsRoute, {
    prefix: "/api",
    billRepository,
    profileRepository,
    groupRepository,
    friendRepository,
    userDirectory,
    notifier,
    requireAuth,
  });
  app.register(friendsRoute, {
    prefix: "/api",
    rateLimit: deps.rateLimit,
    billRepository,
    friendRepository,
    groupRepository,
    userDirectory,
    notifier,
    requireAuth,
  });
  app.register(notificationsRoute, { prefix: "/api", notificationRepository, requireAuth });
  app.register(profileRoute, {
    prefix: "/api",
    profileRepository,
    requireAuth,
  });

  return app;
}
