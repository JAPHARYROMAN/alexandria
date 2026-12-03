// The forms of a contribution's page (M04-T06): a correction (only the fields that changed are sent,
// as one recorded edit), the parser's suggestions, a new version, submission, retry and the rights
// review. Each answers with a redirect to the page, which shows the outcome.
import type { NextRequest } from "next/server";
import {
  backTo,
  type ContributionView,
  failureText,
  fromThisSite,
  MAX_UPLOAD_BYTES,
  mediaTypeOf,
  refused,
  requestToken,
  shapes,
  staffApi,
} from "../../../../../lib/staff.ts";

const text = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};
const nullable = (v: string) => (v === "" ? null : v);
const int = (v: string) => (/^\d{1,9}$/.test(v) ? Number(v) : Number.NaN);

/** The fields of the correction form that differ from the current description. */
function changes(form: FormData, m: ContributionView["metadata"]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of ["title", "language", "date", "edition_statement", "publisher", "notes"] as const) {
    const v = nullable(text(form, f));
    if (v !== m[f]) out[f] = v;
  }
  const creators = text(form, "creators")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (JSON.stringify(creators) !== JSON.stringify(m.creators)) out.creators = creators;
  const work = text(form, "work");
  const current = m.work.kind === "existing" ? m.work.id : "";
  if (work !== current) out.work = work ? { kind: "existing", id: work } : { kind: "new" };
  return out;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!fromThisSite(request)) return refused();
  const { id } = await params;
  const page = `/staff/contributions/${encodeURIComponent(id)}`;
  const api = `/api/v1/contributions/${encodeURIComponent(id)}`;
  const token = requestToken(request);
  if (!token) return backTo(request, "/staff/sign-in", { error: "Sign in to continue." });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return backTo(request, page, { error: "The form could not be read; nothing was changed." });
  }
  const fail = (f: Parameters<typeof failureText>[0]) => backTo(request, page, { error: failureText(f) });
  const expected = int(text(form, "expected_revision"));

  switch (text(form, "do")) {
    case "metadata":
    case "accept_suggestions": {
      const current = await staffApi(token, "GET", api, shapes.contribution);
      if (current.kind === "error") return fail(current);
      const c = current.body.contribution;
      let delta: Record<string, unknown>;
      let reason: string;
      if (text(form, "do") === "metadata") {
        delta = changes(form, c.metadata);
        reason = text(form, "reason");
      } else {
        const s = c.suggestions;
        delta = {
          ...(s?.title && s.title !== c.metadata.title ? { title: s.title } : {}),
          ...(s?.language && s.language !== c.metadata.language ? { language: s.language } : {}),
        };
        reason = "Accepted the title and language found in the text.";
      }
      if (Object.keys(delta).length === 0) return backTo(request, page, { notice: "unchanged" });
      const r = await staffApi(token, "PATCH", `${api}/metadata`, shapes.any, {
        json: { expected_revision: expected, reason, changes: delta },
      });
      return r.kind === "error" ? fail(r) : backTo(request, page, { notice: "edited" });
    }
    case "version": {
      const file = form.get("file");
      const pasted = text(form, "text");
      let bytes: Blob;
      let type: string;
      const headers: Record<string, string> = {};
      if (file && typeof file !== "string" && file.size > 0) {
        const t = mediaTypeOf(file);
        if (!t) return backTo(request, page, { error: `“${file.name}” is not plain text, HTML or EPUB.` });
        if (file.size > MAX_UPLOAD_BYTES)
          return backTo(request, page, { error: `“${file.name}” is larger than 64 MiB.` });
        bytes = file;
        type = t;
        headers["x-file-name"] = encodeURIComponent(file.name);
      } else if (pasted) {
        bytes = new Blob([form.get("text") as string]);
        type = "text/plain; charset=utf-8";
      } else return backTo(request, page, { error: "Choose a file or paste text." });
      const reason = text(form, "reason");
      if (reason) headers["x-version-reason"] = encodeURIComponent(reason);
      const r = await staffApi(token, "POST", `${api}/versions`, shapes.any, { bytes, type, headers });
      return r.kind === "error" ? fail(r) : backTo(request, page, { notice: "uploaded" });
    }
    case "submit": {
      const r = await staffApi(token, "POST", `${api}/submit`, shapes.any);
      return r.kind === "error" ? fail(r) : backTo(request, page, { notice: "submitted" });
    }
    case "retry": {
      const r = await staffApi(token, "POST", `${api}/retry`, shapes.any);
      return r.kind === "error" ? fail(r) : backTo(request, page, { notice: "retried" });
    }
    case "review": {
      const decision = text(form, "decision");
      const licence = text(form, "licence");
      const attribution = text(form, "attribution");
      const r = await staffApi(token, "POST", `${api}/review`, shapes.any, {
        json: {
          decision,
          version: int(text(form, "version")),
          metadata_revision: int(text(form, "metadata_revision")),
          basis: text(form, "basis"),
          ...(decision === "approved" ? { scope: text(form, "scope") } : {}),
          ...(licence ? { licence } : {}),
          ...(attribution ? { attribution } : {}),
        },
      });
      if (r.kind === "error") return fail(r);
      return backTo(request, page, { notice: decision === "approved" ? "published" : "rejected" });
    }
    default:
      return backTo(request, page, { error: "Unknown action; nothing was changed." });
  }
}
