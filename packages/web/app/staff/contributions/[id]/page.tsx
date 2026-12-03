// One contribution (M04-T06): its progress in words, what the parser suggests, the metadata and its
// recorded corrections, the content versions, possible duplicates, and the next step: submit, retry,
// or (for another reviewer) the rights review. The uploader is told why they cannot review it.
import type { Metadata } from "next";
import {
  type ContributionView,
  RIGHTS_LABEL,
  STATUS_LABEL,
  shapes,
  staffApi,
} from "../../../../lib/staff.ts";
import { Outcome, type PageParams, requireStaff, StaffUnavailable, size, when } from "../../staff-ui.tsx";

export const metadata: Metadata = { title: "Contribution" };

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  creators: "Creators",
  language: "Language",
  date: "Date",
  edition_statement: "Edition",
  publisher: "Publisher",
  notes: "Notes",
  work: "Work",
};

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "(none)";
  if (Array.isArray(v)) return v.length ? v.join("; ") : "(none)";
  if (typeof v === "object") {
    const w = v as { kind?: string; id?: string };
    return w.kind === "existing" ? `existing work ${w.id}` : "a new work";
  }
  return String(v);
}

const PENDING = new Set(["extraction_pending", "extraction_not_requested"]);

function Progress({ c, href }: { c: ContributionView; href: string }) {
  const bad = c.progress.state === "quarantined" || c.progress.state === "extraction_failed";
  return (
    <div className={bad ? "notice notice-error" : "notice"} role="status">
      <p>
        <strong>{STATUS_LABEL[c.status] ?? c.status}.</strong> {c.progress.message}
      </p>
      {PENDING.has(c.progress.state) ? (
        <p>
          <a href={href}>Check again</a>
        </p>
      ) : null}
    </div>
  );
}

/** Why a draft cannot be submitted yet, in the order it has to be put right. */
function whyNotSubmitted(c: ContributionView): string {
  if (!c.consent.publish)
    return "The contributor did not consent to publication, so this contribution is kept but cannot be submitted.";
  if (c.progress.state === "quarantined")
    return "This version is quarantined and cannot be submitted; upload a new version.";
  if (c.progress.state === "extraction_failed")
    return "Text extraction failed; retry it or upload a new version before submitting.";
  if (c.progress.state !== "ready" && c.progress.state !== "rejected")
    return "It can be submitted once its text has been extracted.";
  return "Give a title before submitting.";
}

function Hidden({ c, action }: { c: ContributionView; action: string }) {
  return (
    <>
      <input type="hidden" name="do" value={action} />
      <input type="hidden" name="expected_revision" value={c.metadata_revision} />
      <input type="hidden" name="version" value={c.current_version} />
    </>
  );
}

function NextStep({ c, action }: { c: ContributionView; action: string }) {
  return (
    <section aria-labelledby="next-step">
      <h2 id="next-step">Next step</h2>
      {c.status === "published" ? (
        <p>
          Published.{" "}
          {c.work_id ? <a href={`/works/${encodeURIComponent(c.work_id)}`}>See the public record</a> : null}
        </p>
      ) : null}
      {c.allowed.submit ? (
        <form method="post" action={action}>
          <Hidden c={c} action="submit" />
          <p>Check the description below, then send it to another reviewer for the rights review.</p>
          <button type="submit">Submit for rights review</button>
        </form>
      ) : null}
      {(c.status === "draft" || c.status === "rejected") && !c.allowed.submit ? (
        <p>{whyNotSubmitted(c)}</p>
      ) : null}
      {c.allowed.retry ? (
        <form method="post" action={action}>
          <Hidden c={c} action="retry" />
          <button type="submit" className="button-secondary">
            Retry extraction
          </button>
        </form>
      ) : null}
      {c.allowed.self_review_blocked ? (
        <p className="notice notice-quiet">
          You uploaded this contribution, so another reviewer must review its rights. You can still correct
          it, which returns it to draft.
        </p>
      ) : null}
      {c.status === "submitted" && !c.allowed.review && !c.allowed.self_review_blocked ? (
        <p>Waiting for a reviewer.</p>
      ) : null}
      {c.allowed.review ? (
        <form className="staff-form review-form" method="post" action={action}>
          <Hidden c={c} action="review" />
          <input type="hidden" name="metadata_revision" value={c.metadata_revision} />
          <h3>Rights review</h3>
          <p>
            You are reviewing version {c.current_version} with description revision {c.metadata_revision}, as
            shown on this page. Uploaded by {c.uploader.name}.
          </p>
          <fieldset>
            <legend>Decision</legend>
            <label className="check">
              <input type="radio" name="decision" value="approved" required /> Approve and publish
            </label>
            <label className="check">
              <input type="radio" name="decision" value="rejected" /> Request changes
            </label>
          </fieldset>
          <fieldset>
            <legend>What may be published (if approved)</legend>
            <label className="check">
              <input type="radio" name="scope" value="full" defaultChecked /> The record and the text
            </label>
            <label className="check">
              <input type="radio" name="scope" value="metadata_only" /> The record only (the text is kept, not
              published)
            </label>
          </fieldset>
          <label htmlFor="review-basis">Basis of your decision, or the changes needed</label>
          <textarea id="review-basis" name="basis" rows={3} required maxLength={4000} />
          <label htmlFor="review-licence">Licence</label>
          <input
            id="review-licence"
            name="licence"
            type="text"
            maxLength={200}
            defaultValue={c.rights_claim.licence ?? ""}
          />
          <label htmlFor="review-attribution">Attribution to show</label>
          <input id="review-attribution" name="attribution" type="text" maxLength={1000} />
          <p>
            <button type="submit">Record the review</button>
          </p>
        </form>
      ) : null}
    </section>
  );
}

