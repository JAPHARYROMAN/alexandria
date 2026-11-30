// Exits non-zero unless every named environment variable is set (used by npm run test:pg).
const missing = process.argv.slice(2).filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`required environment variable(s) not set: ${missing.join(", ")}`);
  console.error(
    "Start the test database (npm run db:test:up) and set DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres",
  );
  process.exit(2);
}
