# API image (Fastify). The web app ships as a Render static site, see render.yaml.
FROM node:24-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter "!@bill-splitter/mobile" && pnpm --filter "@bill-splitter/api..." build

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app/apps/api
# The packed files include every dependency (apps/api/scripts/bundle.mjs).
COPY --from=build /app/apps/api/dist/*.mjs dist/
CMD ["node", "dist/server.mjs"]
