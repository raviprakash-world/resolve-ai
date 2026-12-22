import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { ENV, type Env } from '../../config/env.js';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.transport = createTransport(env.SMTP_URL, { from: env.MAIL_FROM });
  }

  /**
   * Returns before the mail is sent, so response times do not reveal which accounts exist.
   * shortcut: a failed or interrupted send is only logged and the person must ask again; move to
   * the BullMQ email queue when it arrives in Phase 5.
   */
  send(to: string, subject: string, lines: string[]) {
    this.transport
      .sendMail({ to, subject, text: lines.join('\n\n') })
      .catch((err: Error) => this.logger.error(`Sending mail failed: ${err.message}`));
  }

  /** The token is in the fragment, which browsers never send to servers, so it stays out of logs. */
  link(path: string, token: string) {
    return new URL(`${path}#${token}`, this.env.WEB_URL).href;
  }
}
