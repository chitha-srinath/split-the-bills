import type { IncomingHttpHeaders } from "node:http";
import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import type { BillRepository } from "./repositories/bill-repository.js";
import { authRoute } from "./routes/auth.js";
import { billsRoute } from "./routes/bills.js";
import { healthRoute } from "./routes/health.js";
import { shareRoute } from "./routes/share.js";

export interface BuildAppOptions {
  billRepo: BillRepository;
  sessionResolver: (headers: IncomingHttpHeaders) => Promise<{ user: { id: string } } | null>;
  authHandler: (request: Request) => Promise<Response>;
  corsOrigin?: string | string[] | boolean;
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const {
    billRepo,
    sessionResolver,
    authHandler,
    corsOrigin = process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
    logger = false,
  } = options;

  const app = Fastify({ logger });

  await app.register(cors, {
    origin: corsOrigin,
    credentials: true,
  });

  await app.register(authRoute, { authHandler });
  app.register(healthRoute, { prefix: "/api" });
  app.register(shareRoute, { prefix: "/api", billRepo });
  app.register(billsRoute, { prefix: "/api", billRepo, sessionResolver });

  return app;
}
