/**
 * Etapa 2 (parte 2) — Scanner de recibos.
 *  - A foto é reduzida no aparelho (JPEG) antes do envio; aqui só aceitamos JPEG/PNG/WebP de verdade (checagem de assinatura).
 *  - Revisão antes de salvar: a pessoa confirma loja, valor, data e categoria.
 *  - Duplicados: mesma foto (hash) ou mesmo valor + data + loja → aviso; só salva se a pessoa confirmar.
 *  - Opcionalmente vira uma despesa na conta escolhida.
 */
import type { Route } from "../http/core.ts";
import { HttpError, badRequest, notFound, obj } from "../http/core.ts";
import type { Db } from "../db/types.ts";
import { toBool } from "../db/types.ts";
import { newId, sha256 } from "../lib/crypto.ts";
import { isCurrency } from "@onoobi/shared";
import { txt, money, date, prefs, ownAccount, validCategory, checkBudgets } from "./finance.ts";

const MAX_IMAGE_BYTES = 2_500_000;
const MAX_THUMB_BYTES = 80_000;

function decodeImage(v: unknown, maxBytes: number, key: string): { dataUrl: string; bytes: Buffer } {
  if (typeof v !== "string") throw badRequest({ [key]: "invalid" });
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(v);
  if (!m) throw badRequest({ [key]: "invalid" });
  const bytes = Buffer.from(m[2], "base64");
  if (!bytes.length || bytes.length > maxBytes) throw badRequest({ [key]: "too_large" });
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
  const ok = (m[1] === "image/jpeg" && isJpeg) || (m[1] === "image/png" && isPng) || (m[1] === "image/webp" && isWebp);
  if (!ok) throw badRequest({ [key]: "invalid" });
  return { dataUrl: v, bytes };
}

function dto(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    merchant: (r.merchant as string | null) ?? null,
    amountMinor: r.amount_minor === null || r.amount_minor === undefined ? null : Number(r.amount_minor),
    currency: String(r.currency).trim(),
    date: String(r.date),
    category: (r.category as string | null) ?? null,
    transactionId: (r.transaction_id as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    thumb: (r.thumb as string | null) ?? null,
    createdAt: String(r.created_at),
  };
}

const LIST_COLUMNS = "id, merchant, amount_minor, currency, date, category, transaction_id, notes, thumb, created_at";

async function findDuplicate(db: Db, uid: string, hash: string, merchant: string | null, amount: number | null, day: string, exceptId?: string) {
  const sameImage = await db.get<{ id: string }>("SELECT id FROM receipts WHERE user_id = ? AND image_hash = ? AND id <> ?", [uid, hash, exceptId ?? ""]);
  if (sameImage) return { kind: "image", id: sameImage.id };
  if (amount !== null) {
    const similar = await db.get<{ id: string }>(
      "SELECT id FROM receipts WHERE user_id = ? AND amount_minor = ? AND date = ? AND LOWER(COALESCE(merchant, '')) = LOWER(?) AND id <> ?",
      [uid, amount, day, merchant ?? "", exceptId ?? ""],
    );
    if (similar) return { kind: "similar", id: similar.id };
  }
  return null;
}

