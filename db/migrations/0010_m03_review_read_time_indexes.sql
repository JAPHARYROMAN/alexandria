-- 0010 Indexes for the read-time rights check (M03-end review A-H1). Forward-only (ADR-005).
--
-- Before each search and work page is answered, applyRecordedRightsChanges (search/documents.ts)
-- asks whether any rights event is undelivered and whether any rights decision took effect, was
-- revoked or expired since the last time pass. Without these indexes both questions scanned the whole
-- outbox and the whole rights_decision table on every request (found while measuring the check on the
-- working set: a sequential scan of 27,257 outbox events per request), and both tables only grow.
create index outbox_event_topic on outbox_event (topic, seq);
create index rights_decision_decided_at on rights_decision (decided_at);
create index rights_decision_expires_at on rights_decision (expires_at) where expires_at is not null;
create index rights_decision_revoked_at on rights_decision (revoked_at) where revoked_at is not null;
