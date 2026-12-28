import { Queue } from 'bullmq';
import { QUEUES } from './job-queue.js';

/** The jobs that gave up, as lines for a person. With `retry`, all of them also start again. */
export async function failedJobs(redisUrl: string, retry: boolean) {
  const lines: string[] = [];
  for (const name of QUEUES) {
    const queue = new Queue(name, { connection: { url: redisUrl } });
    try {
      for (const { id, data, failedReason, finishedOn } of await queue.getFailed()) {
        const at = new Date(finishedOn ?? 0).toISOString();
        lines.push(`${at} ${name} ${id} ${JSON.stringify(data)}: ${failedReason}`);
      }
      if (retry) await queue.retryJobs({ state: 'failed' });
    } finally {
      await queue.close();
    }
  }
  return lines;
}
