// M04-T06 acceptance: the original's checksum survives processing failure; metadata corrections are
// recorded as edits and a content change is a new version; unsafe files are quarantined and
// publication never bypasses rights review (a negative test for every path, the database's own
// included). Content and catalogue rows are SYNTHETIC, made through the real APIs; parses run in the
// real isolated parser process.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateRights, recordRightsDecision } from "../../src/admission/rights.ts";
import { createWork } from "../../src/catalogue/works.ts";
import {
  addVersion,
  ContributionError,
  createContribution,
  editMetadata,
  getContribution,
  listContributions,
  MAX_CONTRIBUTION_BYTES,
  type NewContribution,
  retryProcessing,
  reviewContribution,
  submitForReview,
} from "../../src/contribution/contributions.ts";
import { type Actor, ANONYMOUS, AuthorizationError, loadActor } from "../../src/identity/authz.ts";
import type { Database } from "../../src/platform/db.ts";
import { startParseWorker } from "../../src/processing/parse-worker.ts";
import { buildSearchDocument } from "../../src/search/documents.ts";
import { readArtifact, type StoreSet } from "../../src/storage/artifacts.ts";
import { originalKey, sha256Hex } from "../../src/storage/object-store.ts";
import { freshDb, insertPrincipal, rejectsWithConstraint } from "../helpers.ts";
import { buildEpub, xhtml } from "../parser/zip-builder.ts";
import { tempFsStore } from "../storage/store-helpers.ts";

type Staff = Extract<Actor, { kind: "principal" }>;
const enc = (s: string) => new TextEncoder().encode(s);
const HTML = (title: string, body = "<p>It begins.</p>") =>
  enc(
    `<!doctype html><html lang="fr"><head><title>${title}</title></head><body><h1>${title}</h1>${body}<p>SYNTHETIC test text.</p></body></html>`,
  );
const CLAIM = (over: Partial<NewContribution> = {}): NewContribution => ({
  provenance: { origin: "SYNTHETIC text written for the test suite", obtained: "written by the test" },
  rightsClaim: { basis: "own_work", statement: "SYNTHETIC: the test suite wrote it" },
  consent: { store: true, process: true, publish: true },
  metadata: { title: "A synthetic contribution" },
  ...over,
});
const crash = fileURLToPath(new URL("../parser/fault-workers/crash.ts", import.meta.url));

async function setup() {
  const db = await freshDb();
  const staff = async (roles: string[], name: string) =>
    (await loadActor(db, await insertPrincipal(db, roles, name))) as Staff;
  const uploader = await staff(["reviewer"], "uploader (test)");
  const reviewer = await staff(["reviewer"], "second reviewer (test)");
  const admin = await staff(["admin"], "admin (test)");
  const contributor = await staff(["contributor"], "contributor without staff role (test)");
  const stores: StoreSet = [await tempFsStore("primary"), await tempFsStore("replica")];
  const worker = startParseWorker(db, stores, { autostart: false });
  return { db, uploader, reviewer, admin, contributor, stores, worker };
}

const count = async (db: Database, table: string) =>
  (await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n ?? -1;

async function code(p: Promise<unknown>, expected: ContributionError["code"]) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ContributionError, String(e));
    assert.equal(e.code, expected, e.message);
    return true;
  });
}

/** A contribution parsed and submitted, ready for review. */
async function submitted(
  s: Awaited<ReturnType<typeof setup>>,
  bytes = HTML("Un essai synthétique"),
  over = {},
) {
  const id = await createContribution(s.db, s.uploader, CLAIM(over));
  const v = await addVersion(s.db, s.stores, s.uploader, id, {
    bytes,
    mediaType: "text/html",
    fileName: "essai.html",
  });
  await s.worker.drain();
  await submitForReview(s.db, s.uploader, id);
  return { id, artifactId: v.artifactId };
}

