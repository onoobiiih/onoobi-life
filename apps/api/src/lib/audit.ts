import type { Db } from "../db/types.ts";
import { newId } from "./crypto.ts";

export interface AuditEntry {
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  /** Nunca incluir senhas, tokens, segredos, documentos ou dados financeiros. */
  metadata?: Record<string, string | number | boolean | null>;
  ip?: string | null;
}

export async function audit(db: Db, e: AuditEntry, now = new Date()): Promise<void> {
  await db.run(
    "INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, metadata, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [newId(), e.actorUserId, e.actorRole, e.action, e.targetType ?? null, e.targetId ?? null, JSON.stringify(e.metadata ?? {}), e.ip ?? null, now.toISOString()],
  );
}
