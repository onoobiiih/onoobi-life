import type { Db } from "../db/types.ts";
import { audit } from "./audit.ts";

/**
 * Bootstrap do primeiro administrador sem acesso a terminal (Render gratuito, Cloudflare Workers):
 * defina ADMIN_BOOTSTRAP_EMAIL com o e-mail de uma conta JÁ CRIADA pela interface.
 * Só tem efeito enquanto não existir nenhum administrador; a ação é auditada.
 * Depois de usar, remova a variável.
 */
export async function bootstrapAdmin(db: Db, rawEmail: string | undefined, log: (m: string) => void = console.log): Promise<void> {
  const email = rawEmail?.trim().toLowerCase();
  if (!email) return;
  const admins = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
  if (Number(admins?.n ?? 0) > 0) {
    log("[onubi-life] ADMIN_BOOTSTRAP_EMAIL ignored: an administrator already exists. Remove the variable.");
    return;
  }
  const u = await db.get<{ id: string; status: string }>("SELECT id, status FROM users WHERE email = ?", [email]);
  if (!u || u.status !== "active") {
    log("[onubi-life] ADMIN_BOOTSTRAP_EMAIL: no active account with that email yet.");
    return;
  }
  const now = new Date().toISOString();
  await db.run("UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?", [now, u.id]);
  await db.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, u.id]);
  await audit(db, { actorUserId: null, actorRole: "bootstrap", action: "admin.role_granted_bootstrap", targetType: "user", targetId: u.id });
  log("[onubi-life] first administrator granted via ADMIN_BOOTSTRAP_EMAIL — remove this variable now.");
}
