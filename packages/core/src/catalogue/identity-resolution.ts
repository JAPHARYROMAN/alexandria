// M01-T05 work identity resolution (AX-026). Conservative, reversible, auditable:
//   - exact persistent identifiers that point at exactly one active work → automatic link;
//   - identifiers pointing at several works → conflict (no link, merge candidate for review);
//   - similarity (title, creators, date) → merge *candidate* only; never an automatic merge;
//   - only ACTIVE works are matched or proposed; a withdrawn work is never a target;
//   - merges keep the merged work's row and record a manifest so split restores it exactly;
//   - merges are refused while the merged work carries an active rights denial (it would otherwise be
//     silently dropped: rights never transfer between works), and splits must be undone LIFO.
import { type Actor, actorPrincipalId, authorize } from "../identity/authz.ts";
import { recordAudit } from "../platform/audit.ts";
import { maybeOne, type Sql } from "../platform/db.ts";
import { publish } from "../platform/outbox.ts";
import { type IdentifierType, normalizeIdentifier } from "./identifiers.ts";
import { jaccard, normalizeName, normalizeTitle, tokens } from "./text.ts";

/** Identifier types strong enough to establish work identity (edition-scoped ones resolve via their edition). */
export const STRONG_IDENTIFIERS: ReadonlySet<IdentifierType> = new Set([
  "olid_work",
  "olid_edition",
  "isbn10",
  "isbn13",
  "doi",
  "oclc",
  "lccn",
  "ia",
  "gutenberg",
  "wikidata",
]);

export interface Observation {
  title: string;
  creators: string[];
  year?: number | null;
  language?: string | null;
  identifiers: Array<{ type: IdentifierType; value: string }>;
  /** sha256 of acquired bytes, if any. Identical bytes are evidence, not proof, of the same work (Doc V). */
  contentSha256?: string | null;
}

export interface Candidate {
  workId: string;
  score: number;
  evidence: { title: number; creators: number; date: number | null; identicalBytes?: boolean };
}

export type Resolution =
  | { outcome: "matched"; workId: string; via: Array<{ type: string; value: string }> }
  | { outcome: "conflict"; workIds: string[]; via: Array<{ type: string; value: string }> }
  | { outcome: "unmatched"; candidates: Candidate[] };

export const CANDIDATE_THRESHOLD = 0.75;
/**
 * The least title similarity with which a work can still score CANDIDATE_THRESHOLD: creators and
 * date contribute at most 0.5, so 0.5·title ≥ threshold − 0.5. Less a margin for the score's
 * rounding to 4 decimals, so the SQL filter never excludes a work scoreCandidate would accept.
 */
export const MIN_TITLE_SIMILARITY = (CANDIDATE_THRESHOLD - 0.5) / 0.5 - 0.001;
/** Safety cap on works scored per observation (never reached in tests or the M02-T06 live run). */
const POOL_CAP = 1000;

/** Follows merged_into to the survivor; returns null unless that survivor is active. */
async function activeSurvivorOf(sql: Sql, workId: string): Promise<string | null> {
  let current = workId;
  for (let hops = 0; hops < 32; hops++) {
    const w = await maybeOne<{ merged_into: string | null; lifecycle: string }>(
      sql,
      "select merged_into, lifecycle from work where id = $1",
      [current],
    );
    if (!w) return null;
    if (!w.merged_into) return w.lifecycle === "active" ? current : null;
    current = w.merged_into;
  }
  throw new Error(`merge chain too deep from ${workId}`);
}

export function scoreCandidate(
  obs: Observation,
  w: { title: string; creators: string[]; year: number | null },
): Candidate["evidence"] & { score: number } {
  const title = jaccard(tokens(obs.title), tokens(w.title));
  const a = obs.creators.map(normalizeName);
  const b = w.creators.map(normalizeName);
  // Unknown creators give no evidence either way (0), never a free match.
  let creators = 0;
  for (const x of a)
    for (const y of b) creators = Math.max(creators, jaccard(new Set(x.split(" ")), new Set(y.split(" "))));
  const date = obs.year != null && w.year != null ? (Math.abs(obs.year - w.year) <= 2 ? 1 : 0) : null;
  const score = 0.5 * title + 0.35 * creators + 0.15 * (date ?? 0.5);
  return { title, creators, date, score: Math.round(score * 10000) / 10000 };
}