test("only staff contribute, and provenance, a rights claim and consent come first: nothing is stored before them", async () => {
  const s = await setup();
  try {
    await assert.rejects(createContribution(s.db, ANONYMOUS, CLAIM()), AuthorizationError);
    await assert.rejects(createContribution(s.db, s.contributor, CLAIM()), AuthorizationError);
    const { provenance: _p, ...noProvenance } = CLAIM();
    await code(createContribution(s.db, s.uploader, noProvenance as NewContribution), "invalid");
    await code(
      createContribution(
        s.db,
        s.uploader,
        CLAIM({ consent: { store: true, process: false, publish: true } }),
      ),
      "invalid",
    );
    await code(
      createContribution(
        s.db,
        s.uploader,
        CLAIM({ rightsClaim: { basis: "open_licence", statement: "CC licensed" } }),
      ),
      "invalid",
    );
    await code(
      createContribution(
        s.db,
        s.uploader,
        CLAIM({ rightsClaim: { basis: "stolen" as "own_work", statement: "x" } }),
      ),
      "invalid",
    );
    await code(createContribution(s.db, s.uploader, CLAIM({ metadata: { language: "French" } })), "invalid");
    await code(
      createContribution(s.db, s.uploader, CLAIM({ metadata: { date: "sometime soon-ish" } })),
      "invalid",
    );
    assert.equal(await count(s.db, "contribution"), 0);
    assert.equal(await count(s.db, "artifact"), 0);

    const id = await createContribution(s.db, s.uploader, CLAIM());
    const view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.status, "draft");
    assert.equal(view.progress.state, "awaiting_content");
    assert.equal(view.consent.version, "alexandria.contribution-consent/1");
    assert.match(view.consent.text_sha256, /^[0-9a-f]{64}$/);
    // Unknown fields stay unknown.
    assert.equal(view.metadata.language, null);
    assert.deepEqual(view.metadata.creators, []);
  } finally {
    await s.db.close();
  }
});

test("content is checked for size and type before anything is stored", async () => {
  const s = await setup();
  try {
    const id = await createContribution(s.db, s.uploader, CLAIM());
    const add = (bytes: Uint8Array, mediaType: string | undefined) =>
      addVersion(s.db, s.stores, s.uploader, id, { bytes, mediaType });
    await code(add(new Uint8Array(0), "text/plain"), "empty");
    await code(add(new Uint8Array(MAX_CONTRIBUTION_BYTES + 1), "text/plain"), "too_large");
    await code(add(enc("hello"), "application/pdf"), "unsupported_media_type");
    await code(add(enc("hello"), undefined), "unsupported_media_type");
    await code(add(enc("MZ\x90\x00 SYNTHETIC executable"), "text/plain"), "unsupported_media_type");
    await code(add(enc("%PDF-1.7 SYNTHETIC"), "text/plain"), "unsupported_media_type");
    await code(add(enc("#!/bin/sh\necho SYNTHETIC"), "text/plain"), "unsupported_media_type");
    await code(
      add(buildEpub({ chapters: [["c0.xhtml", xhtml("<p>x</p>")]] }), "text/html"),
      "unsupported_media_type",
    );
    await code(add(enc("<p>not a zip</p>"), "application/epub+zip"), "unsupported_media_type");
    await assert.rejects(
      add(enc("x"), "text/plain").then(() =>
        addVersion(s.db, s.stores, s.contributor, id, { bytes: enc("y"), mediaType: "text/plain" }),
      ),
      AuthorizationError,
    );
    // Only the one accepted upload above was stored.
    assert.equal(await count(s.db, "artifact"), 1);
    assert.equal((await getContribution(s.db, s.uploader, id)).current_version, 1);
  } finally {
    await s.db.close();
  }
});

