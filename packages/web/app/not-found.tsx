import type { Metadata } from "next";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <section aria-labelledby="not-found-heading">
      <h1 id="not-found-heading">Not in this catalogue</h1>
      <p>There is no record at this address. It may have been mistyped, or the record may not exist.</p>
      <p>
        <a className="button button-secondary" href="/">
          Search the catalogue
        </a>
      </p>
    </section>
  );
}
