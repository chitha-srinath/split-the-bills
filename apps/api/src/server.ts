import type { IncomingHttpHeaders } from "node:http";
import { fromNodeHeaders } from "better-auth/node";
import { buildApp } from "./app.js";
import { InMemoryBillRepository, MongooseBillRepository } from "./repositories/bill-repository.js";
import {
  InMemoryProfileRepository,
  MongooseProfileRepository,
} from "./repositories/profile-repository.js";

import {
  InMemoryGroupRepository,
  MongooseGroupRepository,
} from "./repositories/group-repository.js";

async function runSmoke(): Promise<void> {
  let authMounts = 0;
  const app = await buildApp({
    corsOrigin: false,
    billRepository: new InMemoryBillRepository(),
    profileRepository: new InMemoryProfileRepository(),
    groupRepository: new InMemoryGroupRepository(),
    getSession: async () => null,
    authPlugin: async (instance) => {
      authMounts += 1;
      instance.get("/api/auth/sentinel", async () => ({ ok: true }));
    },
  });

  try {
    await app.ready();
    const response = await app.inject({ method: "GET", url: "/api/auth/sentinel" });
    if (authMounts !== 1 || response.statusCode !== 200) {
      throw new Error("Auth plugin smoke verification failed");
    }
  } finally {
    await app.close();
  }
}

async function runProduction(): Promise<void> {
  const [{ clientOrigins, env }, { auth, authClient }, database, { authRoute }] = await Promise.all(
    [
      import("./config.js"),
      import("./auth.js"),
      import("./database.js"),
      import("./routes/auth.js"),
    ],
  );

  const app = await buildApp({
    corsOrigin: clientOrigins,
    billRepository: new MongooseBillRepository(),
    profileRepository: new MongooseProfileRepository(),
    groupRepository: new MongooseGroupRepository(),
    getSession: (headers: Record<string, unknown>) =>
      auth.api.getSession({ headers: fromNodeHeaders(headers as IncomingHttpHeaders) }),
    authPlugin: async (instance) => {
      await authRoute(instance, { authHandler: (request) => auth.handler(request) });
    },
    logger: true,
  });

  app.addHook("onClose", async () => {
    await authClient.close();
    await database.disconnectFromDatabase();
  });

  await database.connectToDatabase();
  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info(`Backend running at http://${env.HOST}:${env.PORT}`);
}

async function start(): Promise<void> {
  try {
    if (process.argv.includes("--smoke")) {
      await runSmoke();
      return;
    }
    await runProduction();
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}

await start();