test("from upload to publication: extraction, suggestions, recorded edits, submission and another reviewer's approval", async () => {
  const s = await setup();
  try {
    const before = {
      work: await count(s.db, "work"),
      edition: await count(s.db, "edition"),
      rights: await count(s.db, "rights_decision"),
    };
    const id = await createContribution(
      s.db,
      s.uploader,
      CLAIM({ metadata: { title: "Draft title", creators: ["A. Writer"] } }),
    );
    const bytes = HTML("Un essai synthétique");
    const v = await addVersion(s.db, s.stores, s.uploader, id, {
      bytes,
      mediaType: "text/html; charset=utf-8",
      fileName: "C:\\docs\\essai.html",
    });
    assert.equal(v.version, 1);
    let view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.progress.state, "extraction_pending");
    assert.equal(view.progress.message, "Uploaded; text extraction pending.");
    assert.equal(view.versions[0]?.file_name, "essai.html");
    assert.equal(view.allowed.submit, false);

    assert.equal(await s.worker.drain(), 1);
    view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.progress.state, "ready");
    assert.deepEqual(
      { title: view.suggestions?.title, language: view.suggestions?.language },
      { title: "Un essai synthétique", language: "fr" },
    );
    // A suggestion is only offered: the metadata is what staff gave.
    assert.equal(view.metadata.title, "Draft title");
    assert.equal(view.metadata.language, null);

    const edit = await editMetadata(s.db, s.uploader, id, {
      expectedRevision: 0,
      reason: "accept the title and language the parser found",
      changes: { title: "Un essai synthétique", language: "fr", date: "1850" },
    });
    assert.deepEqual(edit, { revision: 1, changed: ["title", "language", "date"] });
    view = await getContribution(s.db, s.uploader, id);
    assert.deepEqual(
      view.edits.map((e) => [e.revision, e.field, e.before, e.after, e.edited_by.id, e.reason]).sort(),
      [
        [1, "date", null, "1850", s.uploader.id, "accept the title and language the parser found"],
        [1, "language", null, "fr", s.uploader.id, "accept the title and language the parser found"],
        [
          1,
          "title",
          "Draft title",
          "Un essai synthétique",
          s.uploader.id,
          "accept the title and language the parser found",
        ],
      ],
    );

    await submitForReview(s.db, s.uploader, id);
    view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.progress.state, "submitted");
    assert.equal(view.allowed.review, false);
    assert.equal(view.allowed.self_review_blocked, true);
    assert.equal((await getContribution(s.db, s.reviewer, id)).allowed.review, true);
    // Nothing reached the catalogue before the review.
    assert.deepEqual(
      {
        work: await count(s.db, "work"),
        edition: await count(s.db, "edition"),
        rights: await count(s.db, "rights_decision"),
      },
      before,
    );

    const review = {
      decision: "approved" as const,
      version: 1,
      metadataRevision: 1,
      basis: "SYNTHETIC: written for the tests, own work",
      scope: "full" as const,
      licence: "CC-BY-4.0",
      attribution: "A. Writer",
    };
    await code(reviewContribution(s.db, s.uploader, id, review), "self_review");
    await assert.rejects(reviewContribution(s.db, s.contributor, id, review), AuthorizationError);
    const r = await reviewContribution(s.db, s.reviewer, id, review);
    assert.equal(r.status, "published");

    view = await getContribution(s.db, s.reviewer, id);
    assert.equal(view.status, "published");
    assert.equal(view.work_id, r.workId);
    assert.equal(view.edition_id, r.editionId);
    const edition = (
      await s.db.query<{ title: string; language: string; work_id: string; published_text: string }>(
        "select title, language, work_id::text, published_text from edition where id = $1",
        [r.editionId],
      )
    ).rows[0];
    assert.deepEqual(edition, {
      title: "Un essai synthétique",
      language: "fr",
      work_id: r.workId,
      published_text: "1850",
    });
    // The parsed version's original and derivative now belong to the edition; their bytes are unchanged.
    const moved = await s.db.query<{ id: string; representation: string }>(
      "select id::text, representation from artifact where edition_id = $1 and contribution_id is null order by representation",
      [r.editionId],
    );
    assert.deepEqual(
      moved.rows.map((a) => a.representation),
      ["derivative", "original"],
    );
    assert.equal((await readArtifact(s.db, s.stores, v.artifactId)).sha256, sha256Hex(bytes));
    // The reviewer's decisions, with the review as evidence.
    const grants = await s.db.query<{
      action: string;
      edition: boolean;
      reviewer: string;
      basis: string;
      license: string;
    }>(
      `select action, edition_id is not null as edition, reviewer_id::text as reviewer, basis, license from rights_decision
        where decision = 'granted' and (edition_id = $1 or work_id = $2) order by edition, action`,
      [r.editionId, r.workId],
    );
    assert.deepEqual(
      grants.rows.map((g) => `${g.edition ? "edition" : "work"}:${g.action}`),
      [
        "work:discover",
        "work:index_metadata",
        "edition:acquire",
        "edition:discover",
        "edition:index_metadata",
        "edition:preserve",
        "edition:redistribute",
        "edition:transform",
      ],
    );
    for (const g of grants.rows) {
      assert.equal(g.reviewer, s.reviewer.id);
      assert.equal(g.basis, "contribution review: SYNTHETIC: written for the tests, own work");
      assert.equal(g.license, "CC-BY-4.0");
    }
    assert.equal(
      (await evaluateRights(s.db, { kind: "edition", id: r.editionId as string }, "redistribute")).allowed,
      true,
    );
    // The new work is indexable now (search document), with the contribution's creator.
    const doc = await buildSearchDocument(s.db, r.workId as string);
    assert.ok(doc, "the published work has a search document");
    const audit = await s.db.query<{ action: string }>(
      "select action from audit_event where object_kind = 'contribution' and object_id = $1 order by id",
      [id],
    );
    assert.deepEqual(
      audit.rows.map((a) => a.action),
      [
        "contribution.create",
        "contribution.version",
        "contribution.edit",
        "contribution.submit",
        "contribution.publish",
      ],
    );
  } finally {
    await s.db.close();
  }
});

