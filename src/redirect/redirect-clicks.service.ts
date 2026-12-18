import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';

const STREAM = 'redirect:clicks';
const POLL_INTERVAL_MS = 8_000;
const BATCH_SIZE = 100;

@Injectable()
export class RedirectClicksService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedirectClicksService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private inFlight?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly redis: RedisService,
    private readonly database: DataSource,
  ) {}

  async enqueue(code: string): Promise<void> {
    try {
      await this.redis.appendStreamValue(STREAM, code);
    } catch (error) {
      this.logger.warn(`Unable to queue redirect click for ${code}`, error);
    }
  }

  onModuleInit(): void {
    this.schedule();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.inFlight;
  }

  private schedule(delay = POLL_INTERVAL_MS): void {
    if (this.stopping) {
      return;
    }
    this.timer = setTimeout(() => {
      this.inFlight = this.flush()
        .catch((error: unknown) => {
          this.logger.warn('Unable to count queued redirect clicks', error);
          return false;
        })
        .then((fullBatch) => this.schedule(fullBatch ? 0 : POLL_INTERVAL_MS));
    }, delay);
    this.timer.unref();
  }

  private async flush(): Promise<boolean> {
    const [checkpoint] = await this.database.query<{ eventId: string }[]>(
      'SELECT "eventId" FROM "redirect_click_checkpoint" WHERE "stream" = $1',
      [STREAM],
    );
    const events = await this.redis.readStreamValues(
      STREAM,
      checkpoint.eventId,
      BATCH_SIZE,
    );
    const last = events.at(-1);
    if (!last) {
      return false;
    }

    // Only the worker that advances this checkpoint can apply this batch.
    // PostgreSQL commits both writes together, so a replay cannot double-count.
    const [result] = await this.database.query<{ applied: boolean }[]>(
      `WITH advanced AS (
         UPDATE "redirect_click_checkpoint"
         SET "eventId" = $3
         WHERE "stream" = $1 AND "eventId" = $2
         RETURNING 1
       ), counts AS (
         SELECT code, count(*) AS clicks
         FROM unnest($4::text[]) AS events(code)
         GROUP BY code
       ), updated AS (
         UPDATE "links" AS link
         SET "clickCount" = link."clickCount" + counts.clicks
         FROM counts, advanced
         WHERE link.code = counts.code
         RETURNING 1
       )
       SELECT EXISTS (SELECT 1 FROM advanced) AS applied`,
      [STREAM, checkpoint.eventId, last.id, events.map((event) => event.value)],
    );
    if (result.applied) {
      await this.redis.trimStreamBefore(STREAM, last.id);
    }
    return events.length === BATCH_SIZE;
  }
}
