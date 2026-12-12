# Transição ONOOBI LIFE → ONUBI Life

Nome oficial: **ONUBI Life**. Área financeira: **ONUBI Finance**. Empresa: **ONUBI Solutions**.
Slogan: *Seu dinheiro. Sua vida. Seu controle.* (EN: *Your money. Your life. Your control.* · ES: *Tu dinero. Tu vida. Tu control.*)

## O que mudou
- Todos os textos visíveis (3 idiomas), títulos, metadados, manifesto PWA, e-mails, notificações, documentação.
- Logomarca nova: um "U" esmeralda com a haste direita mais alta e um ponto (o "i" de ONUBI), sobre fundo preto esverdeado
  — `apps/web/public/icons/favicon.svg` (ícones PNG e maskable gerados a partir dele).
- Nomes de arquivos baixados: `onubi-life-<período>.csv`, `onubi-life-export-<data>.json`.
- Emissor do 2FA em novos cadastros: "ONUBI Life" (entradas antigas no aplicativo autenticador continuam válidas).

## O que foi mantido de propósito (identificadores técnicos legados)
Trocar estes nomes quebraria sessões, dados ou integrações sem nenhum ganho para o usuário:

| Identificador | Onde | Motivo |
|---|---|---|
| Cookie `onoobi_session` | sessões | trocar desconectaria todos os usuários |
| Pacotes `@onoobi/shared`, `@onoobi/api`, `@onoobi/web` | monorepo | só internos; nenhum usuário vê |
| `onoobi.lang` (localStorage), cache `onoobi-shell-*` | navegador | preserva idioma escolhido e limpeza de caches antigos |
| Formato `onoobi-life-export/v1` | exportação de dados | arquivos já baixados continuam reconhecíveis |
| Chave de desenvolvimento `onoobi-life-insecure-dev-key` | só dev/testes | bancos locais existentes continuam abrindo |
| Repositório `onoobiiih/onoobi-life`, serviço Render `onoobi-life`, banco `onoobi-life-db` | infraestrutura | mantidos até o fim da migração; o novo Worker já se chama `onubi-life` |
