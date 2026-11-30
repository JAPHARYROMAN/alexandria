// M00 stack compatibility spike. Throwaway; evidence only.
// Verifies: Node native TS execution, PGlite (Postgres-in-WASM) with FK/unique
// constraints, tsvector FTS, pg_trgm, SKIP LOCKED job lease, and a live
// Open Library request with real parsing. No mock data.
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";

type Check = { name: string; ok: boolean; detail: string };
const checks: Check[] = [];
const record = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

async function db() {
  const t0 = performance.now();
  const pg = await PGlite.create({ extensions: { pg_trgm } });
  const ver = (await pg.query<{ v: string }>("select version() as v")).rows[0].v;
  record("pglite.boot", true, `${ver.split(",")[0]} in ${(performance.now() - t0).toFixed(0)}ms`);

  await pg.exec(`
    create extension if not exists pg_trgm;
    create table work (id uuid primary key default gen_random_uuid(), title text not null, lang text,
      search tsvector generated always as (to_tsvector('simple', coalesce(title,''))) stored);
    create index work_fts on work using gin(search);
    create index work_trgm on work using gin(title gin_trgm_ops);
    create table source_record (id bigserial primary key, source_id text not null, external_id text not null,
      work_id uuid not null references work(id), unique(source_id, external_id));
    create table job (id bigserial primary key, kind text not null, state text not null default 'queued',
      lease_until timestamptz, attempts int not null default 0, idem_key text unique);
  `);

  const w = await pg.query<{ id: string }>("insert into work(title, lang) values ($1,'la') returning id",
    ["Philosophiae naturalis principia mathematica"]);
  const wid = w.rows[0].id;
  await pg.query("insert into source_record(source_id, external_id, work_id) values ('openlibrary','OL1W',$1)", [wid]);
  try {
    await pg.query("insert into source_record(source_id, external_id, work_id) values ('openlibrary','OL1W',$1)", [wid]);
    record("constraint.unique_source_external", false, "duplicate accepted");
  } catch (e) { record("constraint.unique_source_external", true, `rejected: ${(e as Error).message.slice(0, 80)}`); }
  try {
    await pg.query("insert into source_record(source_id, external_id, work_id) values ('x','y',gen_random_uuid())");
    record("constraint.foreign_key", false, "orphan accepted");
  } catch (e) { record("constraint.foreign_key", true, `rejected: ${(e as Error).message.slice(0, 80)}`); }

  const fts = await pg.query("select title from work where search @@ websearch_to_tsquery('simple', 'principia')");
  record("search.fts", fts.rows.length === 1, `rows=${fts.rows.length}`);
  const trg = await pg.query<{ s: number }>("select similarity(title, 'principia mathematika') as s from work");
  record("search.trigram_typo", trg.rows[0].s > 0.2, `similarity=${trg.rows[0].s.toFixed(3)}`);

  await pg.exec("insert into job(kind, idem_key) values ('harvest','a'),('harvest','b')");
  const claim = await pg.query<{ id: number }>(`update job set state='leased', lease_until=now()+interval '30 s', attempts=attempts+1
     where id = (select id from job where state='queued' order by id for update skip locked limit 1) returning id`);
  record("jobs.skip_locked_lease", claim.rows.length === 1, `claimed job ${claim.rows[0]?.id}`);
  const dup = await pg.query("insert into job(kind, idem_key) values ('harvest','a') on conflict (idem_key) do nothing returning id");
  record("jobs.idempotency_key", dup.rows.length === 0, `duplicate enqueue inserted ${dup.rows.length} rows`);
  await pg.close();
}

async function openLibrary() {
  const url = "https://openlibrary.org/search.json?q=philosophiae+naturalis+principia+mathematica&fields=key,title,author_name,first_publish_year,edition_count,language&limit=5";
  const t0 = performance.now();
  const res = await fetch(url, { headers: { "User-Agent": "AlexandriaM00Spike/0.1 (stack validation)" }, signal: AbortSignal.timeout(20000) });
  const ms = (performance.now() - t0).toFixed(0);
  if (!res.ok) { record("live.openlibrary.search", false, `HTTP ${res.status} in ${ms}ms`); return; }
  const body = await res.json() as { numFound: number; docs: Array<{ key: string; title: string; author_name?: string[]; first_publish_year?: number; edition_count?: number }> };
  const first = body.docs[0];
  record("live.openlibrary.search", body.docs.length > 0,
    `HTTP ${res.status} ${ms}ms numFound=${body.numFound} first=${first?.key} "${first?.title}" by ${first?.author_name?.join("; ")} editions=${first?.edition_count} first_publish=${first?.first_publish_year}`);
  if (first) {
    const r2 = await fetch(`https://openlibrary.org${first.key}/editions.json?limit=3`, { headers: { "User-Agent": "AlexandriaM00Spike/0.1 (stack validation)" }, signal: AbortSignal.timeout(20000) });
    const e = await r2.json() as { size: number; entries: Array<{ key: string; title: string; languages?: Array<{ key: string }>; publish_date?: string }> };
    record("live.openlibrary.editions", r2.ok && e.entries.length > 0,
      `HTTP ${r2.status} size=${e.size} sample=${e.entries.map(x => `${x.key}[${x.languages?.map(l => l.key.split("/").pop()).join(",") ?? "?"}|${x.publish_date ?? "?"}]`).join(" ")}`);
  }
}

await db();
await openLibrary().catch(e => record("live.openlibrary.search", false, String(e)));
console.log(`node ${process.version} ${process.platform}`);
for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"} ${c.name}: ${c.detail}`);
process.exitCode = checks.every(c => c.ok) ? 0 : 1;
