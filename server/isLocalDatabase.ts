// True when the connection string points at a Postgres server on this machine.
// Used to keep local-only setup (database creation, the developer test login)
// away from hosted databases.
export function isLocalDatabase(connectionString = process.env.PROD_DATABASE_URL || process.env.DATABASE_URL) {
  if (!connectionString) return false;
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(connectionString).hostname);
  } catch {
    return false;
  }
}
