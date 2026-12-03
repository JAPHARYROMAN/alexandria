// The contribute form's handler (M04-T06). Every item is checked (type, size, count) before anything is
// created; then each becomes a contribution (provenance, rights claim, consent) and its first version.
import type { NextRequest } from "next/server";
import {
  backTo,
  failureText,
  fromThisSite,
  MAX_FILES,
  MAX_UPLOAD_BYTES,
  mediaTypeOf,
  refused,
  requestToken,
  shapes,
  staffApi,
} from "../../../lib/staff.ts";

const text = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};
const lines = (v: string) =>
  v
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const token = requestToken(request);
  if (!token) return backTo(request, "/staff/sign-in", { error: "Sign in to contribute." });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return backTo(request, "/staff/contribute", { error: "The form could not be read; nothing was stored." });
  }
  const items: Array<{ name: string; bytes: Blob; type: string }> = [];
  for (const f of form.getAll("files")) {
    if (typeof f === "string" || (f.size === 0 && f.name === "")) continue;
    const type = mediaTypeOf(f);
    if (!type)
      return backTo(request, "/staff/contribute", {
        error: `“${f.name}” is not plain text, HTML or EPUB; nothing was stored.`,
      });
    if (f.size === 0)
      return backTo(request, "/staff/contribute", { error: `“${f.name}” is empty; nothing was stored.` });
    if (f.size > MAX_UPLOAD_BYTES)
      return backTo(request, "/staff/contribute", {
        error: `“${f.name}” is larger than 64 MiB; nothing was stored.`,
      });
    items.push({ name: f.name, bytes: f, type });
  }
  const pasted = form.get("text");
  if (typeof pasted === "string" && pasted.trim() !== "")
    items.push({ name: "", bytes: new Blob([pasted]), type: "text/plain; charset=utf-8" });
  if (items.length === 0)
    return backTo(request, "/staff/contribute", {
      error: "Choose a file or paste text; nothing was stored.",
    });
  if (items.length > MAX_FILES)
    return backTo(request, "/staff/contribute", {
      error: `At most ${MAX_FILES} items at once; nothing was stored.`,
    });

  const basis = text(form, "basis");
  const licence = text(form, "licence");
  const title = text(form, "title");
  const creators = lines(text(form, "creators"));
  const language = text(form, "language");
  const metadata = {
    ...(items.length === 1 && title ? { title } : {}),
    ...(creators.length ? { creators } : {}),
    ...(language ? { language } : {}),
  };
  const body = {
    provenance: { origin: text(form, "origin"), obtained: text(form, "obtained") },
    rights_claim: { basis, statement: text(form, "statement"), ...(licence ? { licence } : {}) },
    consent: {
      store: form.get("consent_store") === "on",
      process: form.get("consent_process") === "on",
      publish: form.get("consent_publish") === "on",
    },
    metadata,
  };

  const created: string[] = [];
  for (const item of items) {
    const c = await staffApi(token, "POST", "/api/v1/contributions", shapes.contribution, { json: body });
    if (c.kind === "error") {
      // The first refusal is about the form (nothing was created); a later one says what exists.
      const where = created.length ? "/staff" : "/staff/contribute";
      const done = created.length
        ? ` ${created.length} item(s) before it were uploaded.`
        : " Nothing was stored.";
      return backTo(request, where, {
        error: `${failureText(c)}${done}`,
        ...(c.field ? { field: c.field } : {}),
      });
    }
    const id = c.body.contribution.id;
    created.push(id);
    const v = await staffApi(
      token,
      "POST",
      `/api/v1/contributions/${encodeURIComponent(id)}/versions`,
      shapes.any,
      {
        bytes: item.bytes,
        type: item.type,
        headers: item.name ? { "x-file-name": encodeURIComponent(item.name) } : {},
      },
    );
    if (v.kind === "error")
      return backTo(request, items.length === 1 ? `/staff/contributions/${id}` : "/staff", {
        error: `${item.name ? `“${item.name}”: ` : ""}${failureText(v)} The contribution was created without content; open it to upload again.`,
      });
  }
  return created.length === 1
    ? backTo(request, `/staff/contributions/${created[0]}`, { notice: "uploaded" })
    : backTo(request, "/staff", { notice: "uploaded" });
}
