// Staff dashboard (M04-T06): contributions with their progress, newest change first; the ones waiting
// for a rights review by someone other than their uploader are listed first for reviewers.
import type { Metadata } from "next";
import { type ContributionSummary, STATUS_LABEL, shapes, staffApi } from "../../lib/staff.ts";
import { first, Outcome, type PageParams, requireStaff, StaffUnavailable, when } from "./staff-ui.tsx";

export const metadata: Metadata = { title: "Contributions" };

const FILTERS = ["", "draft", "submitted", "rejected", "published"] as const;

function Item({ c }: { c: ContributionSummary }) {
  return (
    <li className="result">
      <h3>
        <a href={`/staff/contributions/${encodeURIComponent(c.id)}`}>{c.title ?? "Untitled contribution"}</a>
      </h3>
      <p className="meta">
        <span className="label">{STATUS_LABEL[c.status] ?? c.status}</span> Uploaded by {c.uploader.name} ·
        version {c.current_version} · changed {when(c.updated_at)}
      </p>
      <p>{c.progress.message}</p>
    </li>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<PageParams> }) {
  const params = await searchParams;
  const s = await requireStaff();
  if (s.kind === "error")
    return (
      <>
        <h1>Contributions</h1>
        <StaffUnavailable failure={s} retryHref="/staff" />
      </>
    );
  const status = FILTERS.find((f) => f === first(params.status)) ?? "";
  const r = await staffApi(
    s.token,
    "GET",
    `/api/v1/contributions${status ? `?status=${status}` : ""}`,
    shapes.list,
  );
  const mine = (c: ContributionSummary) => c.uploader.id === s.me.principal.id;
  return (
    <>
      <h1>Contributions</h1>
      <Outcome params={params} />
      <p>
        <a className="button" href="/staff/contribute">
          Contribute a text
        </a>
      </p>
      <nav aria-label="Show contributions">
        <ul className="plain staff-filters">
          {FILTERS.map((f) => (
            <li key={f || "all"}>
              <a href={f ? `/staff?status=${f}` : "/staff"} aria-current={f === status ? "page" : undefined}>
                {f ? STATUS_LABEL[f] : "All"}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {r.kind === "error" ? (
        <StaffUnavailable failure={r} retryHref={status ? `/staff?status=${status}` : "/staff"} />
      ) : r.body.contributions.length === 0 ? (
        <p className="notice notice-quiet">
          {status ? `No contributions are “${STATUS_LABEL[status]}”.` : "No contributions yet."}
        </p>
      ) : (
        (() => {
          const toReview = r.body.contributions.filter((c) => c.status === "submitted" && !mine(c));
          const rest = r.body.contributions.filter((c) => !(c.status === "submitted" && !mine(c)));
          return (
            <>
              {toReview.length > 0 ? (
                <section aria-labelledby="to-review">
                  <h2 id="to-review">Waiting for your rights review</h2>
                  <ul className="results">
                    {toReview.map((c) => (
                      <Item key={c.id} c={c} />
                    ))}
                  </ul>
                </section>
              ) : null}
              {rest.length > 0 ? (
                <section aria-labelledby="all-contributions">
                  <h2 id="all-contributions">
                    {toReview.length > 0 ? "Other contributions" : "All contributions"}
                  </h2>
                  <ul className="results">
                    {rest.map((c) => (
                      <Item key={c.id} c={c} />
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          );
        })()
      )}
    </>
  );
}