test("metadata corrections are edits: stale and empty edits are refused, and an edit returns a submitted contribution to draft", async () => {
  const s = await setup();
  try {
    const { id } = await submitted(s);
    await code(
      editMetadata(s.db, s.uploader, id, { expectedRevision: 3, reason: "r", changes: { title: "T" } }),
      "conflict",
    );
    await code(
      editMetadata(s.db, s.uploader, id, {
        expectedRevision: 0,
        reason: "r",
        changes: { title: "A synthetic contribution" },
      }),
      "conflict",
    );
    await code(
      editMetadata(s.db, s.uploader, id, { expectedRevision: 0, reason: " ", changes: { title: "T" } }),
      "invalid",
    );
    await code(
      editMetadata(s.db, s.uploader, id, { expectedRevision: 0, reason: "r", changes: { colour: "red" } }),
      "invalid",
    );
    // A reviewer may correct too; the edit is theirs, and the contribution must be submitted again.
    await editMetadata(s.db, s.reviewer, id, {
      expectedRevision: 0,
      reason: "the author's name was missing",
      changes: { creators: ["B. Author"] },
    });
    const view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.status, "draft");
    assert.equal(view.metadata_revision, 1);
    assert.equal(view.edits[0]?.edited_by.id, s.reviewer.id);
    // The review of what was submitted before is refused.
    await code(
      reviewContribution(s.db, s.admin, id, {
        decision: "approved",
        version: 1,
        metadataRevision: 0,
        basis: "b",
        scope: "full",
      }),
      "conflict",
    );
    await submitForReview(s.db, s.uploader, id);
    await code(
      reviewContribution(s.db, s.admin, id, {
        decision: "approved",
        version: 1,
        metadataRevision: 0,
        basis: "b",
        scope: "full",
      }),
      "conflict",
    );
    const r = await reviewContribution(s.db, s.admin, id, {
      decision: "approved",
      version: 1,
      metadataRevision: 1,
      basis: "b",
      scope: "full",
    });
    assert.equal(r.status, "published");
  } finally {
    await s.db.close();
  }
});

