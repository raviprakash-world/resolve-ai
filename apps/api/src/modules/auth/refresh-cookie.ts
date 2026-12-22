import { Inject, Injectable } from '@nestjs/common';
import type { Session } from '@resolveai/shared';
import type { CookieOptions, Request, Response } from 'express';
import { ENV, type Env } from '../../config/env.js';
import { type IssuedSession, REFRESH_TOKEN_DAYS } from './session.service.js';

const NAME = 'refresh_token';

/** SameSite=Strict is the CSRF protection: other sites cannot make a browser send this cookie. */
@Injectable()
export class RefreshCookie {
  private readonly options: CookieOptions;

  constructor(@Inject(ENV) env: Env) {
    this.options = {
      httpOnly: true,
      sameSite: 'strict',
      secure: env.WEB_URL.startsWith('https:'),
      path: '/api/v1/auth',
    };
  }

  read(req: Request) {
    return req.headers.cookie?.match(/(?:^|; )refresh_token=([\w-]+)/)?.[1];
  }

  write(res: Response, { refreshToken, accessToken }: IssuedSession): { data: Session } {
    res.cookie(NAME, refreshToken, { ...this.options, maxAge: REFRESH_TOKEN_DAYS * 86_400_000 });
    return { data: { accessToken } };
  }

  clear(res: Response) {
    res.clearCookie(NAME, this.options);
  }
}