export async function resolveWork(sql: Sql, obs: Observation): Promise<Resolution> {
  const via: Array<{ type: string; value: string }> = [];
  const workIds = new Set<string>();
  for (const ident of obs.identifiers) {
    if (!STRONG_IDENTIFIERS.has(ident.type)) continue;
    let value: string;
    try {
      value = normalizeIdentifier(ident.type, ident.value);
    } catch {
      continue; // invalid identifiers are evidence of nothing
    }
    const { rows } = await sql.query<{ work_id: string }>(
      `select coalesce(i.work_id, e.work_id) as work_id
         from identifier i left join edition e on e.id = i.edition_id
        where i.type = $1 and i.value = $2 and coalesce(i.work_id, e.work_id) is not null`,
      [ident.type, value],
    );
    let hit = false;
    for (const r of rows) {
      const w = await activeSurvivorOf(sql, r.work_id);
      if (w) {
        workIds.add(w);
        hit = true;
      }
    }
    if (hit) via.push({ type: ident.type, value });
  }
  if (workIds.size === 1) return { outcome: "matched", workId: [...workIds][0] as string, via };
  if (workIds.size > 1) return { outcome: "conflict", workIds: [...workIds].sort(), via };

  // No identifier match: look for similarity candidates among active works that contain the
  // observation's longest title word. The score is 0.5·title + 0.35·creators + 0.15·date, so a
  // work can reach CANDIDATE_THRESHOLD only if
  //   - its title similarity (Jaccard of title words) is at least MIN_TITLE_SIMILARITY, computed in
  //     SQL exactly as scoreCandidate computes it; and
  //   - one of its creators shares a name word with one of the observation's: with no shared word
  //     the creator term is 0 and the score at most 0.5 + 0.15 = 0.65. (agent.name_normalized is
  //     normalizeName(display_name), the form scoreCandidate compares.) An observation without
  //     creators therefore has no similarity candidates, and no query is made.
  // Both are necessary conditions, so the filters never drop a work that could become a candidate.
  // The pool is ranked by title similarity (stable tie-break: title, creation time, id) under a
  // safety cap (POOL_CAP). Only more than POOL_CAP works sharing both title and creator words can
  // reach the cap; then the cut is deterministic and keeps the most similar titles.
  // (M02-T06 ranked a pool of 50 by shared-word count, and the M02-end review showed decoys sharing
  // more words could push out a work scoring 0.825; its re-audit showed 1,000 same-title works by
  // other creators could still fill the cap. Before M02-T06 the 50 were arbitrary.)
  const norm = normalizeTitle(obs.title);
  const words = [...tokens(obs.title)];
  const longest = [...words].sort((a, b) => b.length - a.length)[0] ?? norm;
  const creatorWords = [...new Set(obs.creators.flatMap((c) => normalizeName(c).split(" ")))].filter(Boolean);
  const { rows } =
    creatorWords.length === 0
      ? { rows: [] }
      : await sql.query<{
          id: string;
          title: string;
          year: string | null;
          creators: string[] | null;
        }>(
          `with pool as (
       select w.id, w.title, w.title_normalized, w.created_at, w.created_earliest,
              (select count(*) from (select unnest(string_to_array(w.title_normalized, ' '))
                                     intersect select unnest($3::text[])) i)::float8 /
              nullif((select count(*) from (select unnest(string_to_array(w.title_normalized, ' '))
                                            union select unnest($3::text[])) u), 0) as title_similarity
         from work w
        where w.lifecycle = 'active' and (w.title_normalized = $1 or w.title_normalized like '%' || $2 || '%')
          and exists (select 1 from work_agent cw join agent ca on ca.id = cw.agent_id
                       where cw.work_id = w.id and string_to_array(ca.name_normalized, ' ') && $5::text[])
     ), scored as (
       select * from pool where coalesce(title_similarity, 0) >= $4
        order by title_similarity desc, title_normalized, created_at, id
        limit ${POOL_CAP}
     )
     select s.id, s.title, (s.created_earliest / 10000)::text as year,
            array_remove(array_agg(a.display_name), null) as creators
       from scored s
       left join work_agent wa on wa.work_id = s.id
       left join agent a on a.id = wa.agent_id
      group by s.id, s.title, s.created_earliest, s.title_similarity, s.title_normalized, s.created_at
      order by s.title_similarity desc, s.title_normalized, s.created_at, s.id`,
          [norm, longest, words, MIN_TITLE_SIMILARITY, creatorWords],
        );
  const candidates: Candidate[] = [];
  if (obs.contentSha256) {
    const { rows: same } = await sql.query<{ work_id: string }>(
      `select distinct coalesce(a.work_id, e.work_id) as work_id
         from artifact a left join edition e on e.id = a.edition_id where a.sha256 = $1`,
      [obs.contentSha256],
    );
    for (const r of same) {
      const w = await activeSurvivorOf(sql, r.work_id);
      if (!w || candidates.some((c) => c.workId === w)) continue;
      candidates.push({
        workId: w,
        score: 0.9,
        evidence: { title: 0, creators: 0, date: null, identicalBytes: true },
      });
    }
  }
  for (const r of rows) {
    if (candidates.some((c) => c.workId === r.id)) continue;
    const s = scoreCandidate(obs, {
      title: r.title,
      creators: r.creators ?? [],
      year: r.year === null ? null : Number(r.year),
    });
    if (s.score >= CANDIDATE_THRESHOLD) {
      candidates.push({
        workId: r.id,
        score: s.score,
        evidence: { title: s.title, creators: s.creators, date: s.date },
      });
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  return { outcome: "unmatched", candidates };
}

/** Records a possible duplicate pair for review (never merges). Contributors and system resolvers may propose. */
export async function proposeMergeCandidate(
  db: Sql,
  actor: Actor,
  workA: string,
  workB: string,
  score: number,
  evidence: Record<string, unknown>,
): Promise<string> {
  authorize(actor, "catalogue.contribute");
  if (workA === workB) throw new Error("cannot propose a work as its own duplicate");
  const [a, b] = workA < workB ? [workA, workB] : [workB, workA];
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `insert into merge_candidate(work_a, work_b, score, evidence) values ($1, $2, $3, $4)
       on conflict (work_a, work_b) do update set score = greatest(merge_candidate.score, excluded.score)
       returning id`,
      [a, b, score, JSON.stringify(evidence)],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("merge candidate upsert returned no id");
    await recordAudit(tx, {
      actor,
      action: "identity.propose_candidate",
      objectKind: "merge_candidate",
      objectId: id,
      details: { workA: a, workB: b, score, evidence },
    });
    return id;
  });
}

