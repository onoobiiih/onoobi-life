# Guia de integrações e deploy

## Variáveis de ambiente
Veja `.env.example`. Obrigatórias em staging/produção: `NODE_ENV`, `APP_ORIGIN` (https), `DATABASE_URL` (postgres), `APP_ENCRYPTION_KEY` (32 bytes base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
> Guarde a `APP_ENCRYPTION_KEY` em um cofre de segredos. Perdê-la invalida os segredos de 2FA armazenados.

## Banco de dados
- `npm run migrate` aplica as migrations do dialeto configurado (também roda no start do Docker).
- PostgreSQL gerenciado (Render, Neon, RDS, Supabase). Use `?sslmode=require` quando o provedor exigir TLS.
- Backups automáticos e teste de restauração periódico são responsabilidade da infraestrutura escolhida (habilite no provedor).

## Deploy
- **Docker:** `docker build -t onoobi-life . && docker run -p 8080:8080 --env-file .env onoobi-life`
- **Render:** conecte o repositório GitHub e aplique `render.yaml` (staging). Defina `APP_ORIGIN` e `APP_ENCRYPTION_KEY` no painel.
- Atrás de proxy/load balancer, a API usa `X-Forwarded-For` em staging/produção para IP e limitação de taxa.
- Ambientes separados: development (local), staging (Render), production (domínio próprio + provedor de e-mail).

## Pendentes (o sistema funciona sem eles, com alternativas manuais)
| Serviço | Onde entra | Observação |
|---|---|---|
| E-mail transacional | `apps/api/src/lib/mailer.ts` (implementar `Mailer`) | Necessário para produção (recuperação de senha). |
| Google / Apple / telefone | `apps/api/src/modules/auth.ts` + `config.integrations` | Etapa 6. Requer contas de desenvolvedor. |
| Redis | `apps/api/src/http/rate-limit.ts` (implementar `RateLimiter`) | Antes de escalar para várias instâncias. |
| Stripe / App Store / Google Play | Etapa 5 | Validação no backend + webhooks verificados. |
| Plaid (sandbox primeiro) | Etapa 6 | Nunca armazenar senhas bancárias. |
| FCM / APNs | Etapa 5 | Preferências de notificação já são salvas. |
| OCR, mapas, IA | Etapas 2, 6 | Arquitetura modular, fornecedor substituível. |
