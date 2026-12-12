# Publicação do ONUBI Life (Cloudflare Workers — plano gratuito)

## Como funciona
- **App web**: arquivos estáticos servidos pelos Static Assets do Cloudflare (`apps/web/dist`). Não "adormece".
- **API** (`/api/*`): um Worker encaminha para um único Durable Object `LifeApi` com **SQLite embutido**
  (`apps/api/src/worker.ts`). No plano Free: até 30 s de CPU por requisição no Durable Object, 100 mil requisições/dia
  na conta, 5 GB de armazenamento SQLite por conta. Nada é pago; ao atingir um limite gratuito o Cloudflare recusa
  requisições até o dia seguinte — não há cobrança automática no plano Free.
- **Endereço**: `https://onubi-life.onoobiiih.workers.dev` (mesmo subdomínio de conta do ONUBI Dash).
- O mesmo código roda no Node (`npm run dev`, testes) com SQLite local ou PostgreSQL.

## Configuração única (GitHub › Settings › Secrets and variables › Actions)
| Segredo | Valor |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare › My Profile › API Tokens › Create Token › modelo "Edit Cloudflare Workers" |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare › Workers & Pages (coluna da direita, "Account ID") |
| `APP_ENCRYPTION_KEY` | **copiar do Render** (onoobi-life › Environment). Outra chave invalida o 2FA já ativado. |
| `RENDER_DATABASE_URL` | só na migração: Render › onoobi-life-db › Connect › External Database URL |

Depois disso, cada junção na `main` testa, publica e verifica o site no ar (`.github/workflows/deploy.yml`).

## Migração dos dados do Render (automática, uma vez)
Na primeira publicação com `RENDER_DATABASE_URL`, o workflow exporta o Postgres do Render e importa no Cloudflare.
- O banco do Render precisa aceitar conexões externas durante a cópia (Render › onoobi-life-db › Networking › `0.0.0.0/0`).
- A importação é autorizada por um token derivado de `APP_ENCRYPTION_KEY` e só funciona com `IMPORT_ENABLED = "1"`
  (wrangler.jsonc) e enquanto o destino não tiver usuários; repetir é seguro (nada é feito).
- Depois: remover `IMPORT_ENABLED` do wrangler.jsonc, apagar o segredo `RENDER_DATABASE_URL` e voltar o Networking do banco
  para bloqueado. Só então redirecionar `onoobi-life.onrender.com` e suspender o serviço e o banco no Render.
- Tudo o que for gravado no Render depois da cópia não é levado: faça a cópia e troque de endereço no mesmo dia.

Manual (alternativa): `export-for-cloudflare.ts` + `import-to-cloudflare.mjs` com `IMPORT_TOKEN` (ver os scripts).

Testado de verdade neste ambiente: Postgres 16 com dados criados pelo app → exportação → importação no Worker local
(`wrangler dev`) → login e saldo idênticos; segunda importação ignorada; token errado recusado (403).

## Limitações reais
- Fotos de recibos ficam no SQLite (até 4 MB cada); com muitos recibos, o limite gratuito de armazenamento pesa.
  Alternativa futura: R2 (exige cadastrar forma de pagamento no Cloudflare, mesmo no gratuito) — não ativado.
- E-mail transacional (recuperação de senha) ainda não configurado: o app grava a mensagem em `email_outbox`.
- Um único Durable Object processa as requisições em fila: simples e consistente; adequado ao volume atual.
