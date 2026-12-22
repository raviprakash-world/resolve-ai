import { LoggerModule as PinoModule } from 'nestjs-pino';
import { ENV, type Env } from '../config/env.js';

export const LoggerModule = PinoModule.forRootAsync({
  inject: [ENV],
  useFactory: (env: Env) => ({
    pinoHttp: {
      level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
      genReqId: (req) => req.id, // set by the requestId middleware
      // Headers carry tokens and cookies, and query strings can carry one-time links.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url.split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      autoLogging: { ignore: (req) => req.url?.startsWith('/api/health') ?? false },
    },
  }),
});