function Description({ c, action }: { c: ContributionView; action: string }) {
  const m = c.metadata;
  const s = c.suggestions;
  const offer =
    s && ((s.title && s.title !== m.title) || (s.language && s.language !== m.language)) && c.allowed.edit;
  return (
    <section aria-labelledby="description">
      <h2 id="description">Description</h2>
      <dl className="fields">
        {(
          [
            "title",
            "creators",
            "language",
            "date",
            "edition_statement",
            "publisher",
            "notes",
            "work",
          ] as const
        ).map((f) => (
          <div key={f}>
            <dt>{FIELD_LABEL[f]}</dt>
            <dd>{show(m[f])}</dd>
          </div>
        ))}
      </dl>
      {offer ? (
        <form className="notice" method="post" action={action}>
          <Hidden c={c} action="accept_suggestions" />
          <p>
            Found in the text: {s.title ? <>title “{s.title}”</> : null}
            {s.title && s.language ? ", " : null}
            {s.language ? <>language “{s.language}”</> : null}. Nothing is changed unless you accept it.
          </p>
          <button type="submit" className="button-secondary">
            Use what was found
          </button>
        </form>
      ) : null}
      {c.allowed.edit ? (
        <details className="filters">
          <summary>Correct the description</summary>
          <form className="staff-form" method="post" action={action}>
            <Hidden c={c} action="metadata" />
            <label htmlFor="m-title">Title</label>
            <input id="m-title" name="title" type="text" maxLength={1000} defaultValue={m.title ?? ""} />
            <label htmlFor="m-creators">Creators, one per line</label>
            <textarea id="m-creators" name="creators" rows={2} defaultValue={m.creators.join("\n")} />
            <label htmlFor="m-language">Language code</label>
            <input
              id="m-language"
              name="language"
              type="text"
              maxLength={35}
              defaultValue={m.language ?? ""}
            />
            <label htmlFor="m-date">Date</label>
            <input
              id="m-date"
              name="date"
              type="text"
              maxLength={100}
              defaultValue={m.date ?? ""}
              placeholder="e.g. 1850, c. 1230"
            />
            <label htmlFor="m-edition">Edition</label>
            <input
              id="m-edition"
              name="edition_statement"
              type="text"
              maxLength={500}
              defaultValue={m.edition_statement ?? ""}
            />
            <label htmlFor="m-publisher">Publisher</label>
            <input
              id="m-publisher"
              name="publisher"
              type="text"
              maxLength={500}
              defaultValue={m.publisher ?? ""}
            />
            <label htmlFor="m-notes">Notes</label>
            <textarea id="m-notes" name="notes" rows={2} defaultValue={m.notes ?? ""} />
            <label htmlFor="m-work">Existing work id (empty: a new work)</label>
            <input
              id="m-work"
              name="work"
              type="text"
              maxLength={36}
              defaultValue={m.work.kind === "existing" ? m.work.id : ""}
              aria-describedby="m-work-hint"
            />
            <p id="m-work-hint" className="hint">
              Link it to a work already in the catalogue only when it is an edition of that work.
            </p>
            <label htmlFor="m-reason">Why the change</label>
            <input id="m-reason" name="reason" type="text" required maxLength={1000} />
            <p className="hint">Every correction is recorded with your name and reason.</p>
            <button type="submit">Save the correction</button>
          </form>
        </details>
      ) : null}
    </section>
  );
}