export const receiptRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/finance/receipts",
    access: "user",
    async handler(ctx) {
      const rows = await ctx.services.db.all<Record<string, unknown>>(
        `SELECT ${LIST_COLUMNS} FROM receipts WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT 300`,
        [ctx.auth!.userId],
      );
      return { receipts: rows.map(dto) };
    },
  },
  {
    method: "GET",
    path: "/api/finance/receipts/:id",
    access: "user",
    async handler(ctx) {
      const r = await ctx.services.db.get<Record<string, unknown>>(`SELECT ${LIST_COLUMNS}, image FROM receipts WHERE id = ? AND user_id = ?`, [ctx.params.id, ctx.auth!.userId]);
      if (!r) throw notFound();
      return { receipt: { ...dto(r), image: String(r.image) } };
    },
  },
  {
    method: "POST",
    path: "/api/finance/receipts",
    access: "user",
    maxBody: 4 * 1024 * 1024,
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const p = await prefs(ctx);
      const image = decodeImage(b.image, MAX_IMAGE_BYTES, "image");
      const thumb = b.thumb === undefined || b.thumb === null ? null : decodeImage(b.thumb, MAX_THUMB_BYTES, "thumb").dataUrl;
      const merchant = txt(b, "merchant", 80);
      const amount = b.amountMinor === undefined || b.amountMinor === null ? null : money(b, "amountMinor");
      const day = date(b, "date", p.today);
      const category = b.category === undefined || b.category === null || b.category === "" ? null : await validCategory(db, uid, "expense", b.category);
      const notes = txt(b, "notes", 500);
      let currency = typeof b.currency === "string" ? b.currency.toUpperCase() : p.currency;
      if (!isCurrency(currency)) throw badRequest({ currency: "invalid" });

      // Vira despesa: precisa de valor e conta; a moeda passa a ser a da conta.
      let account: Awaited<ReturnType<typeof ownAccount>> | null = null;
      if (b.accountId !== undefined && b.accountId !== null && b.accountId !== "") {
        if (amount === null) throw badRequest({ amountMinor: "required" });
        account = await ownAccount(db, uid, b.accountId);
        if (toBool(account.archived)) throw badRequest({ accountId: "invalid" });
        currency = account.currency.trim();
      }

      const hash = sha256(image.bytes.toString("base64"));
      if (b.force !== true) {
        const dup = await findDuplicate(db, uid, hash, merchant, amount, day);
        if (dup) throw new HttpError(409, "DUPLICATE", "Possible duplicate receipt", { duplicate: dup.kind, existingId: dup.id });
      }

      const id = newId();
      const iso = now().toISOString();
      let txId: string | null = null;
      await db.transaction(async (tx) => {
        if (account && amount !== null) {
          txId = newId();
          await tx.run(
            `INSERT INTO transactions (id, user_id, account_id, kind, amount_minor, currency, date, description, category, source, source_ref, created_at, updated_at)
             VALUES (?, ?, ?, 'expense', ?, ?, ?, ?, ?, 'receipt', ?, ?, ?)`,
            [txId, uid, account.id, amount, currency, day, merchant, category ?? "other", `receipt:${id}`, iso, iso],
          );
        }
        await tx.run(
          `INSERT INTO receipts (id, user_id, image, image_hash, thumb, merchant, amount_minor, currency, date, category, transaction_id, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, uid, image.dataUrl, hash, thumb, merchant, amount, currency, day, category, txId, notes, iso, iso],
        );
      });
      if (txId) await checkBudgets(ctx, db, category ?? "other", currency);
      ctx.res.statusCode = 201;
      return { receipt: dto((await db.get<Record<string, unknown>>(`SELECT ${LIST_COLUMNS} FROM receipts WHERE id = ?`, [id]))!) };
    },
  },
  {
    method: "PATCH",
    path: "/api/finance/receipts/:id",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const r = await db.get<Record<string, unknown>>("SELECT * FROM receipts WHERE id = ? AND user_id = ?", [ctx.params.id, uid]);
      if (!r) throw notFound();
      const merchant = b.merchant === undefined ? ((r.merchant as string | null) ?? null) : txt(b, "merchant", 80);
      const amount = b.amountMinor === undefined ? (r.amount_minor === null ? null : Number(r.amount_minor)) : b.amountMinor === null ? null : money(b, "amountMinor");
      const day = b.date === undefined ? String(r.date) : date(b, "date");
      const category = b.category === undefined ? ((r.category as string | null) ?? null) : b.category === null || b.category === "" ? null : await validCategory(db, uid, "expense", b.category);
      const notes = b.notes === undefined ? ((r.notes as string | null) ?? null) : txt(b, "notes", 500);
      const iso = now().toISOString();
      await db.transaction(async (tx) => {
        await tx.run("UPDATE receipts SET merchant = ?, amount_minor = ?, date = ?, category = ?, notes = ?, updated_at = ? WHERE id = ? AND user_id = ?", [
          merchant,
          amount,
          day,
          category,
          notes,
          iso,
          ctx.params.id,
          uid,
        ]);
        // Mantém a despesa ligada em sincronia com o recibo corrigido.
        if (r.transaction_id && amount !== null) {
          await tx.run("UPDATE transactions SET amount_minor = ?, date = ?, description = ?, category = ?, updated_at = ? WHERE id = ? AND user_id = ?", [
            amount,
            day,
            merchant,
            category ?? "other",
            iso,
            String(r.transaction_id),
            uid,
          ]);
        }
      });
      return { receipt: dto((await db.get<Record<string, unknown>>(`SELECT ${LIST_COLUMNS} FROM receipts WHERE id = ?`, [ctx.params.id]))!) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/receipts/:id",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const uid = ctx.auth!.userId;
      const r = await db.get<{ id: string; transaction_id: string | null }>("SELECT id, transaction_id FROM receipts WHERE id = ? AND user_id = ?", [ctx.params.id, uid]);
      if (!r) throw notFound();
      const alsoExpense = ctx.query.get("withExpense") === "1";
      await db.transaction(async (tx) => {
        await tx.run("DELETE FROM receipts WHERE id = ?", [r.id]);
        if (alsoExpense && r.transaction_id) await tx.run("DELETE FROM transactions WHERE id = ? AND user_id = ?", [r.transaction_id, uid]);
      });
      return { ok: true };
    },
  },
];
