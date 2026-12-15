import type { FastifyInstance, FastifyPluginOptions } from "fastify";

export interface AuthRouteOptions extends FastifyPluginOptions {
  authHandler: (request: Request) => Promise<Response>;
  /** The account email for an @handle, so password sign-in accepts either. */
  resolveHandleEmail?: (handle: string) => Promise<string | null>;
}

const HANDLE = /^@?[A-Za-z0-9_]{2,30}$/;
// RFC 2606 reserves .invalid: an unknown handle fails exactly like a wrong password.
const NO_ACCOUNT = "no-account@handle.invalid";

export async function authRoute(app: FastifyInstance, options: AuthRouteOptions) {
  const { authHandler, resolveHandleEmail } = options;

  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(request, reply) {
      const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);

      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers)) {
        if (value !== undefined) {
          if (Array.isArray(value)) {
            for (const v of value) {
              headers.append(key, v);
            }
          } else {
            headers.set(key, value);
          }
        }
      }

      let payload = request.body;
      const identifier = (payload as { email?: unknown } | null)?.email;
      if (
        resolveHandleEmail &&
        request.method === "POST" &&
        url.pathname.endsWith("/sign-in/email") &&
        typeof identifier === "string" &&
        HANDLE.test(identifier.trim())
      ) {
        // Resolved here so the browser never learns which email a handle belongs to.
        const email = (await resolveHandleEmail(identifier.trim())) ?? NO_ACCOUNT;
        payload = { ...(payload as object), email };
        headers.delete("content-length");
      }

      let body: string | null = null;
      if (request.method !== "GET" && request.method !== "HEAD" && payload !== undefined) {
        body = typeof payload === "string" ? payload : JSON.stringify(payload);
      }

      const authRequest = new Request(url, {
        method: request.method,
        headers,
        ...(body ? { body } : {}),
      });

      const response = await authHandler(authRequest);
      const text = response.body ? await response.text() : "";
      // better-auth answers an unexpected throw (e.g. the database refusing a write) with an
      // empty 500 and logs the cause; give the browser a message it can show instead.
      const crashed = response.status >= 500 && !text;
      reply.status(crashed ? 503 : response.status);

      response.headers.forEach((value, key) => {
        if (!crashed || (key !== "content-length" && key !== "content-type"))
          reply.header(key, value);
      });

      if (crashed)
        return reply.send({
          message:
            "We couldn't reach our database, so this didn't go through. Please try again in a few minutes.",
          code: "SERVICE_UNAVAILABLE",
        });
      return reply.send(text || null);
    },
  });
}
