import {
  type BeforeApplicationShutdown,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { type Job, Queue, UnrecoverableError, Worker } from 'bullmq';
import type { RedisService } from '../database/redis.service.js';
import { AiError } from '../modules/ai/ai.client.js';

export const QUEUES = ['documents', 'tickets', 'notifications', 'sla', 'cleanup'] as const;

/**
 * Work in the background, with retries. A job can run twice or late, so `run` must be harmless when
 * repeated. Jobs carry IDs, not customer data: they are logged.
 */
export abstract class JobQueue<T extends object>
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  protected readonly logger = new Logger(this.constructor.name);
  private readonly queue: Queue;
  private worker?: Worker;
  private scheduling?: NodeJS.Timeout;
  /** Milliseconds before the second try; it doubles each time. */
  retryDelay = 5_000;
  /** Milliseconds between runs that nobody has to start, for work that looks for itself what to do. */
  repeatEvery?: number;

  constructor(
    private readonly name: (typeof QUEUES)[number],
    private readonly redisUrl: string,
    private readonly redis: RedisService,
  ) {
    // Without Redis adding a job must fail at once, not wait.
    this.queue = new Queue(name, {
      connection: { url: redisUrl, maxRetriesPerRequest: 1, enableOfflineQueue: false },
    });
    this.queue.on('error', (err) => this.logger.error(`Queue: ${err.message}`));
  }

  protected abstract run(data: T): Promise<void>;

  /** After the last try, or when the job could not even be queued. */
  protected onFailed?(data: T, err: Error): Promise<unknown>;

  /** Call it after the commit, or the job can start before its rows exist. Never throws. */
  async enqueue(data: T) {
    try {
      await this.queue.add(this.name, data, {
        attempts: 5,
        backoff: { type: 'exponential', delay: this.retryDelay },
        removeOnComplete: true,
        removeOnFail: { count: 1_000 },
      });
    } catch (err) {
      this.logger.error(`Could not queue a job: ${(err as Error).message}`);
      await this.onFailed?.(data, err as Error);
    }
  }

  onApplicationBootstrap() {
    const work = async ({ data }: Job<T>) => {
      try {
        await this.run(data);
      } catch (err) {
        if (err instanceof AiError && err.isPermanent) throw new UnrecoverableError(err.message);
        throw err;
      }
    };
    this.worker = new Worker<T>(this.name, work, {
      connection: { url: this.redisUrl },
      concurrency: 2,
    });
    const { repeatEvery } = this;
    if (repeatEvery) {
      this.scheduling = setInterval(() => void this.schedule(repeatEvery), repeatEvery);
      this.worker.once('ready', () => void this.schedule(repeatEvery));
    }
    this.worker.on('error', (err) => this.logger.error(`Worker: ${err.message}`));
    this.worker.on('failed', (job: Job<T> | undefined, err) => {
      if (job) {
        this.afterFailure(job, err).catch((e: Error) =>
          this.logger.error(`Could not record a failed job: ${e.message}`),
        );
      }
    });
  }

  /** Does nothing if it is there already. Redis can lose it, and nothing else would notice. */
  async schedule(every: number) {
    try {
      await this.queue.waitUntilReady();
      if (await this.queue.getJobScheduler(this.name)) return;
      await this.queue.upsertJobScheduler(
        this.name,
        { every },
        {
          name: this.name,
          data: {},
          opts: { removeOnComplete: true, removeOnFail: { count: 100 } },
        },
      );
    } catch (err) {
      this.logger.error(`Could not schedule: ${(err as Error).message}`);
    }
  }

  /** Waits for running jobs. One that is cut off runs again after the restart. */
  async beforeApplicationShutdown() {
    clearInterval(this.scheduling);
    // Without Redis there is nothing to wait for, and a normal close would never end.
    const isOffline = this.redis.client.status !== 'ready';
    await this.worker?.close(isOffline);
    await this.queue.close();
  }

  private async afterFailure(job: Job<T>, err: Error) {
    this.logger.warn(`Job ${JSON.stringify(job.data)} failed: ${err.message}`);
    if (await job.isFailed()) await this.onFailed?.(job.data, err); // else it will be tried again
  }
}