test("new content is a new version: earlier versions are kept unchanged and parsed apart; the same content twice is refused", async () => {
  const s = await setup();
  try {
    const id = await createContribution(s.db, s.uploader, CLAIM());
    const one = HTML("Version one");
    const two = HTML("Version two");
    const v1 = await addVersion(s.db, s.stores, s.uploader, id, { bytes: one, mediaType: "text/html" });
    await s.worker.drain();
    await submitForReview(s.db, s.uploader, id);
    const v2 = await addVersion(s.db, s.stores, s.uploader, id, {
      bytes: two,
      mediaType: "text/html",
      reason: "a corrected scan",
    });
    assert.equal(v2.version, 2);
    let view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.status, "draft", "new content needs a new submission");
    assert.equal(view.progress.state, "extraction_pending");
    await code(
      addVersion(s.db, s.stores, s.uploader, id, { bytes: two, mediaType: "text/html" }),
      "conflict",
    );
    await s.worker.drain();
    view = await getContribution(s.db, s.uploader, id);
    assert.deepEqual(
      view.versions.map((v) => [v.version, v.processing?.status, v.reason]),
      [
        [2, "succeeded", "a corrected scan"],
        [1, "succeeded", null],
      ],
    );
    assert.equal(view.suggestions?.title, "Version two");
    assert.equal((await readArtifact(s.db, s.stores, v1.artifactId)).sha256, sha256Hex(one));
    assert.equal((await readArtifact(s.db, s.stores, v2.artifactId)).sha256, sha256Hex(two));
    await submitForReview(s.db, s.uploader, id);
    const r = await reviewContribution(s.db, s.reviewer, id, {
      decision: "approved",
      version: 2,
      metadataRevision: 0,
      basis: "b",
      scope: "full",
    });
    // Only the reviewed version moves to the edition; the earlier one stays with the contribution.
    const owners = await s.db.query<{
      id: string;
      edition_id: string | null;
      contribution_id: string | null;
    }>(
      "select id::text, edition_id::text, contribution_id::text from artifact where representation = 'original' order by created_at",
    );
    assert.deepEqual(
      owners.rows.map((o) => [o.id, o.edition_id, o.contribution_id]),
      [
        [v1.artifactId, null, id],
        [v2.artifactId, r.editionId, null],
      ],
    );
  } finally {
    await s.db.close();
  }
});

test("unsafe content is quarantined, kept unchanged, and can never be submitted or published", async () => {
  const s = await setup();
  try {
    for (const [bytes, mediaType, reason] of [
      [enc("SYNTHETIC\u0000binary posing as text"), "text/plain", "binary_content"],
      [
        buildEpub({ chapters: [["c0.xhtml", xhtml(`<p>${"a".repeat(8 * 1024 * 1024)}</p>`)]] }),
        "application/epub+zip",
        "zip_bomb",
      ],
    ] as const) {
      const id = await createContribution(s.db, s.uploader, CLAIM());
      const v = await addVersion(s.db, s.stores, s.uploader, id, { bytes, mediaType });
      await s.worker.drain();
      const view = await getContribution(s.db, s.uploader, id);
      assert.equal(view.progress.state, "quarantined");
      assert.match(view.progress.message, new RegExp(`^Quarantined: ${reason}\\.`));
      assert.equal(view.versions[0]?.processing?.reason, reason);
      assert.equal(view.allowed.submit, false);
      assert.equal(view.allowed.retry, false);
      await code(submitForReview(s.db, s.uploader, id), "conflict");
      await code(retryProcessing(s.db, s.uploader, id), "conflict");
      assert.equal((await readArtifact(s.db, s.stores, v.artifactId)).sha256, sha256Hex(bytes));
      // Forced to "submitted" in the database, it still cannot be reviewed into publication.
      await s.db.query("update contribution set status = 'submitted', submitted_at = now() where id = $1", [
        id,
      ]);
      await s.db.query(
        "insert into contribution_review(contribution_id, version, metadata_revision, reviewer_id, decision, basis, scope) values ($1, 1, 0, $2, 'approved', 'b', 'full')",
        [id, s.reviewer.id],
      );
      await assert.rejects(
        reviewContribution(s.db, s.admin, id, {
          decision: "approved",
          version: 1,
          metadataRevision: 0,
          basis: "b",
          scope: "full",
        }),
        /successfully parsed current version/,
      );
    }
  } finally {
    await s.db.close();
  }
});

