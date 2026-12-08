import { eq } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { db, schema } from '../db/client.js';
import { config } from '../config.js';

export interface Mail {
  to: string;
  subject: string;
  body: string;
  idempotencyKey: string;
  runId: string;
  smtpUrl?: string;
}

export interface Mailer {
  send(mail: Mail): Promise<{ id: string; deduplicated: boolean; transport: string }>;
}

/**
 * Every message is first recorded in `mailbox` keyed by run:node. The unique
 * key makes a retried or replayed step a no-op instead of a second email.
 * With SMTP configured the message is then delivered; otherwise the mailbox is
 * the destination (the Outbox page in the UI).
 */
export class DbMailer implements Mailer {
  async send(mail: Mail) {
    const smtp = mail.smtpUrl || config.SMTP_URL;
    const transport = smtp ? 'smtp' : 'outbox';
    const inserted = await db
      .insert(schema.mailbox)
      .values({
        idempotencyKey: mail.idempotencyKey,
        runId: mail.runId,
        to: mail.to,
        subject: mail.subject,
        body: mail.body,
        transport,
      })
      .onConflictDoNothing({ target: schema.mailbox.idempotencyKey })
      .returning({ id: schema.mailbox.id });
    if (!inserted[0]) return { id: mail.idempotencyKey, deduplicated: true, transport };
    if (smtp) {
      try {
        await nodemailer.createTransport(smtp).sendMail({
          from: 'RAYZA Flow <no-reply@rayza.local>',
          to: mail.to,
          subject: mail.subject,
          text: mail.body,
          messageId: `<${mail.idempotencyKey.replace(':', '.')}@rayza-flow>`,
        });
      } catch (e) {
        // Release the key so the retry can deliver; the SMTP Message-ID lets receivers dedupe.
        await db.delete(schema.mailbox).where(eq(schema.mailbox.id, inserted[0].id));
        throw e;
      }
    }
    return { id: inserted[0].id, deduplicated: false, transport };
  }
}
