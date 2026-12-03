# Segurança — ONOOBI LIFE (Etapa 1)

Implementado e coberto por testes:
- Senhas com **scrypt** (N=32768, r=8, p=1, sal aleatório), rehash automático se o custo aumentar; política de força.
- Sessões opacas (256 bits) em cookie **HttpOnly, SameSite=Lax, Secure** (em HTTPS); somente o hash SHA-256 é guardado; expiração absoluta e por inatividade; revogação imediata.
- **2FA TOTP** (RFC 6238) com segredo cifrado em repouso (**AES-256-GCM**), proteção contra reutilização de código, 10 códigos de recuperação (hash) de uso único, desafio limitado a 5 tentativas e 5 minutos.
- Recuperação de senha com token de uso único, 30 minutos, invalidação dos anteriores, resposta idêntica para e-mails existentes ou não; ao redefinir, todas as sessões são encerradas.
- Limitação de taxa: cadastro, login (IP e e-mail), 2FA, recuperação, reautenticação.
- **CSRF:** mutações exigem JSON + `Origin` igual a `APP_ORIGIN` + bloqueio de `Sec-Fetch-Site: cross-site`.
- Cabeçalhos: CSP restritiva (`default-src 'self'`, sem inline script), `frame-ancestors 'none'`, HSTS (HTTPS), nosniff, COOP/CORP, Referrer-Policy, Permissions-Policy.
- Validação de entrada no servidor para todos os campos; consultas parametrizadas; limite de corpo (512 KB).
- Autorização no servidor (rotas `user`/`admin`); isolamento por `user_id` em todas as consultas; admin exige 2FA.
- Logs sem corpo, sem query string, sem tokens; e-mails mascarados; erros internos sem detalhes ao cliente.
- Auditoria de ações de segurança e administrativas.
- Service worker não armazena respostas da API.
- Configuração recusa iniciar com parâmetros inseguros em staging/produção.

Pendente: auditoria externa/pentest (Etapa 7), Redis para limitação distribuída, monitoramento de erros (Sentry ou similar), rotação de chave de criptografia, verificação de e-mail. **Nenhuma conformidade (LGPD/GDPR) é declarada** sem validação jurídica.