test("a parser crash leaves the original's checksum unchanged and the contribution in a stated error state; a retry succeeds", async () => {
  const s = await setup();
  try {
    const crashing = startParseWorker(s.db, s.stores, { autostart: false, parser: { workerPath: crash } });
    const id = await createContribution(s.db, s.uploader, CLAIM());
    const bytes = HTML("Crash then retry");
    const v = await addVersion(s.db, s.stores, s.uploader, id, { bytes, mediaType: "text/html" });
    // A crash is a permanent failure: one attempt, no automatic retry.
    assert.equal(await crashing.drain(), 1);
    let view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.progress.state, "extraction_failed");
    assert.match(view.progress.message, /^Text extraction failed: parse_crash\. .*parser bug \(simulated\)/);
    assert.equal(view.allowed.retry, true);
    for (const store of s.stores)
      assert.equal(
        sha256Hex((await store.get(originalKey(sha256Hex(bytes)))) as Uint8Array),
        sha256Hex(bytes),
      );
    assert.equal((await readArtifact(s.db, s.stores, v.artifactId)).sha256, sha256Hex(bytes));
    await code(submitForReview(s.db, s.uploader, id), "conflict");
    await retryProcessing(s.db, s.uploader, id);
    await s.worker.drain();
    view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.progress.state, "ready");
    await crashing.stop();
  } finally {
    await s.db.close();
  }
});

