import cors from "@fastify/cors";
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from "fastify";
import type { BillRepository } from "./repositories/bill-repository.js";
import { createRequireAuth } from "./plugins/require-auth.js";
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

interface SessionUser {
  id: string;
  name?: string | null;
  email?: string | null;
}

interface Session {
  user: SessionUser;
}

type GetSession = (headers: Record<string, unknown>) => Promise<Session | null>;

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
  logger?: boolean;
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });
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
