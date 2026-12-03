# DEVELOPMENT_STATUS — ONOOBI LIFE

Última atualização: 2026-12-03 · Versão 0.1.1 · **Etapa atual: 1 (Fundação funcional) — concluída**

## Funcionalidades concluídas (Etapa 1)

| Área | Entregue | Verificação |
|---|---|---|
| Arquitetura | Monorepo (`packages/shared`, `apps/api`, `apps/web`), domínios separados, tipos/traduções/regras compartilhados | tsc sem erros (shared + API) |
| Banco de dados | Migrations SQLite e PostgreSQL equivalentes, índices, restrições, cascata, idempotência de notificações, valores monetários em inteiros (unidades menores) | Migration aplicada em PostgreSQL 16 real; consultas representativas executadas |
| Autenticação | Cadastro, login, logout, recuperação de senha (token único, 30 min), 2FA TOTP com anti-reutilização e 10 códigos de recuperação, bloqueio após 5 tentativas, limitação de taxa, mensagens genéricas (sem enumeração) | Testes de integração |
| Sessões | Cookie HttpOnly/SameSite, token apenas com hash no banco, expiração absoluta (30 d) e por inatividade (14 d), lista de dispositivos, encerramento remoto, alerta de novo dispositivo | Testes de integração + E2E |
| Perfil e preferências | Nome, foto (redimensionada no cliente), país, estado, cidade, profissão, residência, objetivos, idioma, moeda, fuso, notificações, horário de não perturbe | Testes + E2E |
| Onboarding | Opcional, progressivo, cada etapa pode ser pulada, não se repete após concluído | Teste + E2E |
| Traduções | EN-US, PT-BR, ES completos; teste garante mesmas chaves e mesmos parâmetros nos 3 idiomas | Teste automatizado + E2E nos 3 idiomas |
| Identidade visual | Paleta oficial, temas claro/escuro/automático, cor de destaque, escala de texto, alto contraste, movimento reduzido, logotipo e ícones PWA | Capturas de tela (celular e computador) |
| Dashboard | Saudação no fuso do usuário, widgets personalizáveis (exibir/ocultar/ordenar, persistido), widget de primeiros passos e de alertas reais | E2E |
| Navegação | 5 áreas no celular + botão central de ação rápida; barra lateral no computador; notificações no topo | E2E |
| Notificações | Central por categoria, prioridade, lidas/não lidas, paginação, isolamento por usuário | Testes |
| Privacidade | Exportação JSON sem segredos, exclusão de conta com senha + 2FA + confirmação, consentimentos registrados | Testes |
| Admin inicial | Separado, exige função admin + 2FA verificado; métricas reais; usuários (somente metadados); suspender/bloquear/reativar; encerrar sessões; plano promocional com expiração; edição de planos; auditoria; modo de testes por plano; primeiro admin via CLI | Testes + E2E |
| PWA | Manifesto, ícones (incl. maskable), service worker que só armazena o app shell | Build |

## Versão 0.1.1 — Painel administrativo v2 (2026-12-03)

- Tema verde-escuro/preto (padrão para novos usuários; painel admin sempre escuro).
- Admin: central de comando, KPIs coloridos, atividade recente, detalhe do usuário (metadados + linha do tempo + ações), filtro por status, comunicados para todos/por idioma/por país (notificação no app), planos editáveis em US$, auditoria legível e traduzida, aba Sistema (ambiente, banco, versão, integrações, aviso de manutenção exibido a todos os usuários).
- Correção: janelas (modais) ficavam parcialmente fora da tela e o botão de fechar não era alcançável — agora usam portal + cabeçalho fixo.
- Primeiro admin sem terminal: variável `ADMIN_BOOTSTRAP_EMAIL`.
- Testes: shared 12/12, API 56/56, E2E 16/16 (sem erros de console/CSP).

- Página **Etapas do ONOOBI LIFE** (`/roadmap`): explica que as etapas são atualizações publicadas pela equipe (não níveis a desbloquear), mostra status de cada etapa, módulos liberados e requisitos. Acessível pelos cards de módulos, selos de etapa, ação rápida, menu lateral e aba **Etapas** do admin (com o passo a passo para avançar).

- Itens das etapas clicáveis: **verde** = pronto (abre direto a tela certa: painel, perfil, segurança, idioma, temas, notificações, privacidade, admin); **cinza** = módulo futuro, abre a página do módulo (`/m/<id>`) com descrição e etapa. Cards de Finanças/Minha Vida e widgets também levam à página do módulo. Ao concluir um módulo, basta definir `route` no catálogo (`packages/shared/src/catalog.ts`) para ele ficar verde em todo o app.

## Versão 0.2.0 — Etapa 2, parte 1 (Vida financeira) — 2026-12-03

