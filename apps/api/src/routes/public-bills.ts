import type { FastifyInstance, FastifyPluginOptions } from "fastify";
import { type BillRepository, toPublicBillSummary } from "../repositories/bill-repository.js";

export interface PublicBillsRouteOptions extends FastifyPluginOptions {
  billRepository: BillRepository;
}

export async function publicBillsRoute(app: FastifyInstance, options: PublicBillsRouteOptions) {
  const { billRepository } = options;

  app.get<{ Params: { token: string } }>("/shared/:token", async (request, reply) => {
    const bill = await billRepository.findByShareToken(request.params.token);
    if (!bill) {
      return reply.status(404).send({ error: "Shared bill not found" });
    }
    return toPublicBillSummary(bill);
  });
}
