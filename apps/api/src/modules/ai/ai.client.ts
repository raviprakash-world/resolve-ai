import { Inject, Injectable } from '@nestjs/common';
import { currentRequestId } from '../../common/request-id.js';
import { ENV, type Env } from '../../config/env.js';

/** The only place that talks to the Python AI service. */
@Injectable()
export class AiClient {
  constructor(@Inject(ENV) private readonly env: Env) {}

  /** Uses an authenticated route, so a mismatched internal key shows up as "down". */
  async ping(): Promise<void> {
    const res = await fetch(new URL('/internal/v1/ping', this.env.AI_SERVICE_URL), {
      headers: {
        'x-internal-key': this.env.INTERNAL_API_KEY,
        'x-request-id': currentRequestId() ?? '',
      },
      signal: AbortSignal.timeout(2_000),
    });
    if (!res.ok) throw new Error(`AI service answered ${res.status}`);
  }
}
