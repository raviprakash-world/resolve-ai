import { type CanActivate, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';

/** For everything that lets a stranger in. Invitations do not use it: they always work. */
@Injectable()
export class SignUpGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate() {
    if (this.env.SIGN_UP === 'open') return true;
    throw new ForbiddenException({
      code: 'SIGN_UP_CLOSED',
      message: 'Sign-up is closed here. Ask your team for an invitation',
    });
  }
}
