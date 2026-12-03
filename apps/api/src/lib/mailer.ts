import type { Db } from "../db/types.ts";
import { newId } from "./crypto.ts";

export interface MailMessage {
  to: string;
  template: string;
  subject: string;
  body: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

/**
 * Provedor "console": grava o e-mail na tabela email_outbox para inspeção local.
 * Bloqueado em produção pela configuração. O log NÃO inclui o corpo (pode conter tokens).
 */
export class ConsoleMailer implements Mailer {
  private db: Db;
  private quiet: boolean;
  constructor(db: Db, quiet = false) {
    this.db = db;
    this.quiet = quiet;
  }
  async send(msg: MailMessage): Promise<void> {
    await this.db.run("INSERT INTO email_outbox (id, to_email, template, subject, body, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
      newId(),
      msg.to,
      msg.template,
      msg.subject,
      msg.body,
      new Date().toISOString(),
    ]);
    if (!this.quiet) {
      const masked = msg.to.replace(/^(.).*(@.*)$/, "$1***$2");
      console.log(`[mail:console] template=${msg.template} to=${masked} (stored in email_outbox)`);
    }
  }
}
