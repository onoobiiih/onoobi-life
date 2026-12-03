import type { Route } from "../http/core.ts";
import { notFound, badRequest } from "../http/core.ts";
import type { Db } from "../db/types.ts";
import { parseJson } from "../db/types.ts";
import { newId } from "../lib/crypto.ts";
import type { NotificationCategory, NotificationDto, TranslationKey } from "@onoobi/shared";
import { NOTIFICATION_CATEGORIES } from "@onoobi/shared";

export interface NewNotification {
  category: NotificationCategory;
  priority?: "low" | "normal" | "high";
  titleKey: TranslationKey;
  bodyKey: TranslationKey;
  params?: Record<string, string>;
  link?: string | null;
  /** Mesmo dedupeKey para o mesmo usuário = no máximo uma notificação (idempotência). */
  dedupeKey?: string | null;
}

export async function notify(db: Db, userId: string, n: NewNotification, at: Date): Promise<void> {
  await db.run(
    `INSERT INTO notifications (id, user_id, category, priority, title_key, body_key, params, link, dedupe_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
    [newId(), userId, n.category, n.priority ?? "normal", n.titleKey, n.bodyKey, JSON.stringify(n.params ?? {}), n.link ?? null, n.dedupeKey ?? null, at.toISOString()],
  );
}

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const r = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", [userId]);
  return Number(r?.n ?? 0);
}

interface Row {
  id: string;
  category: NotificationCategory;
  priority: "low" | "normal" | "high";
  title_key: string;
  body_key: string;
  params: unknown;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

const toDto = (r: Row): NotificationDto => ({
  id: r.id,
  category: r.category,
  priority: r.priority,
  titleKey: r.title_key,
  bodyKey: r.body_key,
  params: parseJson<Record<string, string>>(r.params, {}),
  link: r.link,
  readAt: r.read_at,
  createdAt: r.created_at,
});

export const notificationRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/notifications",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const userId = ctx.auth!.userId;
      const limit = Math.min(Math.max(Number(ctx.query.get("limit") ?? 30) || 30, 1), 100);
      const before = ctx.query.get("before");
      const category = ctx.query.get("category");
      const unreadOnly = ctx.query.get("unread") === "1";
      const where = ["user_id = ?"];
      const params: (string | number)[] = [userId];
      if (before) {
        if (Number.isNaN(Date.parse(before))) throw badRequest({ before: "invalid" });
        where.push("created_at < ?");
        params.push(new Date(before).toISOString());
      }
      if (category) {
        if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(category)) throw badRequest({ category: "invalid" });
        where.push("category = ?");
        params.push(category);
      }
      if (unreadOnly) where.push("read_at IS NULL");
      const rows = await db.all<Row>(
        `SELECT id, category, priority, title_key, body_key, params, link, read_at, created_at
           FROM notifications WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ?`,
        [...params, limit + 1],
      );
      const items = rows.slice(0, limit).map(toDto);
      return { items, nextBefore: rows.length > limit ? items[items.length - 1].createdAt : null, unread: await unreadCount(db, userId) };
    },
  },
  {
    method: "POST",
    path: "/api/notifications/:id/read",
    access: "user",
    async handler(ctx) {
      const { db, now } = ctx.services;
      // A condição user_id = ? garante o isolamento: não é possível marcar notificações de outra conta.
      const r = await db.run("UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?", [
        now().toISOString(),
        ctx.params.id,
        ctx.auth!.userId,
      ]);
      if (r.changes === 0) throw notFound();
      return { ok: true, unread: await unreadCount(db, ctx.auth!.userId) };
    },
  },
  {
    method: "POST",
    path: "/api/notifications/read-all",
    access: "user",
    async handler(ctx) {
      const { db, now } = ctx.services;
      await db.run("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", [now().toISOString(), ctx.auth!.userId]);
      return { ok: true, unread: 0 };
    },
  },
];
