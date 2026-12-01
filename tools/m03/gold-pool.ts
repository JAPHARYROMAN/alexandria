// M03-T03: candidate pools for judging the gold queries. For each query it lists every work of
// the working set that could be relevant, by simple rules independent of any search ranking:
//   - identifier: a work whose identifiers (or its editions') contain the query's identifier;
//   - text: a work whose title, edition titles or creators contain every content word of the
//     query, or (pool "partial") at least half of them;
//   - topic: a work the source tags with the subject the query was drawn from.
// Unlisted works are judged 0. The pool is printed for a human judge; it assigns no grades.
//   DATABASE_URL=postgres://postgres@127.0.0.1:55432/alexandria_m03_working \
//     node tools/m03/gold-pool.ts <gold.json|gold.yaml> [query id ...]
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { openFromEnv } from "../../packages/core/src/platform/db.ts";

interface Query {
  id: string;
  category: string;
  query: string;
  subject?: string;
}

const STOP = new Set(
  "the and for with from into des der die das und von zur zum les des une sur dans par pour del los las por con the of in on a an la le de du et e o di da em do".split(
    " ",
  ),
);
const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’']/g, "");
const words = (s: string) =>
  fold(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOP.has(w));

const [file, ...only] = process.argv.slice(2);
if (!file) {
  console.error("usage: node tools/m03/gold-pool.ts <gold file> [query id ...]");
  process.exit(2);
}
const gold = parse(readFileSync(file, "utf8")) as { queries: Query[] };
const db = await openFromEnv();
try {
  const { rows: works } = await db.query<{
    olid: string;
    title: string;
    creators: string;
    edition_titles: string;
    identifiers: string[];
    subjects: string[];
  }>(
    `select (select value from identifier where work_id = w.id and type = 'olid_work' order by value limit 1) as olid,
            w.title,
            coalesce((select string_agg(a.display_name, '; ' order by wa.ordinal) from work_agent wa
                        join agent a on a.id = wa.agent_id where wa.work_id = w.id), '') as creators,
            coalesce((select string_agg(distinct e.title, ' | ') from edition e where e.work_id = w.id), '') as edition_titles,
            array(select i.value from identifier i where i.work_id = w.id
                  union select i.value from identifier i join edition e on e.id = i.edition_id where e.work_id = w.id) as identifiers,
            array(select distinct s from source_record sr, jsonb_array_elements_text(sr.raw_payload->'subjects') s
                   where sr.work_id = w.id and sr.record_kind = 'work') as subjects
       from work w where w.lifecycle = 'active'`,
  );
  const prepared = works.map((w) => ({
    ...w,
    text: new Set(words(`${w.title} ${w.edition_titles} ${w.creators}`)),
    ids: new Set(w.identifiers.map((x) => x.toUpperCase())),
    subj: new Set(w.subjects.map((s) => fold(s))),
  }));
  for (const q of gold.queries) {
    if (only.length > 0 && !only.includes(q.id)) continue;
    const token = q.query.replace(/^isbn\s*:?\s*/i, "").toUpperCase();
    const qw = [...new Set(words(q.query))];
    const out: string[] = [];
    for (const w of prepared) {
      const basis: string[] = [];
      if (w.ids.has(token)) basis.push("identifier");
      const hits = qw.filter((x) => w.text.has(x)).length;
      if (qw.length > 0 && hits === qw.length) basis.push("all-words");
      else if (qw.length > 1 && hits * 2 >= qw.length) basis.push(`partial ${hits}/${qw.length}`);
      if (q.subject && w.subj.has(fold(q.subject))) basis.push("subject");
      if (basis.length > 0)
        out.push(`  ${w.olid} [${basis.join(", ")}] ${w.title} — ${w.creators.slice(0, 80)}`);
    }
    out.sort();
    console.log(`${q.id} ${q.category} "${q.query}": ${out.length} candidates`);
    for (const l of out) console.log(l);
  }
} finally {
  await db.close();
}
