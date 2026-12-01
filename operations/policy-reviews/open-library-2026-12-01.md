# Source policy review: Open Library (M02-T01)

| | |
|---|---|
| Source | Open Library (`openlibrary.org`), a project of the Internet Archive |
| Reviewed on | 2026-12-01 |
| Prepared by | CEA (Chief Engineering Agent) |
| Decision | **APPROVED as written by the founder, 2026-12-01** (§6). The live cohort still needs a User-Agent contact and the use-case registration. |
| Requirements | AX-034, AX-035, AX-100; ADR-004 |
| Evidence | `verification/evidence/M02/open-library-policy-retrieval-2026-12-01.txt` |

This is an engineering reading of published policies, **not legal advice**. Before a public or commercial launch, counsel should review the scope question in §3.1.

## 1. Sources read

| Document | URL | Page date | Retrieved (UTC) |
|---|---|---|---|
| Developer API guidance (limits, User-Agent, bulk, prohibited uses) | https://openlibrary.org/developers/api | 2026-11-25 | 2026-12-01T05:19:04Z |
| Licensing | https://openlibrary.org/developers/licensing | 2021-06-27 | 2026-12-01T05:19:06Z |
| Bulk data dumps | https://openlibrary.org/developers/dumps | 2025-06-10 | 2026-12-01T05:19:09Z |
| Covers API | https://openlibrary.org/dev/docs/api/covers | 2024-08-13 | 2026-12-01T05:19:11Z |
| Search API | https://openlibrary.org/dev/docs/api/search | 2025-05-07 | 2026-12-01T05:19:13Z |
| FAQ: using the data | https://openlibrary.org/help/faq/using | 2021-07-23 | 2026-12-01T05:19:16Z |
| robots.txt | https://openlibrary.org/robots.txt | — | 2026-12-01T05:19:17Z |
| Internet Archive Terms of Use (linked from the openlibrary.org footer) | https://archive.org/about/terms | 2014-12-31 | 2026-12-01T05:18:32Z |

## 2. Findings

### 2.1 Metadata licence
- **Licensing page:** the Internet Archive asserts no new copyright over the Open Library database. It notes that existing rights issues may affect some contributions in some jurisdictions.
- **FAQ:** the catalogue comes from library data dedicated to the public domain.
- **Not stated:** no formal licence (for example CC0) is declared for the database or the dumps, and no attribution is required.
- **Assessment:**
  - Bibliographic facts (titles, dates, identifiers, edition structure) are low risk to index.
  - Free-text fields contributed by users or publishers carry residual third-party rights: descriptions, first sentences, excerpts, tables of contents, notes.
  - Alexandria should still attribute Open Library per record (AX-035.02 keeps source attribution after deduplication).

### 2.2 Rate limits and identification
- **Rate:** 1 request/s by default, or 3 requests/s for identified clients.
- **Identification:** a User-Agent naming the application plus a contact email or phone, e.g. `MyLibraryApp (contact@example.org)`.
- **No quota headers:** one probe of `/works/OL104736W.json` returned no `RateLimit-*`, `Retry-After` or `Cache-Control` headers, so the client must self-limit.
- **Registration:** the API page asks regular users to register their use case through a linked Google Form.

### 2.3 Bulk use
- The APIs are not a bulk backend or high-traffic commercial infrastructure. Bulk access should use the monthly dumps (works ~2.9G, editions ~9.2G) or a request to `openlibrary@archive.org`.
- HTML must not be scraped or harvested in bulk.
- This matches AX-035.02, which prefers a documented bulk mechanism over millions of requests.

### 2.4 Cover images
- The Covers API is for **display** on public-facing sites, not bulk download.
- Crawling it may be blocked.
- Lookups by ISBN, OCLC or LCCN are limited to 100 per IP per 5 minutes; lookups by CoverID or OLID are not listed as limited.
- **No rights statement for covers.** Cover art is typically a separate copyrighted work, and the metadata statement in §2.1 does not cover it.

### 2.5 robots.txt (tension to note)
- The `*` group disallows `/api` and `/search`. The `/search` prefix also matches the documented `/search.json` endpoint.
- `/works/`, `/authors/`, `/books/`, `/isbn/` and `/subjects/` are **not** disallowed.
- The developer documentation invites identified API use, including `search.json`. robots.txt addresses crawlers.
- **Conservative reading:** an automated harvest is crawler-like, so its scheduled traffic should avoid `/search*` and `/api/*`. Interactive or user-initiated lookups are a separate question for later milestones.

