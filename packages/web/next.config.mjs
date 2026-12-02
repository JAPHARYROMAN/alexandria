// M03-T05 web app configuration. Pinned: next 16.4.6, react 19.3.1 (ADR-008).
// Type checking is done by `tsc -p packages/web/tsconfig.json` in `npm run typecheck`, not by the
// build, so the build does not depend on the TypeScript compiler's JavaScript API.
/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,
  poweredByHeader: false,
  typescript: { ignoreBuildErrors: true },
};

export default config;
