# Dots Store API

API REST de loja online criada para **estudar seguranca de aplicacoes e APIs**,
tomando como referencia o [OWASP API Security Top 10 (2023)](https://owasp.org/API-Security/).

Requisitos completos e decisoes: [docs/requisitos.md](docs/requisitos.md).

## Stack

- Node.js 22+ e TypeScript (strict)
- NestJS 12 com adapter Fastify
- Prisma 7 + PostgreSQL 17
- Docker (imagem multi-stage sem root) e docker-compose
- JWT (access token curto) + refresh token opaco rotativo
- Zod para validacao, argon2id para senhas
- Vitest + Supertest

## Rodando localmente

Pre-requisitos: Node.js 22+ e Docker (Docker Desktop no Windows/macOS).

```bash
npm install
cp .env.example .env
# edite o .env: POSTGRES_PASSWORD, as duas URLs do banco (mesma senha),
# JWT_ACCESS_SECRET e MASTER_PASSWORD
```

### Opcao 1: banco no Docker, API na sua maquina (desenvolvimento)

Mantem o modo watch: a API reinicia sozinha a cada arquivo salvo.

```bash
docker compose up -d postgres   # sobe o PostgreSQL (porta 5432 so no localhost)
npm run db:migrate              # aplica as migrations
npm run db:seed                 # cria o usuario MASTER
npm run start:dev
```

### Opcao 2: tudo no Docker (como em producao)

```bash
docker compose up -d --build                      # banco + migrations + API
docker compose run --rm migrate npm run db:seed   # cria o usuario MASTER
```

Nesse modo a API roda com `NODE_ENV=production`: o `/docs` fica desligado.
Pare com `docker compose down` (os dados ficam no volume `pgdata`;
`docker compose down -v` apaga tudo).

### Docker: decisoes de seguranca

| Onde | O que |
|---|---|
| `Dockerfile` | Multi-stage: Prisma CLI, tsx e TypeScript ficam fora da imagem final |
| `Dockerfile` | Processo roda como usuario `node`; codigo e dependencias pertencem ao root |
| `Dockerfile` | Nenhum segredo na imagem: tudo chega por variavel de ambiente |
| `.dockerignore` | `.env`, `.git` e `node_modules` nunca entram no contexto do build |
| `docker-compose.yml` | Portas publicadas so em `127.0.0.1` |
| `docker-compose.yml` | API com filesystem somente leitura, sem capabilities e `no-new-privileges` |
| `docker-compose.yml` | Migrations num servico separado; a API so sobe se elas passarem |

- Health check: `GET http://localhost:3000/health`
- Documentacao interativa (somente em `NODE_ENV=development`): `http://localhost:3000/docs`

## Deploy

API no Render (plano free, via [`render.yaml`](render.yaml)) com o banco no Neon.
Passo a passo, migrations e cuidados de seguranca: [docs/deploy-render.md](docs/deploy-render.md).

## Scripts

| Script | O que faz |
|---|---|
| `npm run start:dev` | API em modo watch |
| `npm run lint` / `npm run typecheck` | oxlint e checagem de tipos |
| `npm test` | testes unitarios |
| `npm run test:e2e` | testes e2e de seguranca (banco `TEST_DATABASE_URL`, apagado a cada execucao; o nome precisa terminar em `_test`) |
| `npm run db:migrate` / `db:seed` | migrations e criacao do MASTER |

## Rotas (`/v1`)

| Metodo | Rota | Acesso |
|---|---|---|
| POST | `/auth/register` | publico |
| POST | `/auth/login` | publico |
| POST | `/auth/refresh` | publico (refresh token) |
| POST | `/auth/logout` | autenticado |
| GET / PATCH | `/me` | autenticado |
| POST | `/me/password` | autenticado |
| GET | `/products`, `/products/:id` | publico |
| POST / PATCH / DELETE | `/products`, `/products/:id` | MASTER |
| POST | `/orders` (header `Idempotency-Key`) | CUSTOMER |
| GET | `/orders`, `/orders/:id` | CUSTOMER (somente os proprios) |
| POST | `/orders/:id/pay`, `/orders/:id/cancel` | CUSTOMER (somente os proprios) |
| GET | `/admin/products`, `/admin/orders`, `/admin/users`, `/admin/audit-logs` | MASTER |
| PATCH | `/admin/orders/:id/status`, `/admin/users/:id/status` | MASTER |

## Checklist de seguranca

| OWASP | Protecao | Onde |
|---|---|---|
| API1 - BOLA | Dono do pedido filtrado na query; pedido alheio = 404 | `orders.service.ts` |
| API1 | IDs UUID; `ParseUUIDPipe` nas rotas | `schema.prisma`, controllers |
| API2 - Autenticacao | argon2id + politica de senha | `common/security/password.ts` |
| API2 | JWT HS256 fixo, `exp`/`iss`/`aud`; autenticacao obrigatoria por padrao | `auth/jwt-auth.guard.ts` |
| API2 | Refresh token opaco, salvo como SHA-256, rotativo, com deteccao de reuso | `auth/token.service.ts` |
| API2 | Bloqueio progressivo apos 5 falhas (contador atomico no banco); mensagens genericas; hash fantasma contra timing | `auth/auth.service.ts` |
| API3 - BOPLA | `z.strictObject` rejeita campos extras (mass assignment) | `*.schemas.ts` |
| API3 | DTOs de saida em lista branca; catalogo publico sem estoque exato | `*.mapper.ts` |
| API4 - Recursos | Rate limit global (100/min) e estrito em login/cadastro (5/min) | `app.module.ts`, `auth.controller.ts` |
| API4 | Body maximo de 100 KB; paginacao com teto de 50 | `app.setup.ts`, `common/pagination.ts` |
| API5 - BFLA | `@Roles('MASTER')` + `RolesGuard`; MASTER so via seed | `auth/roles.guard.ts`, `prisma/seed.ts` |
| API6 - Fluxos de negocio | Preco calculado no servidor | `orders.service.ts` |
| API6 | Estoque com UPDATE condicional atomico + `CHECK (stock >= 0)` | `orders.service.ts`, migration |
| API6 | Idempotency-Key, limite de pendentes, expiracao de pedidos | `orders.service.ts` |
| API6 | Limite de pendentes checado dentro da transacao com `SELECT ... FOR UPDATE` (sem race condition) | `orders.service.ts` |
| API8 - Configuracao | helmet (CSP, nosniff etc.), CORS com allowlist, `trustProxy` configuravel | `app.setup.ts` |
| API8 | Erros sem stack trace, com `requestId` | `common/filters/http-exception.filter.ts` |
| API8 | Env validado no boot (fail fast); segredos fora do git | `config/env.ts` |
| API9 - Inventario | Rotas versionadas (`/v1`); OpenAPI so em development | `app.setup.ts` |
| Injecao | Somente queries parametrizadas (Prisma); HTML removido de textos | `prisma.service.ts`, `common/security/sanitize.ts` |
| Auditoria | Eventos de auth e acoes do MASTER, sem dados sensiveis | `audit/audit.service.ts` |
| Supply chain | `npm audit` no CI; workflow com permissao minima | `.github/workflows/ci.yml` |

## Limitacoes conhecidas (proximos estudos)

- **Usuario do banco com privilegio total:** o compose usa o superusuario do Postgres.
  Em producao, a API deve usar um usuario sem permissao de DDL (as migrations usam outro).
- **JWT stateless:** um usuario bloqueado mantem o access token valido por ate 15 min.
  Alternativas: lista de revogacao no Redis ou checar o status do usuario a cada requisicao.
- **Rate limit em memoria:** vale para uma unica instancia. Com load balancer, usar Redis como storage.
- **Job de expiracao com `setInterval`:** com varias instancias, mover para uma fila ou cron unico.
- **Lista de senhas comuns reduzida:** em producao usar uma lista maior ou a API do Have I Been Pwned.
