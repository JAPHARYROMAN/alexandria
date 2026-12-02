// Work page: the Knowledge Passport subset (AX-024.02, Doc VI work page). Everything shown comes from
// GET /api/v1/works/{id}; a field the catalogue does not have is shown as missing, with the reason.
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { ApiResult, PassportDate, WorkPassport } from "../../../lib/api.ts";
import {
  failureFromHeader,
  work as fetchWork,
  isMissingWork,
  WORK_FAILURE_HEADER,
} from "../../../lib/api.ts";
import { ACCESS_LABEL, dateTime, languageName, sentence, yearRange } from "../../../lib/format.ts";
import { ErrorState, FieldValue } from "../../ui.tsx";

export const dynamic = "force-dynamic";

/**
 * One API request per page view, shared by the metadata and the page. When the proxy already saw the
 * API fail for this work it hands the failure over, and the page shows it without asking again.
 */
const work = cache(
  async (id: string): Promise<ApiResult<{ work: WorkPassport }>> =>
    failureFromHeader((await headers()).get(WORK_FAILURE_HEADER)) ?? fetchWork(id),
);

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await work((await params).id);
  if (found.kind === "ok") return { title: found.body.work.title };
  // A failure is not the work: keep it out of search engines' records of this address.
  return { title: "Work", robots: { index: false } };
}

const RIGHTS_ACTION: Record<string, string> = {
  discover: "Be found in search",
  index_metadata: "Index its description",
  acquire: "Acquire a copy",
  preserve: "Preserve a copy",
  redistribute: "Share copies",
  transform: "Make derived versions",
};

const RIGHTS_BASIS: Record<string, string> = {
  granted: "A recorded rights decision allows it",
  denied: "A recorded rights decision forbids it",
  source_policy: "Allowed by the source's terms for descriptions",
  unknown_rights: "Not allowed: the rights have not been determined",
};

const ASSIGNED_BY: Record<string, string> = {
  source: "from the source",
  reviewer: "by a reviewer",
  machine: "by an automatic classifier",
};

function dateText(d: PassportDate): string {
  const years = yearRange(d.earliest_year, d.latest_year);
  const stated = years && d.text && d.text !== years ? ` (the source says "${d.text}")` : "";
  return `${d.circa ? "About " : ""}${years ?? d.text ?? ""}${stated}`;
}

function About({ w }: { w: WorkPassport }) {
  return (
    <section aria-labelledby="about-heading">
      <h2 id="about-heading">About this work</h2>
      <dl className="fields">
        <dt>Original title</dt>
        <dd>
          <FieldValue field={w.original_title} render={(t) => t} />
        </dd>
        <dt>Creators</dt>
        <dd>
          <FieldValue
            field={w.creators}
            render={(cs) => cs.map((c) => `${c.name} (${c.role.replaceAll("_", " ")})`).join("; ")}
          />
        </dd>
        <dt>Created</dt>
        <dd>
          <FieldValue field={w.created} render={dateText} />
        </dd>
        <dt>Form</dt>
        <dd>
          <FieldValue field={w.form} render={sentence} />
        </dd>
        <dt>Original language</dt>
        <dd>
          <FieldValue field={w.original_language} render={languageName} />
        </dd>
        <dt>Languages of editions</dt>
        <dd>
          <FieldValue field={w.languages} render={(ls) => ls.map(languageName).join(", ")} />
        </dd>
        <dt>Knowledge domains</dt>
        <dd>
          <FieldValue
            field={w.domains}
            render={(ds) => (
              <ul className="plain">
                {ds.map((d) => (
                  <li key={d.code}>
                    {d.code} {d.label}{" "}
                    <span className="hint">({ASSIGNED_BY[d.assigned_by] ?? d.assigned_by})</span>
                  </li>
                ))}
              </ul>
            )}
          />
        </dd>
        <dt>Access</dt>
        <dd>
          <span className="label">{ACCESS_LABEL[w.access_status.value] ?? w.access_status.value}</span>{" "}
          {w.access_status.note}
        </dd>
      </dl>
    </section>
  );
}

