-- 0011 Events the API applies before answering (M03-end re-audit N2, N5, N6). Forward-only (ADR-005).
--
-- applyRecordedRightsChanges (search/documents.ts) applies, before each search and work page, every
-- recorded event that can take something out of the search documents: rights decisions and
-- revocations, and merges and splits (a merge moves editions to the survivor while the merged work's
-- document still lists them). It used to find them by an anti-join of every rights event against
-- every receipt, a cost that grew with every rights event ever delivered and was paid on every
-- request (N6). This table holds exactly the events still to apply: a trigger adds each one in the
-- transaction that publishes it, and the transaction that applies it to the documents deletes it.
-- A row stays until the event has really been applied: an event the consumer dead-lettered (its
-- receipt says 'dead_letter') was never applied, so it stays, and the API refuses to answer rather
-- than serve what it may withdraw (N5).
create table search_read_time_event (
  event_id uuid primary key references outbox_event(id),
  seq bigint not null
);
create index search_read_time_event_seq on search_read_time_event (seq);

create function search_read_time_event_note() returns trigger language plpgsql as $$
begin
  insert into search_read_time_event (event_id, seq) values (new.id, new.seq);
  return null;
end
$$;

create trigger outbox_event_read_time after insert on outbox_event
  for each row
  when (new.topic in ('rights.decided', 'rights.revoked')
        or (new.topic = 'work.changed' and new.payload ->> 'change' in ('merged', 'split')))
  execute function search_read_time_event_note();

-- Events already recorded and not yet applied by the search consumer.
insert into search_read_time_event (event_id, seq)
select e.id, e.seq from outbox_event e
 where (e.topic in ('rights.decided', 'rights.revoked')
        or (e.topic = 'work.changed' and e.payload ->> 'change' in ('merged', 'split')))
   and not exists (select 1 from consumer_receipt r
                    where r.consumer = 'search-document' and r.event_id = e.id and r.outcome = 'processed');