Liberados (verdes no app):
- **Contas:** corrente, poupança, dinheiro, cartão (com limite), carteira digital, conjunta, internacional; saldo inicial, cor, instituição; arquivamento quando há histórico.
- **Receitas e despesas:** lançamentos com categoria (33 padrão + personalizadas), forma de pagamento, descrição, observações, despesa profissional; transferências entre contas próprias sem contar como receita/despesa (fatura do cartão não é contada duas vezes); filtros, busca, edição, exclusão; idempotência por `clientRef`.
- **Orçamento inteligente:** mensal/semanal por categoria, progresso, restante, projeção (estimativa) e alertas 50/75/90/100% sem duplicar.
- **Contas a pagar:** valor, vencimento, frequência, empresa, link oficial (https), status (pendente/agendada/contestada/paga), atraso; "marcar como paga" registra a despesa uma única vez e avança o próximo vencimento; lembretes até 3 dias antes. O app nunca movimenta dinheiro.
- **Meus Sonhos:** objetivos com ícone, valor, prazo, prioridade, aportes/retiradas, quanto guardar por mês e notificação ao concluir.
- Painel inicial com dados reais (saldo, disponível após contas, próximas contas, despesas recentes, objetivos); ação rápida "Adicionar despesa/receita" funcional.
- Testes: shared 15/15, API 67/67 (11 novos de finanças, incl. isolamento e dupla contagem), E2E 18/18.

Pendentes da Etapa 2: Dívidas e crédito (simuladores), Relatórios (PDF/CSV/Excel) e Scanner de recibos (OCR).

## Em desenvolvimento

- Nenhum item aberto da Etapa 1.

## Pendentes (próximas etapas)

- **Etapa 2 — Vida financeira:** contas, receitas/despesas (com transferências sem dupla contagem e fatura de cartão), orçamentos com alertas 50/75/90/100%, contas a pagar, objetivos (Meus Sonhos), dívidas e simuladores, relatórios (PDF/CSV/Excel), calendário financeiro, scanner de recibos (OCR), fila offline com idempotência.
- **Etapa 3:** agenda, tarefas, cofre de documentos (object storage privado + URLs temporárias), casa, veículos, família (grupos e permissões), pets, despensa, viagens, saúde.
- **Etapa 4:** listas de compras, comparação de preços (somente fontes autorizadas), calculadora de economia real, jornada de trabalho, autônomos, invoices.
- **Etapa 5:** pagamentos (Stripe + lojas), automações, envio push/e-mail, publicidade, relatórios administrativos de receita.
- **Etapa 6:** bancos (Plaid sandbox), LIFE ASSISTANT, mapas, calendários externos, ONOOBI ID, Jobs/Services/Protect.
- **Etapa 7:** auditoria de segurança externa, otimização, políticas jurídicas, publicação nas lojas.
- **App nativo (Expo/React Native):** a PWA cobre iPhone, Android, tablets e computadores agora; o app nativo reaproveitará `packages/shared`.

## Integrações necessárias

| Integração | Status |
|---|---|
| PostgreSQL | Pronto (adaptador + migrations). Requer pacote `pg` (instalado via `npm install`). |
| E-mail transacional (Resend/Postmark/SES) | **Pendente.** Hoje há apenas o provedor “console” (desenvolvimento). Produção recusa iniciar sem um provedor real. |
| Login Google / Apple / telefone | **Pendente (Etapa 6).** Botões aparecem desativados com “Ainda não configurado”. |
| Redis (limitador de taxa multi-instância) | Pendente. Limitador atual é em memória (adequado para uma instância). |
| Object storage privado | Pendente (Etapa 3). |
| Stripe, App Store, Google Play | Pendente (Etapa 5). |
| Firebase Cloud Messaging / APNs | Pendente (Etapa 5). |

## Testes realizados (executados de fato em 2026-12-03)

- `packages/shared`: **12/12** aprovados (traduções, dinheiro, layout, senha, fusos, avatar).
- `apps/api`: **52/52** aprovados — vetores RFC 4226/6238, scrypt, AES-GCM, configuração insegura recusada, autenticação, 2FA, recuperação de senha, sessões, isolamento entre contas, perfil/preferências, notificações, exportação, exclusão, admin (permissões, 2FA obrigatório, auditoria, planos, modo de testes), CSRF, cabeçalhos, JSON malformado, payload grande, injeção SQL, erros internos sem vazamento.
- **E2E (Chromium/Playwright): 16/16** — cadastro, onboarding (troca para PT-BR), dashboard, persistência após recarregar, ação rápida, personalização de widgets, tema escuro, ativação de 2FA, promoção a admin via CLI, login no computador com código de recuperação, painel admin, sessões, EN/ES sem chaves faltando, **zero erros de console/CSP**.
- **PostgreSQL 16:** migration aplicada; inserções, `ON CONFLICT`, `LIKE ... ESCAPE`, agregações e `ON DELETE CASCADE` verificados via `psql`.

## Não testado / limitações conhecidas

