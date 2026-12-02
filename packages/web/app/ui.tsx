// Shared presentational pieces for the search and work pages. They render only what they are given.
import type { ReactNode } from "react";
import type { Field } from "../../core/src/catalogue/passport.ts";
import type { ApiFailure } from "../lib/api.ts";

const MISSING_LABEL: Record<string, string> = {
  unknown: "Unknown",
  not_assessed: "Not assessed",
  not_held: "Not held",
  not_yet_available: "Not available yet",
};

/** A passport field: its value, or what is missing and why. */
export function FieldValue<T>({ field, render }: { field: Field<T>; render: (value: T) => ReactNode }) {
  if (field.status === "known") return <>{render(field.value)}</>;
  return (
    <span className="missing">
      {MISSING_LABEL[field.status] ?? field.status}. {field.note}
    </span>
  );
}

/** The catalogue could not answer: say so, offer a retry, and give the reference to quote. */
export function ErrorState({
  failure,
  retryHref,
  what,
  heading: Heading = "h2",
}: {
  failure: ApiFailure;
  retryHref: string;
  what: string;
  /** h1 when the error is the whole page (the work page), h2 under a page's own h1 (search). */
  heading?: "h1" | "h2";
}) {
  const invalid = failure.status === 400;
  return (
    <section className="notice notice-error" role="alert" aria-labelledby="error-heading">
      <Heading id="error-heading">
        {invalid ? `This ${what} could not be run` : `The ${what} is unavailable right now`}
      </Heading>
      {invalid ? (
        <p>{failure.message}</p>
      ) : (
        <p>
          The catalogue could not give an answer this site can show, so nothing can be shown. This is not the
          same as there being no results.
        </p>
      )}
      {failure.correlationId ? (
        <p>
          Reference for reports: <code>{failure.correlationId}</code>
        </p>
      ) : null}
      <p>
        <a className="button button-secondary" href={retryHref}>
          {invalid ? "Start again" : "Try again"}
        </a>
      </p>
    </section>
  );
}
