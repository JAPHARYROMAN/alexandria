# ADR-011 — Staff sign-in and contribution: command-line tokens, a contribution held apart from the catalogue, four-eyes publication enforced by the database (M04-T06)

Status: **ACCEPTED within delegated authority.** The founder decided on 2026-12-03:
- **Surface:** "API + staff web pages".
- **Four-eyes:** "Yes, a different reviewer". Publication needs a rights review by a named reviewer or admin who is not the uploader.
- **Inputs:** "Files + pasted text". Text, HTML or EPUB, several at once, up to 64 MiB each; URL fetch and bulk import are deferred.

At M04 start (2026-12-02) the founder had already ruled: staff-only uploads, and named staff with tokens issued from the command line, without sign-up, passwords or e-mail. The design within those rulings is the CEA's, listed for founder visibility in the M04 handover.

Date: 2026-12-03 · Milestone: M04 (T06) · Requirements: AX-028.01, AX-028.02, AX-028.03, AX-027.03 · Builds on: ADR-009 (artifact storage), ADR-010 (isolated parser), ADR-005 (forward-only migrations), ADR-008 (web app)

## Context
- **T06 scope:**
  - staff sign-in;
  - upload with provenance, a rights basis and consent;
  - type and size validation, duplicate detection, quarantine and isolated parsing;
  - metadata review and correction, rights review and publication;
  - clear progress and error states.
- **T06 acceptance:**
  - the original's checksum survives processing failure;
  - a metadata correction is recorded as an edit, and a content change is a new version;
  - unsafe files are quarantined;
  - publication never bypasses rights review, with a negative test for every path;
  - without a valid staff token nothing can be uploaded.
- **Starting point:** the M03 session tokens (`identity/session.ts`) are signed claims with no server-side record, so they cannot be revoked one by one. Rights are decided per object (work, edition, artifact, source record) with no inheritance. The catalogue had no state for "uploaded but not yet approved".

## Options considered
1. **Sign-in.**
   - Options: passwords; e-mail magic links; an identity provider; tokens issued from the command line.
   - Chosen: **command-line tokens**, by the founder's ruling. The design adds a server-side record to each token, so one token can be revoked, and a member can be disabled, from the next request on.
2. **Where an unapproved upload lives.**
   - Option A: create work, edition and artifact rows at once and hide them until approval. Not chosen: every catalogue read would need a filter, and a missed filter publishes.
   - Option B: a separate **contribution** that owns its artifacts until publication, with no catalogue row until a reviewer approves. **Chosen.**
3. **How four-eyes is enforced.**
   - Option A: in the application code only.
   - Option B: in the code, and again in the database by triggers. **Chosen.** A bug, a script or a direct SQL statement cannot publish without an approving review by another reviewer.
4. **Web pages.**
   - Option A: client-side JavaScript calling the API with the token held in the browser. Not chosen: the token would be readable by scripts.
   - Option B: server-rendered pages with plain HTML forms that post to route handlers. The token stays in an HttpOnly cookie, and the forms work without JavaScript. **Chosen.**

## Decision
1. **Staff tokens (v2)** (`identity/staff-auth.ts`, `identity/staff-cli.ts`, table `staff_token`).
   - A token is the HMAC-signed claim `{v: 2, sub, jti, exp}`, made with the same signing code as M03 sessions (`signClaims`, `readSignedClaims`).
   - It is accepted only when all of the following hold:
     - the signature is valid;
     - `v` is 2, so an M03 reader session (v1) is refused;
     - it has not expired;
     - a `staff_token` row with id = `jti` exists for the same principal, with the same expiry, not revoked;
     - the principal is not disabled.
   - Roles are read from the database at every request; the token carries none.
   - Lifetimes run from 1 second to 30 days (default 12 hours), and the database refuses longer.
   - The token is printed once on stdout by `staff-cli issue`. It is never stored, logged, echoed in an API answer or rendered on a page.
   - Every issue, revocation, addition and disabling of a member is audited with who did it (`--by`).
   - Commands: `add`, `issue`, `revoke`, `disable`, `list`.
   - Refusal reasons: malformed, bad_signature, expired, revoked, unknown, disabled. The API answers all of them with 401 and `WWW-Authenticate: Bearer realm="alexandria-staff"`.
2. **The contribution** (`contribution/contributions.ts`, migration 0014).
   - **Creation.** It is created only with provenance (origin, how obtained), a rights claim (public_domain, own_work, open_licence with its licence, permission, or unknown, each with a statement) and consent. Nothing is stored before them.
     - Consent to keeping and to processing is required; consent to publication is optional.
     - The consent statement is versioned (`alexandria.contribution-consent/1`), and its SHA-256 is recorded with the consent.
     - Uploader, provenance, rights claim and consent never change afterwards (trigger).
   - **Content checks.** Before anything is stored:
     - Empty files are refused. Files over 64 MiB are refused with 413.
     - Allowed types: text/plain, text/html, application/xhtml+xml and application/epub+zip. Other types are refused with 415.
     - Content with an executable or PDF signature (MZ, ELF, Mach-O, CAFEBABE, `%PDF-`, `#!`) is refused.
     - An EPUB must be a ZIP archive, and nothing else may be one.
   - **Versions.** Each accepted file is a new version (`contribution_version`); the same bytes twice are refused.
     - The original is stored through the ADR-009 path, with fixity on every read.
     - It is parsed by the ADR-010 isolated parser on the uploader's recorded consent to processing. No rights grant is involved, because the database refuses rights decisions on a contributed artifact.
     - A new version returns the contribution to draft.
   - **Corrections.** A correction states the revision it was made against, a reason and the fields that change.
     - It is recorded as one `contribution_edit` row per field, with before, after, who and why.
     - A stale or empty correction is refused.
     - A correction returns a submitted contribution to draft.
   - **Suggestions.** The parser's title and language are offered on the page and never applied by themselves.
   - **Duplicates.** Exact duplicates (the same SHA-256 anywhere in the library) and similar catalogue titles (trigram) are shown.
     - Linking to an existing work is a recorded correction (`work: {kind: "existing", id}`).
   - **Progress** comes from the processing state and is always a sentence: awaiting content, extraction pending, quarantined with the reason, extraction failed with the class (retry allowed), ready, submitted, changes requested with the reviewer's reason, published. It is never an endless spinner.
