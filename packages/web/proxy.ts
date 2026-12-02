// D-11 (founder decision, M03-T06): a missing work is answered before React renders the work page.
// Next.js 16.4.6 sends notFound() as an empty HTML shell whose not-found text is drawn by the browser,
// so without JavaScript the page was blank. Here the API is asked first; when it says the work does
// not exist (its own JSON "not_found" without moved_to), the request is rewritten to an address that
// matches no route, which Next.js answers with the not-found page rendered in full on the server,
// with HTTP 404. A work or a merged work goes on to the page, which asks again and renders it; the
// page's own notFound() stays as the fallback if a work disappears in between. A failure (the API
// unreachable, slow, or answering something else) is handed to the page in a request header, so the
// page shows it at once instead of waiting for the API a second time (M03-end review B-L2).
// Cost: one extra API request per work page view that finds the work.
import { type NextRequest, NextResponse } from "next/server";
import { isMissingWork, WORK_FAILURE_HEADER, work } from "./lib/api.ts";

/** Matches no route (a folder starting with "_" is private in the app router). */
export const NOT_FOUND_PATH = "/_missing";

export async function proxy(request: NextRequest) {
  // A client cannot hand the page a failure of its own making.
  const headers = new Headers(request.headers);
  headers.delete(WORK_FAILURE_HEADER);
  let id: string;
  try {
    id = decodeURIComponent(request.nextUrl.pathname.slice("/works/".length));
  } catch {
    return NextResponse.next({ request: { headers } }); // a malformed escape: the page decides, as before
  }
  const found = await work(id);
  if (found.kind === "error") {
    if (isMissingWork(found)) return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    if (!found.movedTo) headers.set(WORK_FAILURE_HEADER, encodeURIComponent(JSON.stringify(found)));
  }
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: "/works/:id" };
