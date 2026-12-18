import type { FastifyReply, FastifyRequest } from "fastify";
import type {} from "../types/fastify.js";

interface SessionUser {
  id: string;
  name?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
}

interface Session {
  user: SessionUser;
}

export type GetSession = (headers: Record<string, unknown>) => Promise<Session | null>;

export type RequireAuth = ReturnType<typeof createRequireAuth>;

export function createRequireAuth(getSession: GetSession) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    const headers = request.headers as Record<string, unknown>;
    const session = await getSession(headers);

    if (!session) {
      return reply.status(401).send({ error: "Unauthorized" });
    }

    request.userId = session.user.id;
    request.userName = session.user.name ?? null;
    request.userEmail = session.user.email ?? null;
    request.userEmailVerified = session.user.emailVerified === true;
  };
}