test("publication never bypasses the rights review: every other path is refused, in the code and in the database", async () => {
  const s = await setup();
  try {
    const { id, artifactId } = await submitted(s);
    const approve = {
      decision: "approved" as const,
      version: 1,
      metadataRevision: 0,
      basis: "b",
      scope: "full" as const,
    };
    const work = await createWork(s.db, s.admin, { title: "SYNTHETIC elsewhere" });
    const edition = (
      await s.db.query<{ id: string }>(
        "insert into edition(work_id, title) values ($1, 'SYNTHETIC edition') returning id::text",
        [work],
      )
    ).rows[0]?.id as string;

    // In the code: the uploader, someone without the reviewer role, anonymous, a stale review.
    await code(reviewContribution(s.db, s.uploader, id, approve), "self_review");
    await assert.rejects(reviewContribution(s.db, s.contributor, id, approve), AuthorizationError);
    await assert.rejects(reviewContribution(s.db, ANONYMOUS, id, approve), AuthorizationError);
    await code(reviewContribution(s.db, s.reviewer, id, { ...approve, version: 2 }), "conflict");
    await code(
      reviewContribution(s.db, s.reviewer, id, {
        decision: "approved",
        version: 1,
        metadataRevision: 0,
        basis: "b",
      }),
      "invalid",
    );

    // In the database: publication without an approving review.
    await rejectsWithConstraint(
      s.db.query(
        "update contribution set status = 'published', work_id = $2, edition_id = $3, published_at = now() where id = $1",
        [id, work, edition],
      ),
      "publication needs an approving review",
    );
    // A review by the uploader, by a principal without the role, of an old revision, of a draft.
    const review = (reviewer: string, revision = 0) =>
      s.db.query(
        "insert into contribution_review(contribution_id, version, metadata_revision, reviewer_id, decision, basis, scope) values ($1, 1, $3, $2, 'approved', 'b', 'full')",
        [id, reviewer, revision],
      );
    await rejectsWithConstraint(review(s.uploader.id), "cannot review their own");
    await rejectsWithConstraint(review(s.contributor.id), "active reviewer or admin");
    await rejectsWithConstraint(review(s.reviewer.id, 5), "the review is of version");
    // A rejection does not publish either.
    await s.db.query(
      "insert into contribution_review(contribution_id, version, metadata_revision, reviewer_id, decision, basis) values ($1, 1, 0, $2, 'rejected', 'b')",
      [id, s.reviewer.id],
    );
    await rejectsWithConstraint(
      s.db.query(
        "update contribution set status = 'published', work_id = $2, edition_id = $3, published_at = now() where id = $1",
        [id, work, edition],
      ),
      "publication needs an approving review",
    );
    // Rights on the contributed artifact, and moving it to an edition, before publication.
    await rejectsWithConstraint(
      recordRightsDecision(s.db, s.admin, {
        object: { kind: "artifact", id: artifactId },
        action: "redistribute",
        decision: "granted",
        basis: "shortcut",
      }),
      "granted only through publication",
    );
    await rejectsWithConstraint(
      s.db.query("update artifact set edition_id = $2, contribution_id = null where id = $1", [
        artifactId,
        edition,
      ]),
      "moves only to the edition its publication made",
    );
    // A contribution cannot be created already published, nor its uploader or consent changed later.
    await rejectsWithConstraint(
      s.db.query(
        `insert into contribution(uploader_id, status, provenance, rights_claim, consent, metadata, work_id, edition_id, published_at)
         values ($1, 'published', '{}', '{}', '{"store":true,"process":true,"publish":true}', '{}', $2, $3, now())`,
        [s.uploader.id, work, edition],
      ),
      "starts as an empty draft",
    );
    await rejectsWithConstraint(
      s.db.query("update contribution set uploader_id = $2 where id = $1", [id, s.reviewer.id]),
      "fixed at creation",
    );
    // History cannot be rewritten.
    for (const [table, where] of [
      ["contribution_review", "contribution_id = $1"],
      ["contribution_version", "contribution_id = $1"],
    ])
      for (const sql of [
        `update ${table} set contribution_id = contribution_id where ${where}`,
        `delete from ${table} where ${where}`,
      ])
        await rejectsWithConstraint(s.db.query(sql, [id]), "append-only");

    // The only way: another reviewer's approval of what was submitted.
    const r = await reviewContribution(s.db, s.reviewer, id, approve);
    assert.equal(r.status, "published");
    // Published is final here: no new content, edits or status changes (corrections are M04-T08).
    await code(
      editMetadata(s.db, s.uploader, id, { expectedRevision: 0, reason: "r", changes: { title: "T" } }),
      "conflict",
    );
    await code(
      addVersion(s.db, s.stores, s.uploader, id, { bytes: HTML("later"), mediaType: "text/html" }),
      "conflict",
    );
    await rejectsWithConstraint(
      s.db.query("update contribution set status = 'draft' where id = $1", [id]),
      "does not change here",
    );
    await rejectsWithConstraint(
      s.db
        .query("update contribution_edit set reason = 'x' where contribution_id = $1", [id])
        .then(async () => {
          // No edits exist yet for this one; prove the guard on a fresh edit.
          const other = await createContribution(s.db, s.uploader, CLAIM());
          await editMetadata(s.db, s.uploader, other, {
            expectedRevision: 0,
            reason: "r",
            changes: { title: "T2" },
          });
          await s.db.query("delete from contribution_edit where contribution_id = $1", [other]);
        }),
      "append-only",
    );
  } finally {
    await s.db.close();
  }
});

test("without consent to publication a contribution is kept and parsed but never submitted or published", async () => {
  const s = await setup();
  try {
    const id = await createContribution(
      s.db,
      s.uploader,
      CLAIM({ consent: { store: true, process: true, publish: false } }),
    );
    await addVersion(s.db, s.stores, s.uploader, id, { bytes: HTML("Private"), mediaType: "text/html" });
    await s.worker.drain();
    const view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.progress.state, "ready");
    assert.equal(view.allowed.submit, false);
    await code(submitForReview(s.db, s.uploader, id), "conflict");
    await s.db.query("update contribution set status = 'submitted', submitted_at = now() where id = $1", [
      id,
    ]);
    await s.db.query(
      "insert into contribution_review(contribution_id, version, metadata_revision, reviewer_id, decision, basis, scope) values ($1, 1, 0, $2, 'approved', 'b', 'full')",
      [id, s.reviewer.id],
    );
    await assert.rejects(
      reviewContribution(s.db, s.admin, id, {
        decision: "approved",
        version: 1,
        metadataRevision: 0,
        basis: "b",
        scope: "full",
      }),
      /did not consent to publication/,
    );
  } finally {
    await s.db.close();
  }
});

