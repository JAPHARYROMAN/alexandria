// M03-T03: reproducible selection of gold-set TARGETS from the M03 working set.
// The query author does not choose which works are targeted: each category has a pool defined
// in SQL (ordered by Open Library id), and a seeded generator picks from it. The output lists
// what the query author needs to write each query by the category's written rule.
//   DATABASE_URL=postgres://postgres@127.0.0.1:55432/alexandria_m03_working \
//     node tools/m03/gold-select.ts > selection.json
import { openFromEnv } from "../../packages/core/src/platform/db.ts";

export const SEED = 20261201;

/** mulberry32: a small deterministic generator, so the selection is reproducible from SEED. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks n distinct items from a pool (already in a stable order). */
function pick<T>(rand: () => number, pool: T[], n: number): T[] {
  const copy = [...pool];
  const out: T[] = [];
  while (out.length < n && copy.length > 0)
    out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0] as T);
  return out;
}

// A work's Open Library id, title and creators: the stable keys the gold set is labelled with.
const WORK = `w.title, (select string_agg(a.display_name, '; ' order by wa.ordinal) from work_agent wa
                 join agent a on a.id = wa.agent_id where wa.work_id = w.id) as creators,
              (select value from identifier where work_id = w.id and type = 'olid_work' order by value limit 1) as olid`;

const POOLS: Record<string, { n: number; sql: string }> = {
  // An edition identifier carried by editions of exactly one work.
  isbn13: {
    n: 5,
    sql: `select i.value as id, e.title as edition_title, e.language, ${WORK}
            from identifier i join edition e on e.id = i.edition_id join work w on w.id = e.work_id
           where i.type = 'isbn13' and w.lifecycle = 'active'
             and (select count(distinct e2.work_id) from identifier i2 join edition e2 on e2.id = i2.edition_id
                   where i2.type = i.type and i2.value = i.value) = 1
           order by i.value`,
  },
  isbn10: {
    n: 4,
    sql: `select i.value as id, e.title as edition_title, e.language, ${WORK}
            from identifier i join edition e on e.id = i.edition_id join work w on w.id = e.work_id
           where i.type = 'isbn10' and w.lifecycle = 'active'
             and (select count(distinct e2.work_id) from identifier i2 join edition e2 on e2.id = i2.edition_id
                   where i2.type = i.type and i2.value = i.value) = 1
           order by i.value`,
  },
  olid_work: {
    n: 2,
    sql: `select ${WORK} from work w where w.lifecycle = 'active' order by 3`,
  },
  olid_edition: {
    n: 1,
    sql: `select i.value as id, e.title as edition_title, ${WORK}
            from identifier i join edition e on e.id = i.edition_id join work w on w.id = e.work_id
           where i.type = 'olid_edition' and w.lifecycle = 'active' order by i.value`,
  },
  // Works with at least one English edition.
  english_title: {
    n: 10,
    sql: `select ${WORK}, (select string_agg(distinct e.title, ' | ') from edition e where e.work_id = w.id) as edition_titles
            from work w where w.lifecycle = 'active'
             and exists (select 1 from edition e where e.work_id = w.id and e.language = 'eng')
           order by 3`,
  },
  // An edition in a language other than English (one per language first, then any).
  non_english_title: {
    n: 10,
    sql: `select e.title as edition_title, e.language, ${WORK}
            from edition e join work w on w.id = e.work_id
           where w.lifecycle = 'active' and e.language is not null and e.language not in ('eng', 'und', 'mul')
           order by e.language, 5, e.title`,
  },
  // A creator surname shared by two or more differently named work creators (the same name
  // recorded twice is one person, not an ambiguity).
  ambiguous_surname: {
    n: 4,
    // "Surname, Given" names take the part before the comma; others the last word.
    sql: `with c as (select distinct a.name_normalized, a.display_name,
                            lower(case when a.display_name like '%,%' then trim(split_part(a.display_name, ',', 1))
                                       else regexp_replace(a.display_name, '^.*\\s', '') end) as surname
                       from agent a join work_agent wa on wa.agent_id = a.id)
          select surname, string_agg(distinct display_name, '; ') as agents, count(distinct name_normalized) as n
            from c where length(surname) > 2 group by surname having count(distinct name_normalized) >= 2
           order by surname`,
  },
  // A creator of two or more works in the set.
  author_name: {
    n: 4,
    sql: `select a.display_name, count(distinct wa.work_id) as works
            from agent a join work_agent wa on wa.agent_id = a.id
           group by a.id, a.display_name having count(distinct wa.work_id) >= 2 order by a.display_name`,
  },
  // Works with the fewest editions in the set (two).
  obscure: {
    n: 6,
    sql: `select ${WORK}, (select count(*) from edition e where e.work_id = w.id) as editions
            from work w where w.lifecycle = 'active'
             and (select count(*) from edition e where e.work_id = w.id) = 2
           order by 3`,
  },
  // A subject the source tags on 3 to 10 works of the set.
  topic: {
    n: 8,
    sql: `select s as subject, count(distinct sr.work_id) as works
            from source_record sr, jsonb_array_elements_text(sr.raw_payload->'subjects') s
           where sr.record_kind = 'work'
           group by s having count(distinct sr.work_id) between 3 and 10 order by s`,
  },
  // Works first published or created before 1600.
  early: {
    n: 4,
    sql: `select ${WORK}, least(w.created_earliest, (select min(e.published_earliest) from edition e where e.work_id = w.id)) as earliest
            from work w where w.lifecycle = 'active'
             and least(w.created_earliest, (select min(e.published_earliest) from edition e where e.work_id = w.id)) < 16000101
           order by 3`,
  },
};

/**
 * Pool rows removed before drawing, each with its reason. Recorded once, after the first draw and
 * before any query was written (gold-set README).
 */
const EXCLUDED: Record<string, Record<string, string>> = {
  early: {
    OL1064699W:
      "Sartor resartus: in the pool only because an edition is dated year 19 (190101), a source data error; first published 1833-34",
  },
};

const db = await openFromEnv();
try {
  const rand = generator(SEED);
  const selection: Record<string, unknown[]> = {};
  const sizes: Record<string, number> = {};
  for (const [name, { n, sql }] of Object.entries(POOLS)) {
    const excluded = EXCLUDED[name] ?? {};
    const { rows } = await db.query<Record<string, unknown>>(sql);
    const pool = rows.filter((r) => !(String(r.olid) in excluded));
    sizes[name] = pool.length;
    selection[name] = pick(rand, pool, n);
  }
  console.log(JSON.stringify({ seed: SEED, poolSizes: sizes, excluded: EXCLUDED, selection }, null, 2));
} finally {
  await db.close();
}
