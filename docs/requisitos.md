# Requisitos - Dots Store API

Projeto de estudo de seguranca de APIs. Referencia: OWASP API Security Top 10 (2023).

## Decisoes

| Tema | Escolha |
|---|---|
| Linguagem | TypeScript (strict) |
| Framework | NestJS 12 + adapter Fastify |
| Banco | PostgreSQL 17 via Prisma (adapter `pg`) |
| Infra local | Docker + docker-compose |
| Autenticacao | JWT (access curto) + refresh token rotativo |
| Testes | Vitest + Supertest |

Fora do escopo por enquanto: upload de imagem (F07/S18), recuperacao de senha (F13),
modo vulneravel, pagamento real, frontend, OAuth/MFA, load balancer, Redis, filas, observabilidade.

## Perfis

- **Visitante**: leitura do catalogo.
- **CUSTOMER**: perfil e pedidos proprios.
- **MASTER**: produtos, pedidos, usuarios e auditoria. Criado somente via seed/CLI.

## Funcionais

| ID | Requisito |
|---|---|
| F01 | Cadastro de cliente (`POST /v1/auth/register`) |
| F02 | Login, refresh e logout |
| F03 | Ver/editar o proprio perfil (`/v1/me`) |
| F04 | Listar produtos com paginacao, filtro e busca |
| F05 | Detalhe de produto |
| F06 | CRUD de produtos (MASTER) |
| F08 | Criar pedido com baixa de estoque |
| F09 | Listar e ver os proprios pedidos |
| F10 | Admin: listar pedidos e mudar status |
| F11 | Admin: listar e bloquear usuarios |
| F12 | Admin: log de auditoria |

## Seguranca

| ID | Requisito | OWASP |
|---|---|---|
| S01 | Senhas com argon2id + politica minima | API2 |
| S02 | Access token curto + refresh rotativo com hash e revogacao | API2 |
| S03 | Rate limit forte no login + bloqueio progressivo | API2 / API4 |
| S04 | Mensagens de erro genericas no login/cadastro | API2 |
| S05 | JWT com algoritmo fixo, `exp`/`iss`/`aud`, segredo em env | API2 |
| S06 | RBAC: rotas admin e escrita de produtos so para MASTER | API5 |
| S07 | Checagem de dono do recurso (pedidos) | API1 |
| S08 | IDs UUID | API1 |
| S09 | Validacao estrita de entrada (rejeita campos extras) | API3 |
| S10 | DTOs de saida (nunca expor hash/tokens/campos internos) | API3 |
| S11 | Somente queries parametrizadas | Injecao |
| S12 | Sanitizacao de texto livre contra XSS armazenado | Injecao |
| S13 | Rate limit global + limite de tamanho do body | API4 |
| S14 | Paginacao com limite maximo | API4 |
| S15 | Preco calculado no servidor | API6 |
| S16 | Baixa de estoque atomica em transacao | API6 |
| S17 | Limites de regra de negocio (quantidade, pedidos pendentes, expiracao) | API6 |
| S19 | Headers de seguranca, CORS com allowlist | API8 |
| S20 | Tratamento central de erros, sem stack trace | API8 |
| S21 | Segredos em env + validacao no boot | API8 |
| S22 | Log de auditoria sem dados sensiveis | API8 / API9 |
| S23 | OpenAPI so em desenvolvimento + rotas versionadas | API9 |
| S24 | `npm audit` + lint no CI | API8 |
| S25 | Testes automatizados de cada protecao | - |
| S26 | Idempotency-Key no `POST /v1/orders` | API6 |

## Etapas de implementacao (1 commit cada) - concluidas

1. Setup: NestJS + Fastify, TS strict, lint, validacao de env (S21)
2. Banco: Prisma + SQLite, schema e seed do MASTER (S08, S11)
3. Hardening base: helmet, CORS, limites, erros, validacao (S09, S13, S19, S20)
4. Autenticacao (F01-F03, S01-S05, S10)
5. RBAC e produtos (F04-F06, S06, S12, S14)
6. Pedidos (F08-F09, S07, S15-S17, S26)
7. Admin e auditoria (F10-F12, S22)
8. OpenAPI, testes de seguranca e CI (S23-S25)

## Etapa 0 da fase de escala (branch `feat/postgres-docker`)

1. Migracao de SQLite para PostgreSQL (buscas case-insensitive, banco de teste isolado)
2. Correcao de condicoes de corrida expostas pela concorrencia real do PostgreSQL:
   contador de bloqueio de login (S03) e limite de pedidos pendentes (S17)
3. Docker: imagem multi-stage sem root e docker-compose com PostgreSQL
4. Documentacao

Proximas etapas: hospedagem com CD, observabilidade, teste de carga, Redis e fila.
