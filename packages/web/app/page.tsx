// Search page (Doc VI: internal and external results, filters, source and access labels; partial
// source warning, retry, no results). Every result comes from the API; with no query nothing is shown
// but the form (AX-106.03: no counts without a working result list).
import type { Metadata } from "next";
import { cache } from "react";
import type { FederatedPage } from "../lib/api.ts";
import { search as fetchSearch, type PageParams, searchQuery } from "../lib/api.ts";
import { ACCESS_LABEL, dateTime, languageName, MATCH_LABEL, sentence, yearRange } from "../lib/format.ts";
import { ErrorState } from "./ui.tsx";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<PageParams> };

/** One API request per page view, shared by the metadata and the page. */
const search = cache((query: string) => fetchSearch(new URLSearchParams(query)));

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const query = searchQuery(await searchParams);
  const q = query.get("q");
  if (!q) return { title: "Search" };
  // A failed search is not a page of results: keep it out of search engines' records.
  const failed = (await search(query.toString())).kind === "error";
  return { title: `Search: ${q}`, ...(failed ? { robots: { index: false } } : {}) };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function SearchForm({ params }: { params: PageParams }) {
  const filtered = ["language", "published_from", "published_to", "access_status"].some((k) =>
    first(params[k]),
  );
  return (
    <search>
      <form className="search-form" action="/" method="get">
        <label htmlFor="q">Search the catalogue</label>
        <div className="search-row">
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={first(params.q)}
            required
            maxLength={300}
            aria-describedby="q-hint"
          />
          <button type="submit">Search</button>
        </div>
        <p id="q-hint" className="hint">
          A title, an author, or an identifier such as an ISBN or an Open Library id.
        </p>
        <details className="filters" open={filtered}>
          <summary>Filters</summary>
          <div className="filter-grid">
            <label>
              Language code
              <input
                name="language"
                type="text"
                defaultValue={first(params.language)}
                placeholder="e.g. lat"
              />
            </label>
            <label>
              Published from (year)
              <input name="published_from" type="number" defaultValue={first(params.published_from)} />
            </label>
            <label>
              Published to (year)
              <input name="published_to" type="number" defaultValue={first(params.published_to)} />
            </label>
            <label>
              Access
              <select name="access_status" defaultValue={first(params.access_status)}>
                <option value="">Any</option>
                <option value="metadata_only">{ACCESS_LABEL.metadata_only}</option>
                <option value="unknown">{ACCESS_LABEL.unknown}</option>
              </select>
            </label>
          </div>
        </details>
      </form>
    </search>
  );
}

function Coverage({ page, again }: { page: FederatedPage; again: string }) {
  // A source that answered too late (D-10) or could not be asked for a reason that can pass (an
  // outage, M03-T07) may answer if asked again; the API says which (retryable). One refused by policy
  // or the daily budget, or that cannot take the query, would not (M03-end review B-L1).
  const retry = page.coverage.filter((c) => c.retryable);
  // An explanation already carries what each source said; otherwise list it when coverage is partial.
  const list = !page.explanation && page.partial_coverage;
  if (!list && retry.length === 0) return null;
  return (
    <div className="notice notice-quiet" role="status">
      {list ? (
        <ul>
          {page.coverage
            .filter((c) => !["queried", "cached", "not_needed"].includes(c.status))
            .map((c) => (
              <li key={c.source_id}>{c.message}</li>
            ))}
        </ul>
      ) : null}
      {retry.length > 0 ? (
        <p>
          <a className="button button-secondary" href={again}>
            Check {retry.map((c) => c.source_name).join(" and ")} again
          </a>
        </p>
      ) : null}
    </div>
  );
}

type ResultSource = FederatedPage["results"][number]["sources"][number];

/** The work-level source records; when a work has none, every record is shown. */
function workRecords(sources: ResultSource[]): ResultSource[] {
  const works = sources.filter((s) => s.record_kind === "work");
  return works.length > 0 ? works : sources;
}

/** Edition records are counted here and listed on the work page (its provenance table). */
function EditionRecords({ sources, workId }: { sources: ResultSource[]; workId: string }) {
  if (!sources.some((s) => s.record_kind === "work")) return null;
  const n = sources.filter((s) => s.record_kind !== "work").length;
  if (n === 0) return null;
  return (
    <>
      {", "}
      <a href={`/works/${workId}#sources-heading`}>
        {n} edition {n === 1 ? "record" : "records"}
      </a>
    </>
  );
}

