import type { FastifyInstance, FastifyPluginOptions } from "fastify";
import type { BillRepository } from "../repositories/bill-repository.js";

export interface ShareRouteOptions extends FastifyPluginOptions {
  billRepo: BillRepository;
}

export async function shareRoute(app: FastifyInstance, options: ShareRouteOptions) {
  const { billRepo } = options;

  app.get<{ Params: { token: string } }>("/share/:token", async (request, reply) => {
    reply.header("Cache-Control", "no-store");

    const token = request.params.token;
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
      return reply.status(404).send({ error: "Shared bill not found" });
    }

    const summary = await billRepo.findByShareToken(token);
    if (!summary) {
      return reply.status(404).send({ error: "Shared bill not found" });
    }

    return reply.status(200).send(summary);
  });
}
