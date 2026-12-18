import "fastify";

declare module "fastify" {
  interface FastifyRequest {
    userId: string;
    userName: string | null;
    userEmail: string | null;
    userEmailVerified: boolean;
  }
}
