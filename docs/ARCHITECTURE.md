# Arquitetura — ONOOBI LIFE

## Visão geral

```
Navegador / PWA (React)  ──HTTPS, cookie HttpOnly──▶  API Node.js 22 (apps/api)  ──▶  PostgreSQL (prod) / SQLite (dev)
        ▲                                                   │
        └──────── apps/web/dist servido pela própria API ◀──┘
```

- **packages/shared** — única fonte de verdade para traduções, validações, catálogo de módulos/widgets/planos, tipos de contrato da API e funções de dinheiro/locale. Usado pela API, pelo web e (futuramente) pelo app Expo.
- **apps/api** — servidor HTTP próprio com roteador declarativo (`Route { method, path, access: public|user|admin }`). Toda autorização acontece no servidor, antes do handler.
  - `src/http` — núcleo (erros, contexto, validação), limitador de taxa
  - `src/db` — interface `Db` com adaptadores SQLite (`node:sqlite`) e PostgreSQL (`pg`); migrations por dialeto
  - `src/lib` — criptografia (scrypt, AES-256-GCM, tokens), TOTP, auditoria, e-mail, rótulo de dispositivo
  - `src/modules` — domínios: `auth`, `sessions`, `accounts`, `me`, `notifications`, `admin` (+ planos)
- **apps/web** — SPA React 19, roteador por History API, estado global mínimo (`store.tsx`), design system em CSS com variáveis (temas e acessibilidade).

## Domínios futuros

Cada novo domínio (finanças, compras, documentos, família, casa, veículos, trabalho, calendário, assinaturas, automações) entra como `apps/api/src/modules/<domínio>.ts` + migration própria + páginas em `apps/web/src/pages`. O catálogo em `packages/shared/src/catalog.ts` controla a etapa em que cada módulo é liberado; ao concluir uma etapa, basta atualizar `CURRENT_STAGE` e o `stage` dos itens.

## Dados

- Identificadores: UUID v4 (texto).
- Datas: ISO-8601 UTC (`TIMESTAMPTZ` no PostgreSQL).
- Dinheiro: inteiros em unidades menores + código ISO da moeda.
- JSON: `JSONB` no PostgreSQL, texto no SQLite; o adaptador normaliza a leitura.
- Exclusão de conta: `ON DELETE CASCADE` em todas as tabelas pessoais; auditoria preservada sem dados pessoais.
- Idempotência: notificações com `dedupe_key`; tokens de uso único com `UPDATE ... WHERE used_at IS NULL`.

## Escalabilidade

- API sem estado (exceto o limitador em memória → trocar por Redis antes de rodar mais de uma instância).
- Sem microsserviços na primeira versão, como pedido; módulos isolados por domínio para extração futura (ONOOBI JOBS, SERVICES, DOCS...).