export default async function ContributionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<PageParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const href = `/staff/contributions/${encodeURIComponent(id)}`;
  const action = `${href}/action`;
  const s = await requireStaff();
  const r =
    s.kind === "ok"
      ? await staffApi(s.token, "GET", `/api/v1/contributions/${encodeURIComponent(id)}`, shapes.contribution)
      : s;
  if (r.kind === "error")
    return (
      <>
        <h1>Contribution</h1>
        {r.status === 404 ? (
          <p className="notice notice-quiet">There is no contribution at this address.</p>
        ) : (
          <StaffUnavailable failure={r} retryHref={href} />
        )}
        <p>
          <a href="/staff">All contributions</a>
        </p>
      </>
    );
  const c = r.body.contribution;
  return (
    <>
      <p>
        <a href="/staff">All contributions</a>
      </p>
      <h1>{c.metadata.title ?? "Untitled contribution"}</h1>
      <Outcome params={query} />
      <Progress c={c} href={href} />
      <NextStep c={c} action={action} />
      <Description c={c} action={action} />

      {c.duplicates.length > 0 || c.similar_works.length > 0 ? (
        <section aria-labelledby="duplicates">
          <h2 id="duplicates">Possible duplicates</h2>
          <p className="hint">Shown for you to decide; nothing is linked by itself.</p>
          <ul>
            {c.duplicates.map((d) => (
              <li key={d.artifact_id}>
                The same file is already held{" "}
                {d.contribution_id ? (
                  <a href={`/staff/contributions/${encodeURIComponent(d.contribution_id)}`}>
                    in another contribution
                  </a>
                ) : d.work_id ? (
                  <a href={`/works/${encodeURIComponent(d.work_id)}`}>for a catalogued work</a>
                ) : (
                  "in the library"
                )}
                .
              </li>
            ))}
            {c.similar_works.map((w) => (
              <li key={w.id}>
                A work with a similar title: <a href={`/works/${encodeURIComponent(w.id)}`}>{w.title}</a> (id{" "}
                <code>{w.id}</code>)
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="versions">
        <h2 id="versions">Content</h2>
        {c.versions.length === 0 ? <p>No content yet.</p> : null}
        <ul className="results">
          {c.versions.map((v) => (
            <li className="result" key={v.version}>
              <h3>
                Version {v.version}
                {v.version === c.current_version ? " (current)" : ""}
              </h3>
              <p className="meta">
                {v.file_name ?? "pasted text"} · {v.media_type} · {size(v.byte_size)} · uploaded by{" "}
                {v.uploaded_by.name} {when(v.uploaded_at)}
              </p>
              <p>
                Text extraction:{" "}
                {v.processing
                  ? `${v.processing.status}${v.processing.reason ? ` (${v.processing.reason})` : ""}`
                  : "not requested"}
                {v.reason ? `. Reason for this version: ${v.reason}` : ""}
              </p>
              <p className="meta">
                SHA-256 <code className="hash">{v.sha256}</code>
              </p>
            </li>
          ))}
        </ul>
        {c.allowed.upload ? (
          <details className="filters">
            <summary>Upload a new version</summary>
            <form className="staff-form" method="post" action={action} encType="multipart/form-data">
              <Hidden c={c} action="version" />
              <label htmlFor="v-file">File</label>
              <input id="v-file" name="file" type="file" accept=".txt,.text,.html,.htm,.xhtml,.epub" />
              <label htmlFor="v-text">Or paste text</label>
              <textarea id="v-text" name="text" rows={6} />
              <label htmlFor="v-reason">Why a new version</label>
              <input id="v-reason" name="reason" type="text" maxLength={1000} />
              <p className="hint">
                Earlier versions are kept unchanged. A new version needs a new submission.
              </p>
              <button type="submit">Upload the version</button>
            </form>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="claims">
        <h2 id="claims">Provenance, rights claim and consent</h2>
        <dl className="fields">
          <div>
            <dt>Source</dt>
            <dd>{c.provenance.origin}</dd>
          </div>
          <div>
            <dt>Obtained</dt>
            <dd>{c.provenance.obtained}</dd>
          </div>
          <div>
            <dt>Rights claim</dt>
            <dd>
              {RIGHTS_LABEL[c.rights_claim.basis] ?? c.rights_claim.basis}: {c.rights_claim.statement}
              {c.rights_claim.licence ? ` (${c.rights_claim.licence})` : ""}
            </dd>
          </div>
          <div>
            <dt>Consent</dt>
            <dd>
              Keep: {c.consent.store ? "yes" : "no"}; process: {c.consent.process ? "yes" : "no"}; publish
              after review: {c.consent.publish ? "yes" : "no"}
            </dd>
          </div>
          <div>
            <dt>Uploaded by</dt>
            <dd>{c.uploader.name}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="history">
        <h2 id="history">History</h2>
        {c.reviews.length === 0 && c.edits.length === 0 ? <p>No corrections or reviews yet.</p> : null}
        <ul>
          {c.reviews.map((rv) => (
            <li key={`${rv.reviewer.id}-${rv.decided_at}`}>
              {when(rv.decided_at)}: {rv.reviewer.name}{" "}
              {rv.decision === "approved" ? "approved" : "requested changes"} (version {rv.version}, revision{" "}
              {rv.metadata_revision}
              {rv.scope ? `, ${rv.scope === "full" ? "record and text" : "record only"}` : ""}): {rv.basis}
            </li>
          ))}
          {c.edits.map((e) => (
            <li key={`${e.revision}-${e.field}`}>
              {when(e.edited_at)}: {e.edited_by.name} changed {FIELD_LABEL[e.field] ?? e.field} from{" "}
              {show(e.before)} to {show(e.after)}, because: {e.reason}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
