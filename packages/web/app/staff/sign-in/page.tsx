// Staff sign-in (M04-T06): paste the token issued from the command line (identity/staff-cli.ts).
// There is no sign-up, password or e-mail (founder decision). The token is sent once, by this form,
// to the sign-in handler, which keeps it in an HttpOnly cookie; it is never shown again.
import type { Metadata } from "next";
import { NOTICES } from "../../../lib/staff.ts";
import { currentStaff, first, type PageParams } from "../staff-ui.tsx";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: { searchParams: Promise<PageParams> }) {
  const params = await searchParams;
  const s = await currentStaff();
  const error = first(params.error) || (s.kind === "signed_out" ? s.reason : null);
  const notice = NOTICES[first(params.notice)];
  return (
    <>
      <h1>Staff sign-in</h1>
      {error ? (
        <div className="notice notice-error" role="alert">
          <p>
            <strong>Not signed in:</strong> {error}
          </p>
        </div>
      ) : notice ? (
        <div className="notice" role="status">
          <p>{notice}</p>
        </div>
      ) : null}
      {s.kind === "ok" ? (
        <p>
          You are signed in as <strong>{s.me.principal.name}</strong>.{" "}
          <a href="/staff">Go to contributions</a>.
        </p>
      ) : null}
      <form className="staff-form" method="post" action="/staff/session">
        <label htmlFor="token">Staff token</label>
        <textarea
          id="token"
          name="token"
          required
          rows={3}
          maxLength={4096}
          autoComplete="off"
          spellCheck={false}
          aria-describedby="token-hint"
        />
        <p id="token-hint" className="hint">
          A library administrator issues tokens from the command line. Keep yours private: anyone holding it
          can act as you until it expires or is revoked.
        </p>
        <p>
          <button type="submit">Sign in</button>
        </p>
      </form>
    </>
  );
}
