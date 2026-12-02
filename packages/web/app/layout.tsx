import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Alexandria", template: "%s · Alexandria" },
  description: "Search a rights-aware catalogue of works, editions and their sources.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="site-header">
          <a className="wordmark" href="/">
            ALEXANDRIA
          </a>
          <p>A catalogue of works, their editions and where they come from.</p>
        </header>
        <main id="main">{children}</main>
        <footer className="site-footer">
          <p>
            Records describe works; this library does not yet hold their content. Bibliographic data comes
            from Open Library, credited on each record. Development build: design draft, not a public service.
          </p>
        </footer>
      </body>
    </html>
  );
}
