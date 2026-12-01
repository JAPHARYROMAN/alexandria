// Open Library endpoints permitted by the founder-approved policy envelope
// (operations/policy-reviews/open-library-2026-12-01.md §4, approved 2026-12-01).
// Anything else (/search*, /api/*, HTML pages, covers) is refused before a
// request is made, by the connector and by the fixture recorder; the transport
// applies the same check to every redirect hop before following it.

export const OL_ORIGIN = "https://openlibrary.org";

export const OL_ENDPOINTS: readonly RegExp[] = [
  /^\/subjects\/[a-z0-9_]+\.json$/,
  /^\/works\/OL[1-9]\d*W\.json$/,
  /^\/works\/OL[1-9]\d*W\/editions\.json$/,
  /^\/authors\/OL[1-9]\d*A\.json$/,
  /^\/books\/OL[1-9]\d*M\.json$/,
  /^\/isbn\/(\d{9}[\dX]|\d{13})\.json$/,
];

/** Query parameters the connector uses; anything else is refused. */
const QUERY_KEYS = new Set(["limit", "offset"]);

export function isPermittedOpenLibraryUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.origin !== OL_ORIGIN || u.username || u.password || u.hash) return false;
  for (const [k, v] of u.searchParams) if (!QUERY_KEYS.has(k) || !/^\d{1,4}$/.test(v)) return false;
  return OL_ENDPOINTS.some((re) => re.test(u.pathname));
}
