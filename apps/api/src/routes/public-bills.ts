import type { FastifyInstance, FastifyPluginOptions } from "fastify";
import { type BillRepository, toPublicBillSummary } from "../repositories/bill-repository.js";

export interface PublicBillsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
}

export async function publicBillsRoute(app: FastifyInstance, options: PublicBillsRouteOptions) {
  const { billRepository } = options;

  app.get<{ Params: { token: string } }>("/shared/:token", async (request, reply) => {
    // A stopped or rotated link must not keep working from a cache.
    reply.header("Cache-Control", "no-store");
    const bill = await billRepository.findByShareToken(request.params.token);
    if (!bill) {
      return reply.status(404).send({ error: "Shared bill not found" });
    }
    // Project again at the public boundary so a repository can never leak private fields.
    return toPublicBillSummary(bill);
  });
}
