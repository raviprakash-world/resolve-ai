import { failedJobs } from './common/failed-jobs.js';

// Run it where the API runs: docker compose exec api node dist/failed-jobs.js [retry]
const retry = process.argv[2] === 'retry';
const lines = await failedJobs(process.env.REDIS_URL!, retry);
console.log(lines.join('\n') || 'No failed jobs');
if (retry && lines.length > 0) console.log(`Started ${lines.length} again`);