/** A reviewer rejects a proposed pair: they are not the same work. */
export async function rejectMergeCandidate(
  db: Sql,
  actor: Actor,
  candidateId: string,
  rationale: string,
): Promise<void> {
  authorize(actor, "identity.review_candidate");
  const by = actorPrincipalId(actor);
  if (!by) throw new Error("candidate review requires a named reviewer");
  if (rationale.trim().length === 0) throw new Error("rejection rationale is required");
  await db.transaction(async (tx) => {
    const r = await tx.query(
      `update merge_candidate set status = 'rejected', reviewed_by = $2, reviewed_at = now()
        where id = $1 and status = 'open' returning id`,
      [candidateId, by],
    );
    if (r.rows.length !== 1) throw new MergeConflictError(`candidate ${candidateId} is not open`);
    await recordAudit(tx, {
      actor,
      action: "identity.reject_candidate",
      objectKind: "merge_candidate",
      objectId: candidateId,
      details: { rationale },
    });
  });
}

interface Manifest {
  editions: string[];
  identifiers: number[];
  sourceRecords: string[];
  artifacts: string[];
  workAgents: Array<{ agent_id: string; role: string }>;
  workDomains: string[];
  /** The reviewed merge_candidate this merge accepted; reopened on split. */
  candidateId?: string | null;
}

export class MergeConflictError extends Error {}

