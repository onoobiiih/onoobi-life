# API — ONOOBI LIFE (v0.1, Etapa 1)

Base: mesma origem do app. JSON em todas as requisições/respostas. Mutações exigem `Content-Type: application/json` e origem igual a `APP_ORIGIN` (proteção CSRF). Autenticação por cookie `onoobi_session` (HttpOnly).

Erros: `{ "error": { "code": "VALIDATION|UNAUTHORIZED|FORBIDDEN|NOT_FOUND|RATE_LIMITED|EMAIL_TAKEN|INVALID_CREDENTIALS|WEAK_PASSWORD|ACCOUNT_SUSPENDED|MFA_INVALID|TOKEN_INVALID|ADMIN_MFA_REQUIRED|BAD_ORIGIN|PAYLOAD_TOO_LARGE|CONFIRMATION_MISMATCH|TERMS_REQUIRED|INTERNAL", "message": "...", "fields": {...} } }`

## Público
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/health` | Saúde e dialeto do banco |
| GET | `/api/auth/session` | `{ me }` ou `{ me: null }` (sem 401) |
| GET | `/api/auth/providers` | Provedores de login habilitados |
| POST | `/api/auth/register` | `{ email, password, acceptTerms: true, language?, timezone? }` → 201 `{ me }` |
| POST | `/api/auth/login` | `{ email, password }` → `{ me }` ou `{ mfaRequired: true, mfaToken }` |
| POST | `/api/auth/mfa/verify` | `{ mfaToken, code }` (TOTP ou código de recuperação) → `{ me }` |
| POST | `/api/auth/logout` | Encerra a sessão atual |
| POST | `/api/auth/password/forgot` | `{ email }` → sempre `{ ok: true }` |
| POST | `/api/auth/password/reset` | `{ token, password }` — encerra todas as sessões |
| GET | `/api/plans` | Planos ativos |

## Usuário autenticado
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/me` | Conta, sessão, perfil, preferências, plano, não lidas |
| PATCH | `/api/me/profile` | `displayName, avatarDataUrl, country, state, city, profession, residenceType, goals` |
| PATCH | `/api/me/preferences` | `language, currency, timezone, theme, accentColor, textScale, highContrast, reduceMotion, notificationPrefs` |
| PUT | `/api/me/dashboard` | `{ layout: [{ id, visible }] }` |
| POST | `/api/me/onboarding` | `{ step, completed? }` |
| POST | `/api/me/password` | `{ currentPassword, newPassword }` |
| GET | `/api/me/sessions` | Dispositivos conectados |
| DELETE | `/api/me/sessions/:id` | Desconecta um dispositivo |
| POST | `/api/me/sessions/revoke-others` | Desconecta os demais |
| POST | `/api/me/mfa/setup` | `{ secret, otpauthUrl }` |
| POST | `/api/me/mfa/enable` | `{ code }` → `{ recoveryCodes }` |
| POST | `/api/me/mfa/disable` | `{ password, code }` |
| GET | `/api/me/export` | Download JSON dos dados pessoais |
| POST | `/api/me/delete` | `{ password, code?, confirm: true }` |
| GET | `/api/notifications` | `?limit&before&category&unread=1` |
| POST | `/api/notifications/:id/read` · `/api/notifications/read-all` | Marcar como lida |

## Administração (função admin + 2FA verificado na sessão)
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/admin/overview` | Métricas reais (receita = `null` até Etapa 5) |
| GET | `/api/admin/users` | `?q&page` — somente metadados |
| POST | `/api/admin/users/:id/status` | `{ status: active|suspended|blocked, reason }` |
| POST | `/api/admin/users/:id/revoke-sessions` | `{ reason }` |
| POST | `/api/admin/users/:id/plan` | `{ plan, until, reason }` (plano promocional) |
| GET / PATCH | `/api/admin/plans` · `/api/admin/plans/:code` | Preços, teste, integrantes, disponibilidade |
| GET | `/api/admin/audit` | `?page&action=prefixo` |
| POST | `/api/admin/preview` | `{ plan | null }` — modo de testes da própria sessão |
