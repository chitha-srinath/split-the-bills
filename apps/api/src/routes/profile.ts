import { updateProfileSchema } from "@bill-splitter/core";
import { z } from "zod";
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from "fastify";
import {
  RepositoryValidationError,
  type ProfileRepository,
} from "../repositories/profile-repository.js";

type RequireAuth = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface ProfileRouteOptions extends FastifyPluginOptions {
  profileRepository: ProfileRepository;
  requireAuth: RequireAuth;
}

const compile = (z as { compile?: <T>(schema: T) => T }).compile ?? ((schema) => schema);
const compiledUpdateProfileSchema = compile(updateProfileSchema.strict());

export async function profileRoute(app: FastifyInstance, options: ProfileRouteOptions) {
  const { profileRepository, requireAuth } = options;

  app.addHook("preHandler", requireAuth);

  app.get("/profile", async (request) => {
    const profile = await profileRepository.getOrCreateDefault(request.userId);
    return {
      ...profile,
      name: request.userName,
      email: request.userEmail,
    };
  });

  app.patch<{ Body: unknown }>("/profile", async (request, reply) => {
    const result = compiledUpdateProfileSchema.safeParse(request.body);
    if (!result.success) {
      return reply.status(400).send({
        error: "Invalid profile data",
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    try {
      const updated = await profileRepository.updateProfile(request.userId, result.data);
      return { ...updated, name: request.userName, email: request.userEmail };
    } catch (error) {
      if (error instanceof RepositoryValidationError) {
        return reply.status(400).send({
          error: error.message,
          issues: [{ path: "", message: error.message }],
        });
      }
      throw error;
    }
  });
}
