# Administração — ONOOBI LIFE

## Acesso
1. Conta criada pela interface → `npm run admin:create -- --email voce@empresa.com` no servidor (revogar: `--revoke`).
2. Entrar novamente e ativar 2FA. O painel `/admin` e todas as rotas `/api/admin/*` exigem função `admin` **e** sessão verificada com 2FA (`ADMIN_REQUIRE_MFA` não pode ser desligado em staging/produção).

## O que o admin pode fazer
- **Visão geral:** usuários, ativos 7/30 dias, novos cadastros, adoção de 2FA, suspensos, distribuição por país/idioma/plano, gráfico de cadastros. Receita aparece como “—” até a integração de pagamentos.
- **Usuários:** pesquisar por e-mail; suspender, bloquear, reativar (encerra sessões automaticamente); encerrar sessões; conceder plano promocional com data de expiração. Todas as ações exigem motivo e são auditadas.
- **Planos:** editar preços (centavos de USD), dias de teste, integrantes e disponibilidade. O plano FREE é sempre gratuito e disponível.
- **Auditoria:** histórico de ações administrativas e de segurança (filtro por prefixo: `admin.`, `auth.`, `privacy.`).
- **Modo de testes:** visualizar a interface como FREE/PLUS/FAMILY/BUSINESS sem criar contas; altera apenas a sessão do admin e exibe faixa de aviso.

## Limites intencionais
- Admin não vê perfil, preferências, notificações, dados financeiros ou documentos de usuários.
- Admin não altera o próprio status nem o de outros administradores.
- O último administrador ativo não pode excluir a própria conta.
- Acesso excepcional de suporte (temporário, autorizado e auditado) será implementado junto aos módulos com dados sensíveis.