export async function mergeWorks(
  db: Sql,
  actor: Actor,
  survivorId: string,
  mergedId: string,
  rationale: string,
  candidateId?: string,
): Promise<string> {
  authorize(actor, "identity.merge");
  if (candidateId) authorize(actor, "identity.review_candidate");
  const by = actorPrincipalId(actor);
  if (!by) throw new Error("merges require a named reviewer");
  if (rationale.trim().length === 0) throw new Error("merge rationale is required");
  if (survivorId === mergedId) throw new MergeConflictError("cannot merge a work into itself");
  return db.transaction(async (tx) => {
    const { rows: works } = await tx.query<{ id: string; lifecycle: string }>(
      "select id, lifecycle from work where id = any($1) order by id for update",
      [[survivorId, mergedId]],
    );
    if (works.length !== 2 || works.some((w) => w.lifecycle !== "active")) {
      throw new MergeConflictError("both works must exist and be active");
    }
    if (candidateId) {
      const [a, b] = survivorId < mergedId ? [survivorId, mergedId] : [mergedId, survivorId];
      const c = await maybeOne<{ status: string }>(
        tx,
        "select status from merge_candidate where id = $1 and work_a = $2 and work_b = $3 for update",
        [candidateId, a, b],
      );
      if (!c) throw new MergeConflictError(`candidate ${candidateId} is not about these two works`);
      if (c.status !== "open") throw new MergeConflictError(`candidate ${candidateId} is ${c.status}`);
    }
    // Rights never transfer between works: a denial on the merged work would stop applying to
    // anything once its editions hang off the survivor. Refuse until a reviewer re-decides it.
    const denials = await tx.query<{ id: string }>(
      `select id from rights_decision
        where work_id = $1 and decision = 'denied' and revoked_at is null
          and (expires_at is null or expires_at > now())`,
      [mergedId],
    );
    if (denials.rows.length > 0) {
      throw new MergeConflictError(
        `work ${mergedId} has ${denials.rows.length} active rights denial(s); record them on the survivor or revoke them before merging`,
      );
    }
    const ids = async <T>(q: string): Promise<T[]> =>
      (await tx.query<{ v: T }>(q, [mergedId, survivorId])).rows.map((r) => r.v);
    const manifest: Manifest = {
      editions: await ids<string>(
        "update edition set work_id = $2, updated_at = now() where work_id = $1 returning id as v",
      ),
      // An identifier the survivor already carries stays on the merged row (it still resolves to the
      // survivor via merged_into); moving it would violate identifier_assignment_uq.
      identifiers: await ids<number>(
        `update identifier set work_id = $2 where work_id = $1
           and not exists (select 1 from identifier s where s.work_id = $2
                             and s.type = identifier.type and s.value = identifier.value)
         returning id::int as v`,
      ),
      sourceRecords: await ids<string>(
        "update source_record set work_id = $2 where work_id = $1 returning id as v",
      ),
      artifacts: await ids<string>("update artifact set work_id = $2 where work_id = $1 returning id as v"),
      workAgents: (
        await tx.query<{ agent_id: string; role: string }>(
          `update work_agent set work_id = $2 where work_id = $1
             and not exists (select 1 from work_agent s where s.work_id = $2
                               and s.agent_id = work_agent.agent_id and s.role = work_agent.role)
           returning agent_id, role`,
          [mergedId, survivorId],
        )
      ).rows,
      workDomains: (
        await tx.query<{ domain_code: string }>(
          `update work_domain set work_id = $2 where work_id = $1
             and not exists (select 1 from work_domain s where s.work_id = $2 and s.domain_code = work_domain.domain_code)
           returning domain_code`,
          [mergedId, survivorId],
        )
      ).rows.map((r) => r.domain_code),
      candidateId: candidateId ?? null,
    };
    await tx.query(
      "update work set lifecycle = 'merged', merged_into = $2, updated_at = now() where id = $1",
      [mergedId, survivorId],
    );
    const { rows } = await tx.query<{ id: string }>(
      `insert into work_merge(survivor_id, merged_id, rationale, manifest, merged_by)
       values ($1, $2, $3, $4, $5) returning id`,
      [survivorId, mergedId, rationale, JSON.stringify(manifest), by],
    );
    const mergeId = rows[0]?.id;
    if (!mergeId) throw new Error("merge insert returned no id");
    if (candidateId) {
      await tx.query(
        "update merge_candidate set status = 'accepted', reviewed_by = $2, reviewed_at = now() where id = $1",
        [candidateId, by],
      );
    }
    await recordAudit(tx, {
      actor,
      action: "identity.merge",
      objectKind: "work",
      objectId: mergedId,
      after: { survivorId, manifest },
      details: { mergeId, survivorId, rationale },
    });
    await publish(tx, "work.changed", "work", survivorId, { change: "merged", mergedId, mergeId });
    return mergeId;
  });
}

