// Shared pieces of the staff pages (M04-T06): who is signed in, the outcome of the last form, and
// the states a page shows when the API cannot answer.
import { redirect } from "next/navigation";
import { cache } from "react";
import type { ApiFailure } from "../../lib/api.ts";
import {
  failureText,
  NOTICES,
  pageToken,
  type StaffMe,
  shapes,
  staffApi,
  TOKEN_PATTERN,
} from "../../lib/staff.ts";

export type PageParams = Record<string, string | string[] | undefined>;
export const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Who the staff cookie stands for: one API request per page view, shared by the layout and the page. */
export const currentStaff = cache(
  async (): Promise<
    { kind: "signed_out"; reason: string | null } | { kind: "ok"; me: StaffMe; token: string } | ApiFailure
  > => {
    const token = await pageToken();
    if (!token) return { kind: "signed_out", reason: null };
    if (!TOKEN_PATTERN.test(token))
      return { kind: "signed_out", reason: "The saved sign-in is not a staff token." };
    const r = await staffApi(token, "GET", "/api/v1/staff/me", shapes.me);
    if (r.kind === "ok") return { kind: "ok", me: r.body, token };
    if (r.status === 401)
      return { kind: "signed_out", reason: `Your sign-in is no longer accepted: ${r.message}.` };
    return r;
  },
);

/** For a page that needs a signed-in member: their details, or a redirect to sign in, or the failure. */
export async function requireStaff(): Promise<{ kind: "ok"; me: StaffMe; token: string } | ApiFailure> {
  const s = await currentStaff();
  if (s.kind === "signed_out")
    redirect(s.reason ? `/staff/sign-in?${new URLSearchParams({ error: s.reason })}` : "/staff/sign-in");
  return s;
}

/** The outcome of the last form, from the redirect that followed it. */
export function Outcome({ params }: { params: PageParams }) {
  const notice = NOTICES[first(params.notice)];
  const error = first(params.error);
  if (error)
    return (
      <div className="notice notice-error" role="alert">
        <p>
          <strong>Not done:</strong> {error}
        </p>
      </div>
    );
  if (notice)
    return (
      <div className="notice" role="status">
        <p>{notice}</p>
      </div>
    );
  return null;
}

/** The API could not answer: nothing is shown as if it were known. */
export function StaffUnavailable({ failure, retryHref }: { failure: ApiFailure; retryHref: string }) {
  if (failure.code === "forbidden")
    return (
      <section className="notice notice-error" role="alert" aria-labelledby="staff-error-heading">
        <h2 id="staff-error-heading">Not allowed</h2>
        <p>
          This account has no staff role (reviewer or admin), so it cannot see or make contributions. Ask a
          library administrator if it should.
        </p>
      </section>
    );
  return (
    <section className="notice notice-error" role="alert" aria-labelledby="staff-error-heading">
      <h2 id="staff-error-heading">This could not be loaded</h2>
      <p>{failureText(failure)}</p>
      <p>Nothing has been changed.</p>
      <p>
        <a className="button button-secondary" href={retryHref}>
          Try again
        </a>
      </p>
    </section>
  );
}

const SIZE_UNITS = ["bytes", "KiB", "MiB"];
export function size(bytes: number): string {
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < SIZE_UNITS.length - 1) {
    n /= 1024;
    u++;
  }
  return u === 0 ? `${n} bytes` : `${n.toFixed(1)} ${SIZE_UNITS[u]}`;
}

export function when(iso: string | null): string {
  if (!iso) return "";
  return `${new Date(iso).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}
