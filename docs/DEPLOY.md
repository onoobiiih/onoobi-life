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
| `CLOUDFLARE_API_TOKEN` | o mesmo do ONUBI Dash (modelo "Edit Cloudflare Workers") |
| `CLOUDFLARE_ACCOUNT_ID` | o mesmo do ONUBI Dash |
| `APP_ENCRYPTION_KEY` | **copiar do Render** (onoobi-life › Environment). Outra chave invalida o 2FA já ativado. |
| `IMPORT_TOKEN` | só durante a migração: 48+ caracteres aleatórios. Apagar depois. |

Depois disso, cada junção na `main` testa, publica e verifica o site no ar (`.github/workflows/deploy.yml`).

## Migração dos dados do Render (uma vez)
1. Render › onoobi-life-db › Recovery/Export: baixar o backup.
2. Restaurar num Postgres local e exportar: `DATABASE_URL=postgres://... node apps/api/src/scripts/export-for-cloudflare.ts dados.json`
3. Importar: `IMPORT_TOKEN=... node apps/api/scripts/import-to-cloudflare.mjs dados.json https://onubi-life.onoobiiih.workers.dev`
   (recusado se o destino já tiver usuários).
4. Conferir login e saldos; remover o segredo `IMPORT_TOKEN` e publicar de novo.
5. Só então redirecionar `onoobi-life.onrender.com` e suspender o serviço/banco no Render.

Testado de verdade neste ambiente: Postgres 16 com dados criados pelo app → exportação → importação no Worker local
(`wrangler dev`) → login e saldo idênticos; segunda importação recusada.

## Limitações reais
- Fotos de recibos ficam no SQLite (até 4 MB cada); com muitos recibos, o limite gratuito de armazenamento pesa.
  Alternativa futura: R2 (exige cadastrar forma de pagamento no Cloudflare, mesmo no gratuito) — não ativado.
- E-mail transacional (recuperação de senha) ainda não configurado: o app grava a mensagem em `email_outbox`.
- Um único Durable Object processa as requisições em fila: simples e consistente; adequado ao volume atual.
