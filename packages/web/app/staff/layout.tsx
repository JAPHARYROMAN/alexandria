// Staff area (M04-T06): sign-in by a token issued from the command line, contributions, rights review.
// Kept out of search engines; every page is rendered per request.
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { currentStaff } from "./staff-ui.tsx";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Staff", template: "%s · Staff · Alexandria" },
  robots: { index: false, follow: false },
};

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const s = await currentStaff();
  return (
    <>
      {s.kind === "ok" ? (
        <nav className="staff-nav" aria-label="Staff">
          <ul className="plain staff-links">
            <li>
              <a href="/staff">Contributions</a>
            </li>
            <li>
              <a href="/staff/contribute">Contribute</a>
            </li>
          </ul>
          <form className="staff-who" method="post" action="/staff/sign-out">
            <span>
              Signed in as <strong>{s.me.principal.name}</strong> ({s.me.principal.roles.join(", ")})
            </span>
            <button type="submit" className="button-secondary">
              Sign out
            </button>
          </form>
        </nav>
      ) : null}
      {children}
    </>
  );
}