3. **Publication** (`reviewContribution`), in one transaction:
   - **Conditions.**
     - The review is by a reviewer or admin who is not the uploader.
     - It is of the contribution's current version and description revision.
     - The contribution is submitted. Submission needs consent to publication, a successfully parsed current version and a title.
   - **Effects.**
     - A new work is created (or the linked existing work is checked), then an edition.
     - The parsed version's original and derivative move to the edition; earlier versions stay with the contribution.
     - Rights decisions are recorded by the reviewer, with the review as evidence:
       - scope **full**: acquire, preserve, transform, discover, index_metadata, redistribute on the edition;
       - scope **metadata_only**: the same without redistribute;
       - for a new work: discover and index_metadata.
     - An existing work's own rights are not decided by a contribution review.
   - **Rejection** returns the contribution with the reviewer's reason. It can then be corrected and submitted again.
   - **Freezing.** A published contribution is frozen: corrections after publication are M04-T08.
4. **The database refuses every other path** (migration 0014, all tested by raw SQL):
   - `contribution_review_check`: the reviewer is not the uploader and is an active reviewer or admin; the contribution is submitted; the version and revision are current.
   - `contribution_status_check`:
     - a contribution starts as an empty draft;
     - a published one never changes;
     - uploader and claims are fixed;
     - `published` needs a submitted contribution, consent to publication, an unchanged version, revision and metadata, an approving review of exactly them by a non-uploader, and a successfully parsed current version;
     - only publication links a work and edition.
   - `artifact_contribution_check`: a contributed artifact leaves its contribution only for the edition its publication made, and no artifact moves into a contribution.
   - `rights_contribution_check`: no granted decision on an artifact that still belongs to a contribution.
   - Versions, edits and reviews are append-only.
   - `artifact_owner_check`: exactly one owner (edition, work or contribution).
5. **API** (`api/staff-routes.ts`), version 1.
   - Authentication runs before anything else on every staff route; no body is read before it.
   - Routes: `/api/v1/staff/me`, `/api/v1/contributions[/{id}[/versions|metadata|submit|review|retry]]`, `/api/v1/contributions/consent`.
   - JSON bodies are limited to 64 KiB.
   - Content is sent as raw bytes with its Content-Type, plus optional URI-encoded `X-File-Name` and `X-Version-Reason`. A declared length over the limit is refused before the body is read, and the connection is closed.
   - Without `ALEXANDRIA_SESSION_SECRET` and `ALEXANDRIA_STORE_DIR` the staff routes answer 503.
   - With both set, `serve-cli` also runs a parse worker (`processing/parse-worker.ts`), so uploads are parsed without a separate process.
6. **Web pages** (`packages/web/app/staff/`, `lib/staff.ts`).
   - **Pages:** sign-in, contributions (with "Waiting for your rights review" first for reviewers), contribute, and the contribution page.
     - The contribution page shows progress, the next step, suggestions, the description with its correction form, possible duplicates, versions with SHA-256, claims, and history.
   - **Cookie.** The token is checked with the API at sign-in, then kept in an HttpOnly, SameSite=Strict cookie on Path=/staff that expires with the token (Secure over HTTPS).
     - Sign-out forgets it in the browser, and the page says the token stays valid until it expires or is revoked.
   - **Forms** post to route handlers.
     - Each handler refuses requests whose Origin is not this site, with 403.
     - It calls the API with the Bearer token and redirects (303) to a page showing the outcome.
   - **The contribute form** checks every item's type, size and count before anything is created. Each file becomes its own contribution with the same claims.
   - **The uploader** sees why they cannot review. The review form is shown only to another reviewer.
   - **Robots.** Staff pages are `noindex`.
   - **API answers.** They are checked against the shape the pages read. An unreachable API is said, with the reference, and never shown as empty.

## Consequences
- **Catalogue.** It never holds unreviewed contributions. Search, federation and the public pages needed no change.
- **Refusals.** A publication that the code would refuse is also refused by the database, so tests prove the guard at both levels.
- **Mutation checks.** 27 mutants (`tools/m04/mutation-check-t06.mjs`) break each invariant in code, in the triggers and in the web Origin check; the tests must fail for each.
- **Cost of the record.** Each staff request does one extra database read (the token row).
- **Revocation** takes effect on the next request.
- **Typing.** `processing/run-parser.ts` now names its empty environment `EMPTY_ENV` (still `{}`), so it typechecks where Next.js requires `NODE_ENV`. The T03 mutation pattern was updated to match.
- **Deferred:**
  - URL fetch and bulk import (founder decision);
  - corrections after publication (M04-T08) and withdrawal of consent or takedown (M04-T07);
  - an admin page for tokens (the command line is the only issuer);
  - malware scanning beyond signatures and the parser's quarantine (no scanner without approval).
