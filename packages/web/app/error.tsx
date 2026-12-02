"use client";
// Last-resort boundary for a failure inside the web app itself (API failures are handled by each page).
// It shows no detail of the failure, only Next.js's digest, which matches the server log entry.
// It replaces the whole page content, so it has the page's level-1 heading and its title.

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="notice notice-error" role="alert" aria-labelledby="app-error-heading">
      <title>Page could not be shown · Alexandria</title>
      <h1 id="app-error-heading">This page could not be shown</h1>
      <p>Something went wrong in this site while preparing the page. Nothing has been changed.</p>
      {error.digest ? (
        <p>
          Reference for reports: <code>{error.digest}</code>
        </p>
      ) : null}
      <p>
        <button type="button" onClick={reset}>
          Try again
        </button>
      </p>
    </section>
  );
}
