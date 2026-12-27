import type { IncomingHttpHeaders } from "node:http";
import { fromNodeHeaders } from "better-auth/node";
import { buildApp } from "./app.js";
import { MongooseBillRepository } from "./repositories/bill-repository.js";
import { MongooseProfileRepository } from "./repositories/profile-repository.js";
import { MongooseGroupRepository } from "./repositories/group-repository.js";
import {
  MongooseFriendRepository,
  removeDuplicateInvites,
} from "./repositories/friend-repository.js";
import { MongooseNotificationRepository } from "./repositories/notification-repository.js";
import { MongooseEmailQuotaRepository } from "./repositories/email-quota-repository.js";
import { MongoUserDirectory } from "./repositories/user-directory.js";
import { createPhotoStorage } from "./create-photo-storage.js";
import { createNotifier, createBrevoMailer } from "./notifier.js";

async function runProduction(): Promise<void> {
  const [{ clientOrigins, env }, { auth, authClient, rateLimitRows }, database, { authRoute }] =
    await Promise.all([
      import("./config.js"),
      import("./auth.js"),
      import("./database.js"),
      import("./routes/auth.js"),
    ]);

  const photoStorage = await createPhotoStorage(env, clientOrigins);
  const profileRepository = new MongooseProfileRepository(undefined, photoStorage);
  const notificationRepository = new MongooseNotificationRepository();
  const userDirectory = new MongoUserDirectory(authClient.db(), photoStorage);
  // Fastify's logger exists only after buildApp, so the notifier logs through this forwarder.
  const log = {
    info: (message: string) => app.log.info(message),
    error: (error: unknown, message: string) => app.log.error({ err: error }, message),
  };
  const notifier = createNotifier({
    notificationRepository,
    profileRepository,
    userDirectory,
    emailQuota: new MongooseEmailQuotaRepository(),
    sendEmail: createBrevoMailer(env.BREVO_API_KEY, env.EMAIL_FROM, log),
    appUrl: clientOrigins[0] ?? env.CLIENT_ORIGIN,
    log,
  });
  const app = await buildApp({
    corsOrigin: clientOrigins,
    billRepository: new MongooseBillRepository(undefined, undefined, photoStorage),
    profileRepository,
    groupRepository: new MongooseGroupRepository(),
    friendRepository: new MongooseFriendRepository(),
    notificationRepository,
    userDirectory,
    notifier,
    getSession: (headers: Record<string, unknown>) =>
      auth.api.getSession({ headers: fromNodeHeaders(headers as IncomingHttpHeaders) }),
    authPlugin: async (instance) => {
      await authRoute(instance, {
        authHandler: (request) => auth.handler(request),
        resolveHandleEmail: async (handle) =>
          (await userDirectory.findByHandle(handle))?.email ?? null,
      });
    },
    rateLimit: env.NODE_ENV === "production",
    logger: true,
  });

  app.addHook("onClose", async () => {
    await notifier.flush();
    await authClient.close();
    await database.disconnectFromDatabase();
  });

  await database.connectToDatabase();
  // Not worth staying down for: without it invites still work, they can only repeat.
  await removeDuplicateInvites().catch((error: unknown) =>
    log.error(error, "removing duplicate invites failed"),
  );
  // Without it old counts only pile up; the limits still work.
  await rateLimitRows
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => log.error(error, "login limit clean-up index failed"));
  await app.listen({ port: env.PORT, host: env.HOST });
  // Render sends SIGTERM on deploy; close() lets in-flight requests finish and runs onClose.
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void app.close());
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
