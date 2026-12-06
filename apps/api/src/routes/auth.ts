import type { FastifyInstance, FastifyPluginOptions } from "fastify";

export interface AuthRouteOptions extends FastifyPluginOptions {
  authHandler: (request: Request) => Promise<Response>;
}

export async function authRoute(app: FastifyInstance, options: AuthRouteOptions) {
  const { authHandler } = options;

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

      let body: string | null = null;
      if (request.method !== "GET" && request.method !== "HEAD" && request.body !== undefined) {
        body = typeof request.body === "string" ? request.body : JSON.stringify(request.body);
      }

      const authRequest = new Request(url, {
        method: request.method,
        headers,
        ...(body ? { body } : {}),
      });

      const response = await authHandler(authRequest);
      reply.status(response.status);

      response.headers.forEach((value, key) => {
        reply.header(key, value);
      });

      return reply.send(response.body ? await response.text() : null);
    },
  });
}
