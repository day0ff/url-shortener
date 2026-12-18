FROM node:24.11.1-bookworm-slim AS node

FROM node AS dependencies
WORKDIR /app
RUN npm install --global pnpm@10.30.3
COPY package.json pnpm-lock.yaml ./

FROM dependencies AS build
RUN pnpm install --frozen-lockfile
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build && find dist -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.tsbuildinfo' \) -delete

FROM dependencies AS production-dependencies
RUN pnpm install --prod --frozen-lockfile

FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY public ./public
COPY docker/start-production.cjs ./start-production.cjs
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/node", "start-production.cjs"]
