import "dotenv/config";
import type { IncomingHttpHeaders } from "node:http";
import { fromNodeHeaders } from "better-auth/node";
import { buildApp } from "./app.js";
import { auth, authClient } from "./auth.js";
import { connectToDatabase, disconnectFromDatabase } from "./database.js";
import { MongooseBillRepository } from "./repositories/bill-repository.js";
import { MongooseProfileRepository } from "./repositories/profile-repository.js";

const app = await buildApp({
  billRepository: new MongooseBillRepository(),
  profileRepository: new MongooseProfileRepository(),
  getSession: (headers: Record<string, unknown>) =>
    auth.api.getSession({ headers: fromNodeHeaders(headers as IncomingHttpHeaders) }),
  authHandler: (request) => auth.handler(request),
  corsOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
  logger: true,
});

app.addHook("onClose", async () => {
  await authClient.close();
  await disconnectFromDatabase();
});

const start = async () => {
  try {
    await connectToDatabase();
    const port = Number(process.env.PORT ?? 3000);
    await app.listen({ port, host: "0.0.0.0" });
    app.log.info(`Backend running at http://localhost:${port}`);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
};

start();
