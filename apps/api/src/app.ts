import cors from "@fastify/cors";
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from "fastify";
import type { BillRepository } from "./repositories/bill-repository.js";
import { createRequireAuth } from "./plugins/require-auth.js";
import { billsRoute } from "./routes/bills.js";
import { publicBillsRoute } from "./routes/public-bills.js";
import { groupsRoute } from "./routes/groups.js";
import { profileRoute } from "./routes/profile.js";
import { healthRoute } from "./routes/health.js";
import { shareRoute } from "./routes/share.js";
import {
  InMemoryProfileRepository,
  type ProfileRepository,
} from "./repositories/profile-repository.js";

import { InMemoryGroupRepository, type GroupRepository } from "./repositories/group-repository.js";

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
  billRepository?: BillRepository;
  profileRepository?: ProfileRepository;
  groupRepository?: GroupRepository;
  getSession?: GetSession;
  authPlugin?: FastifyPluginAsync;
  /** @deprecated compatibility alias; new composition uses billRepository. */
  billRepo?: BillRepository;
  /** @deprecated compatibility alias; new composition uses getSession. */
  sessionResolver?: GetSession;
  /** @deprecated compatibility input; production composition supplies authPlugin. */
  authHandler?: (request: Request) => Promise<Response>;
  logger?: boolean;
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });
  const billRepository = deps.billRepository ?? deps.billRepo;
  if (!billRepository) throw new Error("billRepository is required");
  const profileRepository = deps.profileRepository ?? new InMemoryProfileRepository();
  const getSession = deps.getSession ?? deps.sessionResolver;
  if (!getSession) throw new Error("getSession is required");

  await app.register(cors, {
    origin: deps.corsOrigin ?? false,
    credentials: true,
  });

  const requireAuth = createRequireAuth(getSession);

  if (deps.authHandler) {
    const { authRoute } = await import("./routes/auth.js");
    await app.register(authRoute, { authHandler: deps.authHandler });
  }

  // Register auth plugin at root if provided (preserves /api/auth/* without double-prefixing)
  if (deps.authPlugin) {
    await app.register(deps.authPlugin);
  }

  // Register public routes under /api (no auth)
  app.register(healthRoute, { prefix: "/api" });
  app.register(publicBillsRoute, { prefix: "/api", billRepository });
  app.register(shareRoute, { prefix: "/api", billRepo: billRepository });

  // Register authenticated routes under /api
  app.register(billsRoute, {
    prefix: "/api",
    billRepository,
    requireAuth,
  });
  app.register(groupsRoute, {
    prefix: "/api",
    billRepository,
    profileRepository,
    groupRepository: deps.groupRepository ?? new InMemoryGroupRepository(),
    requireAuth,
  });
  app.register(profileRoute, {
    prefix: "/api",
    profileRepository,
    requireAuth,
  });

  return app;
}