export async function splitMerge(db: Sql, actor: Actor, mergeId: string, rationale: string): Promise<void> {
  authorize(actor, "identity.split");
  const by = actorPrincipalId(actor);
  if (!by) throw new Error("splits require a named reviewer");
  if (rationale.trim().length === 0) throw new Error("split rationale is required");
  await db.transaction(async (tx) => {
    const m = await maybeOne<{
      survivor_id: string;
      merged_id: string;
      manifest: Manifest;
      reversed_at: string | null;
    }>(tx, "select survivor_id, merged_id, manifest, reversed_at from work_merge where id = $1 for update", [
      mergeId,
    ]);
    if (!m) throw new MergeConflictError(`unknown merge ${mergeId}`);
    if (m.reversed_at) throw new MergeConflictError(`merge ${mergeId} was already reversed`);
    const survivor = await maybeOne<{ lifecycle: string }>(
      tx,
      "select lifecycle from work where id = $1 for update",
      [m.survivor_id],
    );
    if (survivor?.lifecycle !== "active") {
      throw new MergeConflictError("survivor is no longer active; reverse its later merge first");
    }
    // LIFO: a later merge into the same survivor may depend on rows this one moved (e.g. a shared
    // author it left in place because this merge had already put one there).
    const later = await tx.query<{ id: string }>(
      `select l.id from work_merge l join work_merge m on m.id = $1
        where l.survivor_id = m.survivor_id and l.id <> m.id and l.reversed_at is null
          and l.seq > m.seq`,
      [mergeId],
    );
    if (later.rows.length > 0) {
      throw new MergeConflictError(
        `reverse later merge(s) into this survivor first: ${later.rows.map((r) => r.id).join(", ")}`,
      );
    }
    const back = m.merged_id;
    const mf = m.manifest;
    await tx.query("update edition set work_id = $1, updated_at = now() where id = any($2)", [
      back,
      mf.editions,
    ]);
    await tx.query("update identifier set work_id = $1 where id = any($2)", [back, mf.identifiers]);
    await tx.query("update source_record set work_id = $1 where id = any($2)", [back, mf.sourceRecords]);
    await tx.query("update artifact set work_id = $1 where id = any($2)", [back, mf.artifacts]);
    for (const wa of mf.workAgents) {
      await tx.query(
        "update work_agent set work_id = $1 where work_id = $2 and agent_id = $3 and role = $4",
        [back, m.survivor_id, wa.agent_id, wa.role],
      );
    }
    await tx.query("update work_domain set work_id = $1 where work_id = $2 and domain_code = any($3)", [
      back,
      m.survivor_id,
      mf.workDomains,
    ]);
    await tx.query(
      "update work set lifecycle = 'active', merged_into = null, updated_at = now() where id = $1",
      [back],
    );
    await tx.query("update work_merge set reversed_by = $2, reversed_at = now() where id = $1", [
      mergeId,
      by,
    ]);
    if (mf.candidateId) {
      await tx.query(
        "update merge_candidate set status = 'open', reviewed_by = null, reviewed_at = null where id = $1",
        [mf.candidateId],
      );
    }
    await recordAudit(tx, {
      actor,
      action: "identity.split",
      objectKind: "work",
      objectId: back,
      details: { mergeId, survivorId: m.survivor_id, rationale },
    });
    await publish(tx, "work.changed", "work", back, { change: "split", mergeId, survivorId: m.survivor_id });
  });
}
