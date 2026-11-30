// Catalogue write service: works, editions, agents and typed identifiers.
// Every mutation is authorized, audited and announced on the outbox in the
// same transaction (Doc IV contracts; AX-024, AX-090).
import { type Actor, authorize } from "../identity/authz.ts";
import { recordAudit } from "../platform/audit.ts";
import { one, type Sql } from "../platform/db.ts";
import { publish } from "../platform/outbox.ts";
import { type HistoricalDate, toColumns } from "./historical-date.ts";
import { IDENTIFIER_SCOPES, type IdentifierType, normalizeIdentifier } from "./identifiers.ts";
import { normalizeName, normalizeTitle } from "./text.ts";

export interface IdentifierInput {
  type: IdentifierType;
  value: string;
}

export interface AgentRef {
  /** Existing agent id; or name (+ optional identifiers) to create a new agent. */
  id?: string;
  name?: string;
  kind?: "person" | "organization" | "unknown";
  identifiers?: IdentifierInput[];
}

export interface NewWork {
  title: string;
  originalTitle?: string;
  form?: string;
  originalLanguage?: string;
  created?: HistoricalDate | null;
  creators?: Array<AgentRef & { role?: "author" | "creator" | "contributor" | "compiler" | "attributed" }>;
  identifiers?: IdentifierInput[];
  domains?: string[];
}

export interface NewEdition {
  workId: string;
  title: string;
  editionStatement?: string;
  language?: string;
  publisher?: string;
  relationToOriginal?: "original" | "translation" | "revision" | "facsimile" | "abridgement" | "unknown";
  translatedFromLanguage?: string;
  published?: HistoricalDate | null;
  contributors?: Array<
    AgentRef & { role: "translator" | "editor" | "illustrator" | "publisher" | "contributor" }
  >;
  identifiers?: IdentifierInput[];
}

type Target = { work_id: string } | { edition_id: string } | { agent_id: string };
const TARGET_COLUMNS: ReadonlySet<string> = new Set(["work_id", "edition_id", "agent_id"]);

export async function attachIdentifier(tx: Sql, target: Target, input: IdentifierInput): Promise<void> {
  const scope = IDENTIFIER_SCOPES[input.type];
  const keys = Object.keys(target);
  const col = keys[0] as "work_id" | "edition_id" | "agent_id";
  if (keys.length !== 1 || !TARGET_COLUMNS.has(col))
    throw new Error("identifier target must be one of work_id, edition_id, agent_id");
  if (scope !== "any" && `${scope}_id` !== col) {
    throw new Error(`identifier ${input.type} belongs on a ${scope}, not ${col.replace("_id", "")}`);
  }
  const value = normalizeIdentifier(input.type, input.value);
  await tx.query(
    `insert into identifier(type, value, ${col}) values ($1, $2, $3)
     on conflict (type, value, coalesce(work_id, edition_id, agent_id)) do nothing`,
    [input.type, value, Object.values(target)[0]],
  );
}

export async function createAgent(tx: Sql, ref: AgentRef): Promise<string> {
  if (ref.id) return ref.id;
  if (!ref.name) throw new Error("agent requires id or name");
  const { id } = await one<{ id: string }>(
    tx,
    "insert into agent(kind, display_name, name_normalized) values ($1, $2, $3) returning id",
    [ref.kind ?? "unknown", ref.name, normalizeName(ref.name)],
  );
  for (const ident of ref.identifiers ?? []) await attachIdentifier(tx, { agent_id: id }, ident);
  return id;
}

export async function createWork(db: Sql, actor: Actor, w: NewWork, correlationId?: string): Promise<string> {
  authorize(actor, "catalogue.contribute");
  return db.transaction(async (tx) => {
    const { id } = await one<{ id: string }>(
      tx,
      `insert into work(title, title_normalized, original_title, form, original_language,
         created_earliest, created_latest, created_precision, created_circa, created_text)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [
        w.title,
        normalizeTitle(w.title),
        w.originalTitle ?? null,
        w.form ?? "unknown",
        w.originalLanguage ?? null,
        ...toColumns(w.created ?? null),
      ],
    );
    let ordinal = 0;
    for (const c of w.creators ?? []) {
      const agentId = await createAgent(tx, c);
      await tx.query("insert into work_agent(work_id, agent_id, role, ordinal) values ($1, $2, $3, $4)", [
        id,
        agentId,
        c.role ?? "author",
        ordinal++,
      ]);
    }
    for (const ident of w.identifiers ?? []) await attachIdentifier(tx, { work_id: id }, ident);
    for (const d of w.domains ?? []) {
      await tx.query(
        "insert into work_domain(work_id, domain_code, assigned_by) values ($1, $2, 'reviewer')",
        [id, d],
      );
    }
    await recordAudit(tx, {
      actor,
      action: "work.create",
      objectKind: "work",
      objectId: id,
      after: w,
      correlationId: correlationId ?? null,
    });
    await publish(tx, "work.changed", "work", id, { change: "created" }, correlationId ?? null);
    return id;
  });
}

export async function createEdition(
  db: Sql,
  actor: Actor,
  e: NewEdition,
  correlationId?: string,
): Promise<string> {
  authorize(actor, "catalogue.contribute");
  return db.transaction(async (tx) => {
    const { id } = await one<{ id: string }>(
      tx,
      `insert into edition(work_id, title, edition_statement, language, publisher, relation_to_original,
         translated_from_language, published_earliest, published_latest, published_precision, published_circa,
         published_text)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
      [
        e.workId,
        e.title,
        e.editionStatement ?? null,
        e.language ?? null,
        e.publisher ?? null,
        e.relationToOriginal ?? "unknown",
        e.translatedFromLanguage ?? null,
        ...toColumns(e.published ?? null),
      ],
    );
    let ordinal = 0;
    for (const c of e.contributors ?? []) {
      const agentId = await createAgent(tx, c);
      await tx.query(
        "insert into edition_agent(edition_id, agent_id, role, ordinal) values ($1, $2, $3, $4)",
        [id, agentId, c.role, ordinal++],
      );
    }
    for (const ident of e.identifiers ?? []) await attachIdentifier(tx, { edition_id: id }, ident);
    await recordAudit(tx, {
      actor,
      action: "edition.create",
      objectKind: "edition",
      objectId: id,
      after: e,
      correlationId: correlationId ?? null,
    });
    await publish(
      tx,
      "work.changed",
      "work",
      e.workId,
      { change: "edition_created", editionId: id },
      correlationId ?? null,
    );
    return id;
  });
}
