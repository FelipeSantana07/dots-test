# syntax=docker/dockerfile:1

# Imagem base Debian slim: o argon2 tem binario nativo e a glibc evita surpresas
# que a musl (alpine) as vezes causa com modulos nativos.
FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false

# ---------------------------------------------------------------------------
# deps: todas as dependencias (inclusive dev, para compilar)
# ---------------------------------------------------------------------------
FROM base AS deps
# openssl e usado pelo motor de migrations do Prisma (nao vai para a imagem final)
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# npm ci respeita o package-lock; o postinstall gera o Prisma Client
RUN npm ci

# ---------------------------------------------------------------------------
# build: compila o TypeScript para dist/
# ---------------------------------------------------------------------------
FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ---------------------------------------------------------------------------
# migrate: roda as migrations (e o seed) e encerra. Tem o Prisma CLI e o tsx,
# que NAO vao para a imagem de producao.
#   docker compose run --rm migrate                -> prisma migrate deploy
#   docker compose run --rm migrate npm run db:seed
# ---------------------------------------------------------------------------
FROM build AS migrate
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------
# prod-deps: remove as dependencias de desenvolvimento
# ---------------------------------------------------------------------------
FROM deps AS prod-deps
RUN npm prune --omit=dev

# ---------------------------------------------------------------------------
# runtime: imagem final, so com o necessario para rodar
# ---------------------------------------------------------------------------
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000

# Arquivos pertencem ao root e o processo roda como "node": a aplicacao nao
# consegue alterar o proprio codigo nem as dependencias se for comprometida.
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

# Nenhum segredo na imagem: tudo chega por variavel de ambiente em tempo de execucao
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "dist/main.js"]