test("a rejection comes back with the reviewer's reason; after changes and another review it is published", async () => {
  const s = await setup();
  try {
    const { id } = await submitted(s);
    const rejected = await reviewContribution(s.db, s.reviewer, id, {
      decision: "rejected",
      version: 1,
      metadataRevision: 0,
      basis: "the title is the series name, not the book's",
    });
    assert.equal(rejected.status, "rejected");
    let view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.progress.state, "rejected");
    assert.equal(
      view.progress.message,
      "Changes requested by the reviewer: the title is the series name, not the book's",
    );
    await editMetadata(s.db, s.uploader, id, {
      expectedRevision: 0,
      reason: "use the book's title",
      changes: { title: "The book's own title" },
    });
    await submitForReview(s.db, s.uploader, id);
    const r = await reviewContribution(s.db, s.reviewer, id, {
      decision: "approved",
      version: 1,
      metadataRevision: 1,
      basis: "b",
      scope: "metadata_only",
    });
    view = await getContribution(s.db, s.uploader, id);
    assert.equal(view.status, "published");
    assert.deepEqual(
      view.reviews.map((x) => x.decision),
      ["approved", "rejected"],
    );
    // metadata_only: the record is published, the text is not.
    assert.equal(
      (await evaluateRights(s.db, { kind: "edition", id: r.editionId as string }, "index_metadata")).allowed,
      true,
    );
    assert.equal(
      (await evaluateRights(s.db, { kind: "edition", id: r.editionId as string }, "redistribute")).allowed,
      false,
    );
  } finally {
    await s.db.close();
  }
});

test("possible duplicates are shown, never linked by themselves; a link to an existing work is a recorded choice", async () => {
  const s = await setup();
  try {
    const existing = await createWork(s.db, s.admin, { title: "Un essai synthétique" });
    const bytes = HTML("Un essai synthétique");
    const first = await createContribution(
      s.db,
      s.uploader,
      CLAIM({ metadata: { title: "Un essai synthétique" } }),
    );
    await addVersion(s.db, s.stores, s.uploader, first, { bytes, mediaType: "text/html" });
    const second = await createContribution(
      s.db,
      s.uploader,
      CLAIM({ metadata: { title: "Un essai synthetique" } }),
    );
    await addVersion(s.db, s.stores, s.uploader, second, { bytes, mediaType: "text/html" });
    await s.worker.drain();
    let view = await getContribution(s.db, s.uploader, second);
    assert.deepEqual(
      view.duplicates.map((d) => d.contribution_id),
      [first],
      "the same bytes in another contribution",
    );
    assert.equal(view.similar_works[0]?.id, existing);
    assert.deepEqual(view.metadata.work, { kind: "new" }, "nothing is linked by itself");
    await code(
      editMetadata(s.db, s.uploader, second, {
        expectedRevision: 0,
        reason: "r",
        changes: { work: { kind: "existing", id: "00000000-0000-4000-8000-000000000000" } },
      }),
      "invalid",
    );
    await editMetadata(s.db, s.uploader, second, {
      expectedRevision: 0,
      reason: "an edition of the work already catalogued",
      changes: { work: { kind: "existing", id: existing } },
    });
    await submitForReview(s.db, s.uploader, second);
    const r = await reviewContribution(s.db, s.reviewer, second, {
      decision: "approved",
      version: 1,
      metadataRevision: 1,
      basis: "b",
      scope: "full",
    });
    assert.equal(r.workId, existing);
    view = await getContribution(s.db, s.uploader, second);
    assert.equal(view.work_id, existing);
    // The existing work's own rights are not decided by a contribution review.
    const workGrants = await s.db.query("select 1 from rights_decision where work_id = $1", [existing]);
    assert.equal(workGrants.rows.length, 0);
    const list = await listContributions(s.db, s.uploader);
    assert.deepEqual(list.map((c) => c.status).sort(), ["draft", "published"]);
  } finally {
    await s.db.close();
  }
});