- O adaptador PostgreSQL em tempo de execução (via pacote `pg`) **não foi executado** neste ambiente (sem acesso ao registro npm). O esquema e as consultas foram validados diretamente no PostgreSQL; rode `npm test` com `DATABASE_URL=postgres://...` após `npm install` para confirmar.
- O build Docker não foi executado (sem acesso à rede neste ambiente).
- A checagem de tipos do frontend exige `@types/react` (instalado pelo `npm install`); aqui o frontend foi validado pelo build e pelo E2E.
- 2FA: a configuração mostra link `otpauth://` e chave manual; **QR code** será adicionado quando houver biblioteca de QR aprovada.

## Problemas encontrados e resolvidos

- Filtro de auditoria removia `_` das ações → trocado por `LIKE ... ESCAPE`.
- Botões do onboarding transbordavam em telas estreitas em português → layout empilhado no celular.
- Verificação de sessão inicial gerava erro 401 no console → endpoint `/api/auth/session` sem erro.
- Cores de links sobrescreviam itens de menu no tema escuro → especificidade corrigida.
- Verificação de caminho de arquivos estáticos reforçada contra travessia de diretório.

## Decisões técnicas

1. **API em Node.js 22 nativo (sem framework) em vez de NestJS.** Motivos: zero dependências de runtime (superfície de ataque menor), TypeScript executado nativamente, e o ambiente de desenvolvimento não tinha acesso ao npm. Os domínios (`modules/*`) têm rotas declarativas com nível de acesso; migrar para NestJS/Fastify é mecânico se desejado.
2. **React SPA + esbuild em vez de Next.js** pela mesma razão; a SPA é servida pela própria API (um único deploy, mesma origem, cookies `SameSite`). Next.js pode ser adotado quando SEO/SSR for necessário (páginas públicas de marketing).
3. **Dinheiro sempre em inteiros (unidades menores)** com expoente por moeda (ISO 4217).
4. **SQLite só em desenvolvimento/testes; PostgreSQL obrigatório em produção** (verificado na inicialização).
5. **Sessões opacas em cookie HttpOnly**, não JWT: revogação imediata e nenhum token acessível ao JavaScript.
6. **Admin nunca vê dados pessoais/financeiros**: só metadados da conta; modo de testes altera apenas a interface do próprio admin.
7. **Honestidade de produto:** módulos futuros aparecem com selo de etapa; métricas de receita mostram “—” até existir integração de pagamentos; login social desativado até implementado.
8. **Primeiro admin via CLI** sobre conta existente — sem credenciais padrão.

## Próximas etapas

1. `npm install` em uma máquina com acesso ao npm e rodar `npm test` contra PostgreSQL.
2. Configurar provedor de e-mail transacional e domínio (necessário para produção).
3. Iniciar a **Etapa 2 — Vida financeira** (contas, transações, orçamentos, contas a pagar, objetivos, dívidas, relatórios, scanner).

## 0.3.0 — Etapa 2 concluída (vida financeira)

Liberado nesta ordem: Dívidas e crédito → Relatórios → Scanner de recibos.

- **Finanças simplificadas**: centro com saldo, "entrou/saiu no mês", passo a passo inicial, blocos grandes; cada tela com Voltar e uma frase curta; campos raros em "Mais opções".
- **Meus Sonhos**: valor guardado sai da conta escolhida (e do saldo total); retirar ou excluir devolve. Migração 004 associa valores antigos à conta mais antiga da mesma moeda.
- **Dívidas e crédito** (migração 005): cadastro, pagamentos saindo de uma conta (vira despesa "Pagamento de dívidas"), desfazer pagamento, plano para quitar (avalanche x bola de neve, `simulatePayoff` em @onoobi/shared), histórico manual de score.
- **Relatórios**: este mês / mês passado / 3 / 12 meses; entrou-saiu-sobrou; gastos por categoria; mês a mês; maiores gastos; de onde veio. Planilha CSV (Excel) com proteção contra fórmulas; PDF via impressão do navegador.
- **Scanner de recibos** (migrações 005/006): foto pela câmera ou galeria, reduzida no aparelho (remove EXIF), revisão antes de salvar, biblioteca com miniaturas, duplicados (mesma foto ou mesmo valor+data+loja) com confirmação, opção de lançar como despesa; editar o recibo atualiza a despesa.
- **Etapas**: itens em ordem de liberação, selo "Próximo", aviso de que etapas não são tarefas do usuário. CURRENT_STAGE = 2.
- Exportação de dados (Privacidade) agora inclui todas as finanças.
- Segurança: limite de corpo por rota (4 MB só para recibos), conexão encerrada em 413, imagem validada pela assinatura do arquivo.

Pendente / limitações conhecidas:
- Leitura automática (OCR) do recibo: requer provedor de IA/OCR (integração) — hoje a pessoa preenche olhando a foto.
- Excel nativo (.xlsx): hoje CSV com BOM, que o Excel abre.
- Próxima: Etapa 3.
