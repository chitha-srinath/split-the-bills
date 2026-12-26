import { updateProfileSchema } from "@bill-splitter/core";
import type { FastifyInstance, FastifyPluginOptions } from "fastify";
import { z } from "zod";
import type { RequireAuth } from "../plugins/require-auth.js";
import { parseCurrency } from "./groups.js";
import {
  HandleTakenError,
  RepositoryValidationError,
  type ProfileRepository,
} from "../repositories/profile-repository.js";

export interface ProfileRouteOptions extends FastifyPluginOptions {
  profileRepository: ProfileRepository;
  requireAuth: RequireAuth;
}

const strictUpdateProfileSchema = z.strictObject(updateProfileSchema.shape);

export async function profileRoute(app: FastifyInstance, options: ProfileRouteOptions) {
  const { profileRepository, requireAuth } = options;

  app.addHook("preHandler", requireAuth);

  app.get<{ Querystring: { currency?: string } }>("/profile", async (request) => {
    const profile = await profileRepository.getOrCreateDefault(
      request.userId,
      parseCurrency(request.query.currency),
    );
    return {
      ...profile,
      name: request.userName,
      email: request.userEmail,
    };
  });

  // The browser sends the photo straight to photo storage, then PUTs to make it the profile photo.
  app.post("/profile/avatar/upload", async (request, reply) => {
    try {
      return { upload: await profileRepository.signAvatarUpload(request.userId) };
    } catch (error) {
      if (error instanceof RepositoryValidationError)
        return reply.status(429).send({ error: error.message });
      throw error;
    }
  });

  app.put("/profile/avatar", async (request, reply) => {
    try {
      const updated = await profileRepository.finishAvatarUpload(request.userId);
      return { ...updated, name: request.userName, email: request.userEmail };
    } catch (error) {
      if (error instanceof RepositoryValidationError)
        return reply.status(400).send({ error: error.message });
      throw error;
    }
  });

  app.patch<{ Body: unknown }>("/profile", async (request, reply) => {
    const result = strictUpdateProfileSchema.safeParse(request.body);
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
      if (error instanceof HandleTakenError)
        return reply.status(409).send({ error: error.message, issues: error.issues });
      throw error;
    }
  });
}