### 2.6 Internet Archive Terms of Use (2014-12-31)
- **Scope:** access is free and granted **for scholarship and research purposes only**.
- **Personal data:** users must not collect or store personal data about anyone. Open Library author records hold names, dates of birth and death, and sometimes biographies of living people.
- **Rights:** use must stay within non-infringing or fair use.
- **Access:** users must not interfere with servers or resources. The Archive may terminate access at its discretion and may change the terms at any time; continued use means acceptance.
- **Liability:** no warranty; users indemnify the Archive; California law.

## 3. Risks for the founder

1. **Purpose scope (material).** The terms grant access for scholarship and research. Alexandria's M02 field test (≤ 1,000 works, non-commercial, building a research catalogue) fits that reading. A public consumer service, or any commercial use, is a scope question this review cannot settle. Doc II Art. 68 (legal uncertainty) escalates it to the founder, ideally with counsel, before any production use.
2. **Personal data in author records.** Store only what bibliographic identity needs: name, Open Library key, life dates as published, and external identifiers. Do not copy biographies or photos. Living-person data falls under the future privacy policy (AX-101/AX-103).
3. **No explicit licence.** "No new rights asserted" is not a grant. Record `license: null` and `basis: "IA asserts no new rights (licensing page 2021-06-27)"` on source records rather than inventing CC0.
4. **robots.txt and API-docs tension.** Resolved conservatively in §4: no `/search*` or `/api/*` in scheduled jobs.
5. **Terms can change without notice.** Re-review before each milestone that widens use, and at least every 6 months.

## 4. Proposed operating envelope (for approval)

| Field (`PolicyReview`) | Proposed value |
|---|---|
| `policyUrls` | The eight URLs in §1 |
| `reviewedOn` | 2026-12-01 |
| `reviewer` | CEA (prepared); founder (approves) |
| `permittedOperations` | `discover`, `index_metadata` only. **Not** `acquire`, `preserve`, `redistribute` or `transform`, and nothing on covers or full text |
| `allowedHosts` | `openlibrary.org` only. `covers.openlibrary.org` and `archive.org` are excluded until a later review |
| `rateLimitPerMinute` | **60** (1 req/s, the unidentified tier, even once identified). Raise to 3 req/s only with a named contact and the founder's consent |
| `maxConcurrency` | 1 |
| `dailyRequestBudget` | 10,000 (the M02-T06 cohort needs about 3,000–5,000: work, editions and authors per work) |
| `contact` | **Founder to supply** a project contact for the User-Agent. The founder's personal address is not used without explicit consent |
| `protocol` | HTTPS JSON API: `/subjects/{s}.json` for cohort selection, `/works/{id}.json`, `/works/{id}/editions.json`, `/authors/{id}.json`, `/books/{id}.json`, `/isbn/{n}.json`. No `/search*`, no `/api/*`, no HTML |

Further conditions:
- **Cohort selection** uses `/subjects/{name}.json` (allowed by robots.txt), replacing the `search.json` used in the M00 reachability probe.
- **Caching:** every response is stored as a raw `source_record` and never re-fetched within a run; the cursor makes restarts resume, not repeat (M02-T05).
- **Scale beyond the M02 cohort** uses the monthly dumps (works and editions), downloaded from archive.org under a separate approval. Repeated API calls are not used at scale.
- **Covers:** none in M02. Covers may later be shown as hotlinks to `covers.openlibrary.org` by CoverID, with a courtesy link, subject to a covers rights review.
- **Registration:** the founder submits the Open Library use-case form (or authorizes it) before T06. CEA does not submit forms on the founder's behalf.
- **Kill switch:** `disableSource` on any block, HTTP 403/429 pattern, or terms change; records already harvested are kept (AX-034.01).

## 5. What approval unlocks, and what it does not

- **Unlocks:**
  - Recording `approveSource('open-library', …)` with the envelope above.
  - M02-T05 harvest code running against **recorded fixtures**.
  - The M02-T06 live cohort of ≤ 1,000 works.
- **Does not unlock:**
  - covers;
  - full text;
  - dumps;
  - Internet Archive items;
  - any public display;
  - use beyond the scholarship and research reading in §3.1.

## 6. Founder decision

- [x] **APPROVE** the envelope in §4 as written
- [ ] **APPROVE WITH AMENDMENTS:** ________
- [ ] **REJECT** (reason: ________)

User-Agent contact to use: **not yet supplied**

Signed: founder, 2026-12-01. Recorded by CEA from the founder's chat reply "Approve as written". The decision was asked and answered in the session, not inferred.

**Conditions still open after approval.** These are part of the envelope as written, so they gate the live cohort (M02-T06), not the approval:
- a project contact for the User-Agent;
- submission of the Open Library use-case registration.

The API page asks clients making several calls per minute to identify themselves. The envelope's 60 requests/min is in that range, so no live request runs without a contact.
