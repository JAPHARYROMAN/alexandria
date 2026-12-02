// D-11 (founder decision, M03-T06): a missing work is answered before React renders the work page.
// Next.js 16.4.6 sends notFound() as an empty HTML shell whose not-found text is drawn by the browser,
// so without JavaScript the page was blank. Here the API is asked first; when it says the work does
// not exist (404 without moved_to), the request is rewritten to an address that matches no route,
// which Next.js answers with the not-found page rendered in full on the server, with HTTP 404.
// Every other answer (the work, a merged work, an API failure) goes on to the page, which renders it
// as before; the page's own notFound() stays as the fallback if a work disappears in between.
// Cost: one extra API request per work page view.
import { type NextRequest, NextResponse } from "next/server";
import { work } from "./lib/api.ts";

/** Matches no route (a folder starting with "_" is private in the app router). */
export const NOT_FOUND_PATH = "/_missing";

export async function proxy(request: NextRequest) {
  let id: string;
  try {
    id = decodeURIComponent(request.nextUrl.pathname.slice("/works/".length));
  } catch {
    return NextResponse.next(); // a malformed escape: the page decides, as before
  }
  const found = await work(id);
  if (found.kind === "error" && found.status === 404 && !found.movedTo)
    return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
  return NextResponse.next();
}

export const config = { matcher: "/works/:id" };
