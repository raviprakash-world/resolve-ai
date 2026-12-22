import { z } from 'zod';

// Zod's fast path needs eval, which the Content-Security-Policy blocks. It decides while schemas
// are being created, so main.tsx must import this file before anything else.
z.config({ jitless: true });
