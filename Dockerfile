# API image (Fastify). The web app ships as a Render static site, see render.yaml.
FROM node:24-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter "@bill-splitter/api..." build
# shortcut: single stage keeps dev deps in the image; split into build/runtime stages if image size matters.
ENV NODE_ENV=production
WORKDIR /app/apps/api
CMD ["node", "dist/server.js"]
