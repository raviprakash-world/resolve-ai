import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { ENV, type Env } from '../../config/env.js';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport;

  constructor(@Inject(ENV) private readonly env: Env) {
    // The defaults are minutes long, and someone may be waiting for deliver().
    const timeouts = { connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 10_000 };
    this.transport = createTransport({ url: env.SMTP_URL, ...timeouts }, { from: env.MAIL_FROM });
  }

  /**
   * Returns before the mail is sent, so response times do not reveal which accounts exist.
   * shortcut: a failed or interrupted send is only logged and the person must ask again. Not in
   * the job queue, because Redis would then hold working sign-in links; encrypt them first.
   */
  send(to: string, subject: string, lines: string[]) {
    void this.deliver(to, subject, lines);
  }

  /** Waits for the mail server, and tells whether it accepted the mail. */
  async deliver(to: string, subject: string, lines: string[]) {
    try {
      await this.transport.sendMail({ to, subject, text: lines.join('\n\n') });
      return true;
    } catch (err) {
      this.logger.error(`Sending mail failed: ${(err as Error).message}`);
      return false;
    }
  }

  /** The token is in the fragment, which browsers never send to servers, so it stays out of logs. */
  link(path: string, token: string) {
    return new URL(`${path}#${token}`, this.env.WEB_URL).href;
  }
}
