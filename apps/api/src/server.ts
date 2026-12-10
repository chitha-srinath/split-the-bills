import type { IncomingHttpHeaders } from "node:http";
import { fromNodeHeaders } from "better-auth/node";
import { buildApp } from "./app.js";
import { MongooseBillRepository } from "./repositories/bill-repository.js";
import { MongooseProfileRepository } from "./repositories/profile-repository.js";
import { MongooseGroupRepository } from "./repositories/group-repository.js";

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
    await runProduction();
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}

await start();
