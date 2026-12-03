// Contribute (M04-T06): files (text, HTML or EPUB, several at once, up to 64 MiB each) or pasted text,
// with where it comes from, the rights claim and consent, which come first: nothing is stored
// without them. Each file becomes its own contribution with the same provenance and rights claim.
import type { Metadata } from "next";
import { MAX_FILES, RIGHTS_LABEL, shapes, staffApi } from "../../../lib/staff.ts";
import { Outcome, type PageParams, requireStaff, StaffUnavailable } from "../staff-ui.tsx";

export const metadata: Metadata = { title: "Contribute" };

export default async function Contribute({ searchParams }: { searchParams: Promise<PageParams> }) {
  const params = await searchParams;
  const s = await requireStaff();
  const consent =
    s.kind === "ok" ? await staffApi(s.token, "GET", "/api/v1/contributions/consent", shapes.consent) : s;
  if (consent.kind === "error")
    return (
      <>
        <h1>Contribute a text</h1>
        <StaffUnavailable failure={consent} retryHref="/staff/contribute" />
      </>
    );
  return (
    <>
      <h1>Contribute a text</h1>
      <Outcome params={params} />
      <p>
        Nothing is published from here: a contribution is published only after another reviewer has reviewed
        its rights.
      </p>
      <form className="staff-form" method="post" action="/staff/contributions" encType="multipart/form-data">
        <fieldset>
          <legend>Content</legend>
          <label htmlFor="files">Files</label>
          <input
            id="files"
            name="files"
            type="file"
            multiple
            accept=".txt,.text,.html,.htm,.xhtml,.epub,text/plain,text/html,application/xhtml+xml,application/epub+zip"
            aria-describedby="files-hint"
          />
          <p id="files-hint" className="hint">
            Plain text, HTML or EPUB; up to {MAX_FILES} files, each at most 64 MiB. Each file becomes its own
            contribution.
          </p>
          <label htmlFor="text">Or paste text</label>
          <textarea id="text" name="text" rows={8} aria-describedby="text-hint" />
          <p id="text-hint" className="hint">
            Pasted text is kept as plain text, exactly as pasted.
          </p>
        </fieldset>
        <fieldset>
          <legend>Where it comes from</legend>
          <label htmlFor="origin">Source</label>
          <input
            id="origin"
            name="origin"
            type="text"
            required
            maxLength={2000}
            aria-describedby="origin-hint"
          />
          <p id="origin-hint" className="hint">
            The book, archive, website or person this copy comes from.
          </p>
          <label htmlFor="obtained">How it was obtained</label>
          <input
            id="obtained"
            name="obtained"
            type="text"
            required
            maxLength={2000}
            aria-describedby="obtained-hint"
          />
          <p id="obtained-hint" className="hint">
            For example: typed from the 1850 printing; exported from our own files; sent by the author.
          </p>
        </fieldset>
        <fieldset>
          <legend>Rights claim</legend>
          <label htmlFor="basis">Basis</label>
          <select id="basis" name="basis" required defaultValue="">
            <option value="" disabled>
              Choose…
            </option>
            {Object.entries(RIGHTS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <label htmlFor="statement">Why</label>
          <textarea
            id="statement"
            name="statement"
            rows={3}
            required
            maxLength={4000}
            aria-describedby="statement-hint"
          />
          <p id="statement-hint" className="hint">
            What supports the claim: the author's death date, the licence and where it is stated, the
            permission received. The reviewer checks it.
          </p>
          <label htmlFor="licence">Licence (for an open licence)</label>
          <input id="licence" name="licence" type="text" maxLength={200} placeholder="e.g. CC-BY-4.0" />
        </fieldset>
        <fieldset>
          <legend>Description (can be corrected later)</legend>
          <label htmlFor="title">Title</label>
          <input id="title" name="title" type="text" maxLength={1000} aria-describedby="title-hint" />
          <p id="title-hint" className="hint">
            Used when one item is contributed; otherwise the title found in each file is offered later.
          </p>
          <label htmlFor="creators">Authors or other creators, one per line</label>
          <textarea id="creators" name="creators" rows={2} />
          <label htmlFor="language">Language code</label>
          <input id="language" name="language" type="text" maxLength={35} placeholder="e.g. en, fr, la" />
        </fieldset>
        <fieldset>
          <legend>Consent</legend>
          <div className="consent-text">
            {consent.body.consent.text.split("\n").map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p className="hint">Statement {consent.body.consent.version}</p>
          </div>
          <label className="check">
            <input type="checkbox" name="consent_store" required /> I agree that the library keeps the
            original unchanged.
          </label>
          <label className="check">
            <input type="checkbox" name="consent_process" required /> I agree that the library processes it to
            make a readable text.
          </label>
          <label className="check">
            <input type="checkbox" name="consent_publish" /> I agree to publication after another reviewer's
            rights review (without this, it is kept but never published).
          </label>
        </fieldset>
        <p>
          <button type="submit">Upload</button>
        </p>
      </form>
    </>
  );
}
