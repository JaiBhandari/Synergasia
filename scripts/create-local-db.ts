// Creates the database named in DATABASE_URL if it doesn't exist yet: npm run db:create
import { Client } from "pg";
import { isLocalDatabase } from "../server/isLocalDatabase.js";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!isLocalDatabase(connectionString)) {
    throw new Error("DATABASE_URL in .env must point to a Postgres server on localhost.");
  }
  if (process.env.PROD_DATABASE_URL) {
    throw new Error("Remove PROD_DATABASE_URL from your environment before setting up a local database.");
  }

  const url = new URL(connectionString!);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!name) {
    throw new Error("DATABASE_URL must end with a database name, e.g. .../synergasia");
  }

  // Connect to the built-in "postgres" database, since ours may not exist yet.
  url.pathname = "/postgres";
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (rowCount) {
      console.log(`Database "${name}" already exists.`);
    } else {
      await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
      console.log(`Created database "${name}".`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Could not create the local database:", err.message || err);
  process.exit(1);
});
