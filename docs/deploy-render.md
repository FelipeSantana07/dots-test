# Deploy: Render (API) + Neon (PostgreSQL)

A API roda no plano **free** do Render a partir do `Dockerfile` (estagio `runtime`),
configurada pelo [`render.yaml`](../render.yaml). O banco fica no **Neon**.

## Limites do plano free (Render)

- A API **hiberna apos 15 min sem trafego**; a primeira requisicao depois disso leva ~1 min.
- 750 horas/mes por workspace (suficiente para 1 servico ligado o mes todo).
- Sem pre-deploy command e sem shell: **migrations e seed rodam da sua maquina**.
- O Neon free tambem desliga o banco quando ocioso; acorda em centenas de ms.

## 1. Neon

1. Crie um projeto na regiao **AWS US East (N. Virginia)**, a mesma do Render (`virginia`).
2. Em **Connect**, copie a connection string **sem pooling** (o host NAO tem `-pooler`).
   Ela ja vem com `sslmode=require`; mantenha.
   - A direta serve para tudo: a API roda continuamente e ja tem pool proprio (`pg`),
     e o `prisma migrate` nao funciona pelo PgBouncer em modo transacao.
3. Opcional, mas recomendado: crie um role so para a aplicacao em vez de usar o owner.

## 2. Migrations e MASTER (da sua maquina)

O `prisma.config.ts` e o `seed.ts` leem o `.env`, mas **variaveis ja definidas no
terminal tem prioridade**. Entao basta definir a URL do Neon so na sessao do terminal,
sem mexer no `.env` (que continua apontando para o Postgres local).

`Read-Host` evita que a URL (que contem a senha) va para o historico do PowerShell:

```powershell
$env:DATABASE_URL = Read-Host "DATABASE_URL do Neon"
npm run db:deploy
```

Criar o MASTER (so na primeira vez):

```powershell
$env:MASTER_EMAIL = Read-Host "MASTER_EMAIL"
$env:MASTER_PASSWORD = [Net.NetworkCredential]::new('', (Read-Host "MASTER_PASSWORD" -AsSecureString)).Password
npm run db:seed
```

Ao terminar, limpe as variaveis (ou feche o terminal):

```powershell
Remove-Item Env:DATABASE_URL, Env:MASTER_EMAIL, Env:MASTER_PASSWORD -ErrorAction SilentlyContinue
```

## 3. Render

1. **New > Blueprint**, conecte o repositorio e selecione a branch `main`.
2. O Render le o `render.yaml` e pede os valores marcados com `sync: false`:
   - `DATABASE_URL`: a connection string direta do Neon (passo 1).
   - `CORS_ORIGINS`: origens do frontend separadas por virgula (pode ficar vazio).
3. `JWT_ACCESS_SECRET` e gerado pelo proprio Render (256 bits); nao precisa definir.
4. Depois do primeiro deploy, teste: `https://<servico>.onrender.com/health`.

## Fluxo de deploy no dia a dia

O `render.yaml` usa `autoDeployTrigger: checksPass`: o Render so faz deploy de um
commit na `main` **depois que o CI do GitHub passar**.

Quando um PR **altera o schema** (nova migration), a ordem importa:

1. Rode `npm run db:deploy` contra o Neon (passo 2) **antes** do merge.
2. Faca o merge; o Render faz o deploy depois do CI.

Assim o codigo novo nunca sobe contra um banco sem as tabelas/colunas que ele usa.
Prefira migrations compativeis com a versao anterior (adicionar coluna opcional
antes de passar a exigi-la), porque a API antiga continua no ar ate o deploy terminar.

## Seguranca

- **`TRUST_PROXY=true`**: necessario atras do proxy do Render, senao todos os clientes
  aparecem com o IP do proxy e dividem o mesmo rate limit. Com `true`, o Fastify confia
  em **todo** o `X-Forwarded-For`. Depois do deploy, verifique se um cliente consegue
  forjar o IP:

  ```powershell
  curl.exe -s -H "X-Forwarded-For: 203.0.113.7" https://<servico>.onrender.com/health
  ```

  Se o log da requisicao no Render mostrar `203.0.113.7` como IP, o header do cliente
  esta sendo aceito e da para burlar o rate limit por IP (S13). Nesse caso, troque o
  `trustProxy` por um numero fixo de saltos (o Fastify aceita um numero) em vez de `true`.
- Segredos so no painel do Render e no Neon; nunca no repositorio nem na imagem.
- Swagger/OpenAPI ficam desligados em producao (`NODE_ENV=production`).