function Results({ page, query }: { page: FederatedPage; query: URLSearchParams }) {
  const again = `/?${query}`;
  const next = new URLSearchParams(query);
  if (page.next_cursor) next.set("cursor", page.next_cursor);
  const firstPage = new URLSearchParams(query);
  firstPage.delete("cursor");
  return (
    <>
      {page.explanation ? (
        <div className="notice" role="status">
          <p>{page.explanation.message}</p>
          {page.explanation.code === "filtered_out" ? (
            <p>
              <a href={`/?${new URLSearchParams({ q: query.get("q") ?? "" })}`}>Search without the filters</a>
            </p>
          ) : null}
        </div>
      ) : null}
      <Coverage page={page} again={again} />
      {page.results.length > 0 ? (
        <section aria-labelledby="results-heading">
          <h2 id="results-heading">In this library</h2>
          <p className="result-count">
            {page.total_matches} {page.total_matches === 1 ? "work matches" : "works match"}
            {query.has("cursor") ? " (continued)" : ""}.
          </p>
          <ol className="results">
            {page.results.map((r) => {
              const years = yearRange(r.published.earliest_year, r.published.latest_year);
              return (
                <li key={r.work_id} className="result">
                  <h3>
                    <a href={`/works/${r.work_id}`}>{r.title}</a>
                  </h3>
                  {r.creators.length > 0 ? <p>{r.creators.map((c) => c.name).join("; ")}</p> : null}
                  <p className="meta">
                    {years ? <span>Published {years}</span> : <span>Date unknown</span>}
                    {r.languages.length > 0 ? <span>{r.languages.map(languageName).join(", ")}</span> : null}
                    {r.form !== "unknown" ? <span>{sentence(r.form)}</span> : null}
                    <span className="label">{ACCESS_LABEL[r.access_status] ?? r.access_status}</span>
                    {r.match.kind !== "text" ? (
                      <span className="label label-accent">{MATCH_LABEL[r.match.kind]}</span>
                    ) : null}
                  </p>
                  {r.sources.length > 0 ? (
                    <p className="meta">
                      <span>
                        Source:{" "}
                        {workRecords(r.sources).map((s, i) => (
                          <span key={`${s.source_id} ${s.external_id}`}>
                            {i > 0 ? ", " : ""}
                            {s.url ? (
                              <a href={s.url}>
                                {s.source_name} {s.external_id}
                              </a>
                            ) : (
                              `${s.source_name} ${s.external_id}`
                            )}
                          </span>
                        ))}
                        <EditionRecords sources={r.sources} workId={r.work_id} />
                      </span>
                    </p>
                  ) : r.sources_withheld ? (
                    <p className="meta">
                      <span>
                        Source records not shown: their rights or this library's policies do not permit it
                      </span>
                    </p>
                  ) : (
                    <p className="meta">
                      <span>Entered in this library directly</span>
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          <nav className="pager" aria-label="More results">
            {page.next_cursor ? (
              <a className="button button-secondary" href={`/?${next}`}>
                Next results
              </a>
            ) : null}{" "}
            {query.has("cursor") ? <a href={`/?${firstPage}`}>Back to the first results</a> : null}
          </nav>
        </section>
      ) : null}
      {page.external_results.length > 0 ? (
        <section className="external" aria-labelledby="external-heading">
          <h2 id="external-heading">Found at other sources</h2>
          <p className="hint">These records are held by other sources, not by this library.</p>
          <ol className="results">
            {page.external_results.map((x) => (
              <li key={`${x.source_id} ${x.external_id}`} className="result">
                <h3>
                  <a href={x.url}>
                    {x.title}
                    {x.subtitle ? `: ${x.subtitle}` : ""}
                  </a>
                </h3>
                <p className="meta">
                  <span className="label label-accent">Not held by this library</span>
                  <span>{x.record_kind === "edition" ? "Edition" : "Work"} record</span>
                  {x.published.text ? <span>Published {x.published.text}</span> : null}
                  {x.languages.length > 0 ? <span>{x.languages.map(languageName).join(", ")}</span> : null}
                  {x.publishers.length > 0 ? <span>{x.publishers.join("; ")}</span> : null}
                </p>
                <p className="meta">
                  <span>
                    At {x.source_name} ({x.external_id}), retrieved {dateTime(x.retrieved_at)}
                    {x.from_cache ? " by an earlier lookup" : ""}
                  </span>
                </p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}

export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams;
  const query = searchQuery(params);
  if (!query.get("q"))
    return (
      <>
        <h1>Search</h1>
        <SearchForm params={params} />
        <p className="hint">
          Enter a title, an author or an identifier to search this library&rsquo;s catalogue. An identifier
          the catalogue does not hold may also be looked up at Open Library; each search says which sources it
          asked.
        </p>
      </>
    );
  const result = await search(query.toString());
  return (
    <>
      <h1>Search</h1>
      <SearchForm params={params} />
      {result.kind === "error" ? (
        <ErrorState
          failure={result}
          retryHref={
            result.status !== 400
              ? `/?${query}`
              : result.field === "q"
                ? "/" // the query itself was refused: repeating it would only be refused again
                : `/?${new URLSearchParams({ q: query.get("q") ?? "" })}`
          }
          what="search"
        />
      ) : (
        <Results page={result.body} query={query} />
      )}
    </>
  );
}