function Editions({ w }: { w: WorkPassport }) {
  return (
    <section aria-labelledby="editions-heading">
      <h2 id="editions-heading">Editions</h2>
      {w.editions.length === 0 ? (
        <p className="missing">No editions are recorded for this work.</p>
      ) : (
        <ol className="editions">
          {w.editions.map((e, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: editions carry no id and the list is rendered once on the server, never reordered
            <li key={`${e.title} ${i}`} className="result">
              <h3>{e.title}</h3>
              <dl className="fields">
                <dt>Published</dt>
                <dd>
                  <FieldValue field={e.published} render={dateText} />
                </dd>
                <dt>Publisher</dt>
                <dd>
                  <FieldValue field={e.publisher} render={(p) => p} />
                </dd>
                <dt>Language</dt>
                <dd>
                  <FieldValue field={e.language} render={languageName} />
                </dd>
                <dt>Edition</dt>
                <dd>
                  <FieldValue field={e.edition_statement} render={(s) => s} />
                </dd>
                <dt>Relation to the original</dt>
                <dd>{sentence(e.relation_to_original)}</dd>
                <dt>Translated from</dt>
                <dd>
                  <FieldValue field={e.translated_from} render={languageName} />
                </dd>
                {e.contributors.length > 0 ? (
                  <>
                    <dt>Contributors</dt>
                    <dd>
                      {e.contributors.map((c) => `${c.name} (${c.role.replaceAll("_", " ")})`).join("; ")}
                    </dd>
                  </>
                ) : null}
                {e.identifiers.length > 0 ? (
                  <>
                    <dt>Identifiers</dt>
                    <dd>{e.identifiers.map((x) => `${x.type.toUpperCase()} ${x.value}`).join(", ")}</dd>
                  </>
                ) : null}
              </dl>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Sources({ w }: { w: WorkPassport }) {
  return (
    <section aria-labelledby="sources-heading">
      <h2 id="sources-heading">Sources and provenance</h2>
      {w.sources_withheld ? (
        <p className="missing">
          {w.sources.length === 0
            ? "This work's source records are"
            : "Some of this work's source records are"}{" "}
          not shown, because their rights or this library's policies do not permit it.
        </p>
      ) : null}
      {w.sources.length === 0 ? (
        w.sources_withheld ? null : (
          <p className="missing">
            This work was entered in this library directly; no outside source is recorded.
          </p>
        )
      ) : (
        <div className="table-scroll">
          <table>
            <caption className="hint">
              Where each record came from, when it was retrieved, and the fingerprint (SHA-256) of what was
              received.
            </caption>
            <thead>
              <tr>
                <th scope="col">Record</th>
                <th scope="col">Kind</th>
                <th scope="col">Retrieved</th>
                <th scope="col">SHA-256 of the record</th>
                <th scope="col">Connector</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {w.sources.map((s) => (
                <tr key={`${s.source_id} ${s.external_id}`}>
                  <td>
                    {s.url ? (
                      <a href={s.url}>
                        {s.source_name} {s.external_id}
                      </a>
                    ) : (
                      `${s.source_name} ${s.external_id}`
                    )}
                  </td>
                  <td>{sentence(s.record_kind)}</td>
                  <td>{dateTime(s.retrieved_at)}</td>
                  <td className="hash">{s.record_sha256}</td>
                  <td>{s.connector_version}</td>
                  <td>{sentence(s.state)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Rights({ w }: { w: WorkPassport }) {
  return (
    <section aria-labelledby="rights-heading">
      <h2 id="rights-heading">Rights</h2>
      <p className="hint">What this library may do with the work, as its rights records stand now.</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Allowed</th>
              <th scope="col">Basis</th>
            </tr>
          </thead>
          <tbody>
            {w.rights.map((r) => (
              <tr key={r.action}>
                <td>{RIGHTS_ACTION[r.action] ?? r.action}</td>
                <td>{r.allowed ? "Yes" : "No"}</td>
                <td>{RIGHTS_BASIS[r.basis] ?? r.basis}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Record({ w }: { w: WorkPassport }) {
  return (
    <section aria-labelledby="record-heading">
      <h2 id="record-heading">Assessments and links</h2>
      <dl className="fields">
        <dt>Identifiers</dt>
        <dd>
          {w.identifiers.length > 0 ? (
            w.identifiers.map((x) => `${x.type.toUpperCase()} ${x.value}`).join(", ")
          ) : (
            <span className="missing">None recorded for the work itself.</span>
          )}
        </dd>
        <dt>Assessments</dt>
        <dd>
          <FieldValue
            field={w.assessments}
            render={(as) => (
              <ul className="plain">
                {as.map((a) => (
                  <li key={`${a.dimension} ${a.assessed_at}`}>
                    {sentence(a.dimension)}: {a.value}. {a.rationale}{" "}
                    <span className="hint">
                      ({a.assessor_kind}, {dateTime(a.assessed_at)})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          />
        </dd>
        <dt>Preservation priority</dt>
        <dd>
          <FieldValue
            field={w.preservation_priority}
            render={(p) => `${sentence(p.value)}. ${p.rationale}`}
          />
        </dd>
        <dt>Content fingerprints</dt>
        <dd>
          <FieldValue field={w.content_hashes} render={(hs) => hs.join(", ")} />
        </dd>
        <dt>Related works</dt>
        <dd>
          <FieldValue field={w.related_works} render={(rs) => rs.join(", ")} />
        </dd>
        <dt>Citations</dt>
        <dd>
          <FieldValue field={w.citations} render={(cs) => cs.join(", ")} />
        </dd>
      </dl>
      <p className="hint">
        Passport version {w.passport_version}. Work id <code>{w.work_id}</code>.
      </p>
    </section>
  );
}

export default async function WorkPage({ params }: Props) {
  const { id } = await params;
  const found = await work(id);
  if (found.kind === "error") {
    if (found.status === 404 && found.code === "not_found" && found.movedTo)
      return (
        <section className="notice" aria-labelledby="moved-heading">
          <h1 id="moved-heading">This work has been merged</h1>
          <p>It was found to be the same work as another record, and its details now live there.</p>
          <p>
            <a className="button button-secondary" href={`/works/${encodeURIComponent(found.movedTo)}`}>
              Go to the merged record
            </a>
          </p>
        </section>
      );
    if (isMissingWork(found)) notFound();
    return (
      <ErrorState
        failure={found}
        retryHref={`/works/${encodeURIComponent(id)}`}
        what="work record"
        heading="h1"
      />
    );
  }
  const w = found.body.work;
  return (
    <article>
      <p className="hint">
        <a href="/">Back to search</a>
      </p>
      <h1 className="work-title">{w.title}</h1>
      {w.creators.status === "known" ? (
        <p className="byline">{w.creators.value.map((c) => c.name).join("; ")}</p>
      ) : null}
      <div className="passport">
        <About w={w} />
        <Editions w={w} />
        <Sources w={w} />
        <Rights w={w} />
        <Record w={w} />
      </div>
    </article>
  );
}
