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

/** Processes up to `limit` undelivered events for `consumer` in sequence order. */
export async function drain(
  db: Sql,
  consumer: string,
  topics: readonly string[],
  handler: Handler,
  limit = 100,
): Promise<number> {
  const { rows } = await db.query<OutboxEvent>(
    `select e.id, e.seq::int as seq, e.topic, e.aggregate_kind, e.aggregate_id, e.payload, e.correlation_id
       from outbox_event e
      where e.topic = any($2)
        and not exists (select 1 from consumer_receipt r where r.consumer = $1 and r.event_id = e.id)
      order by e.seq limit $3`,
    [consumer, topics, limit],
  );
  let delivered = 0;
  for (const event of rows) if (await deliver(db, consumer, event, handler)) delivered++;
  return delivered;
}
