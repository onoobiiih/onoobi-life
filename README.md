# ONOOBI LIFE

**Your money. Your home. Your family. Your life.** — *Less stress. More life.*
Central inteligente de gerenciamento da vida pessoal, financeira e familiar. Desenvolvido por **ONOOBI Technologies**.

> Estado atual: **Etapa 1 — Fundação funcional** concluída e testada. Veja [`DEVELOPMENT_STATUS.md`](DEVELOPMENT_STATUS.md).

## O que já funciona

- Cadastro e login por e-mail/senha, recuperação de senha, 2FA (TOTP + códigos de recuperação), sessões por dispositivo com encerramento remoto
- Configuração inicial opcional e progressiva (não se repete), perfil com foto, país/moeda/fuso/idioma
- Interface completa em **inglês (EUA), português (Brasil) e espanhol**; datas, horas e valores no formato regional
- Tema claro/escuro/automático, cor de destaque, tamanho de texto, alto contraste, movimento reduzido
- Painel “Minha Vida” com saudação no fuso do usuário e widgets personalizáveis (exibir/ocultar/reordenar)
- Navegação móvel com 5 áreas e botão central de ação rápida; navegação lateral no computador
- Central de notificações (categorias, prioridade, lidas/não lidas)
- Exportação de dados pessoais (JSON) e exclusão de conta
- Painel administrativo separado (exige 2FA): métricas reais, usuários, suspensão/bloqueio, planos editáveis, auditoria, modo de testes por plano
- PWA instalável (manifesto, ícones, service worker que **não** armazena dados da API)

Módulos das etapas seguintes aparecem na navegação com o selo da etapa em que chegam — nada é simulado como se funcionasse.

## Estrutura

```
onoobi-life/
├── packages/shared/   # tipos, regras, traduções (EN/PT/ES), dinheiro, catálogo de módulos
├── apps/api/          # API Node.js 22 + TypeScript (SQLite em dev/testes, PostgreSQL em produção)
│   ├── migrations/    # sqlite/ e postgres/ (equivalentes)
│   └── test/          # testes unitários e de integração (node:test)
├── apps/web/          # app web/PWA (React 19 + TypeScript, build com esbuild)
├── e2e/               # teste ponta a ponta no Chromium (Playwright)
└── docs/              # arquitetura, API, administração, integrações, segurança
```

## Requisitos

- Node.js **22.18+** (executa TypeScript nativamente)
- PostgreSQL 16+ para staging/produção (SQLite embutido do Node é usado em desenvolvimento e testes)

## Instalação local

```bash
git clone <repo> onoobi-life && cd onoobi-life
npm install
cp .env.example .env            # ajuste os valores
npm run build                   # gera apps/web/dist
npm run dev                     # http://localhost:8080
```

Para carregar o `.env`: `node --env-file=.env ...` ou exporte as variáveis no shell (os scripts `npm` leem `process.env`).

### Primeiro administrador (sem credenciais padrão)

1. Crie sua conta normalmente pela interface.
2. No servidor: `npm run admin:create -- --email voce@empresa.com`
   - Sem terminal (ex.: Render gratuito): defina a variável `ADMIN_BOOTSTRAP_EMAIL=voce@empresa.com` e reinicie; só funciona enquanto não houver nenhum admin. Remova a variável depois.
3. Entre de novo e ative o 2FA em **Perfil → Segurança**. O painel `/admin` só abre com 2FA ativo e verificado.

## Testes

```bash
npm test            # shared (12) + API (52): unidade, integração, segurança, isolamento
npm run test:e2e    # fluxo completo no navegador (requer Playwright + Chromium)
npm run typecheck   # tsc em shared e API
```

## Deploy

- **Docker:** `docker build -t onoobi-life .` — a imagem roda as migrations e sobe API + app web na porta 8080.
- **Render:** `render.yaml` cria serviço de staging + PostgreSQL. Defina `APP_ORIGIN` e `APP_ENCRYPTION_KEY`.
- **Ambientes:** `development`, `staging`, `production`. A configuração recusa iniciar com ajustes inseguros em staging/produção (sem chave de criptografia, sem HTTPS, SQLite em produção, admin sem 2FA, e-mail “console” em produção).

Detalhes em [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md). **Nunca envie o `.env` para o GitHub.**

## Documentação

- [Arquitetura](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Administração](docs/ADMIN.md) · [Integrações](docs/INTEGRATIONS.md) · [Segurança](docs/SECURITY.md)

© ONOOBI Technologies. Todos os direitos reservados.
