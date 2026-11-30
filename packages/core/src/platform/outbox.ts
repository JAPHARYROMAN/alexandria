// M01-T08 transactional outbox (Doc IV: canonical change + event in one
// transaction; consumers deduplicate by event id).
import type { Sql } from "./db.ts";

export interface OutboxEvent {
  id: string;
  seq: number;
  topic: string;
  aggregate_kind: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  correlation_id: string | null;
}

export async function publish(
  tx: Sql,
  topic: string,
  aggregateKind: string,
  aggregateId: string,
  payload: Record<string, unknown>,
  correlationId: string | null = null,
): Promise<string> {
  if (!tx.inTransaction)
    throw new Error("outbox publish must run inside the transaction that changes canonical state");
  const { rows } = await tx.query<{ id: string }>(
    `insert into outbox_event(topic, aggregate_kind, aggregate_id, payload, correlation_id)
     values ($1, $2, $3, $4, $5) returning id`,
    [topic, aggregateKind, aggregateId, JSON.stringify(payload), correlationId],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("outbox insert returned no id");
  return id;
}

export type Handler = (tx: Sql, event: OutboxEvent) => Promise<void>;

/**
 * Delivers one event to a consumer exactly once per (consumer, event id): the
 * receipt and the handler's effects commit together; a redelivery is a no-op.
 */
export async function deliver(
  db: Sql,
  consumer: string,
  event: OutboxEvent,
  handler: Handler,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const r = await tx.query(
      "insert into consumer_receipt(consumer, event_id) values ($1, $2) on conflict do nothing returning event_id",
      [consumer, event.id],
    );
    if (r.rows.length === 0) return false;
    await handler(tx, event);
    return true;
  });
}

export interface DrainOptions {
  limit?: number;
  /** Failed deliveries of one event before it is dead-lettered for this consumer (default 5). */
  maxAttempts?: number;
}

/**
 * Processes undelivered events for `consumer` in sequence order and returns how many were delivered.
 * A handler error is recorded against the event and rethrown, so the consumer stops (later events
 * are not delivered ahead of a failing one). Once an event has failed `maxAttempts` times it gets a
 * dead-letter receipt (kept in consumer_receipt/consumer_failure for inspection) and delivery
 * continues past it, so one poison event cannot block a consumer forever (review finding M9).
 */
export async function drain(
  db: Sql,
  consumer: string,
  topics: readonly string[],
  handler: Handler,
  options: DrainOptions = {},
): Promise<number> {
  const maxAttempts = options.maxAttempts ?? 5;
  if (!(maxAttempts >= 1)) throw new Error("maxAttempts must be >= 1");
  const { rows } = await db.query<OutboxEvent>(
    `select e.id, e.seq::int as seq, e.topic, e.aggregate_kind, e.aggregate_id, e.payload, e.correlation_id
       from outbox_event e
      where e.topic = any($2)
        and not exists (select 1 from consumer_receipt r where r.consumer = $1 and r.event_id = e.id)
      order by e.seq limit $3`,
    [consumer, topics, options.limit ?? 100],
  );
  let delivered = 0;
  for (const event of rows) {
    try {
      if (await deliver(db, consumer, event, handler)) delivered++;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const attempts = await db.transaction(async (tx) => {
        const r = await tx.query<{ attempts: number }>(
          `insert into consumer_failure(consumer, event_id, attempts, last_error) values ($1, $2, 1, $3)
           on conflict (consumer, event_id) do update
             set attempts = consumer_failure.attempts + 1, last_error = $3, last_failed_at = now()
           returning attempts`,
          [consumer, event.id, message.slice(0, 2000)],
        );
        const n = r.rows[0]?.attempts ?? 1;
        if (n >= maxAttempts) {
          await tx.query(
            "insert into consumer_receipt(consumer, event_id, outcome) values ($1, $2, 'dead_letter') on conflict do nothing",
            [consumer, event.id],
          );
        }
        return n;
      });
      if (attempts < maxAttempts) throw e;
    }
  }
  return delivered;
}
