import { isLocalDatabase } from "./isLocalDatabase";

// Password for a setup script. The published default is only allowed on a local database;
// anywhere else the caller must supply a strong one through the environment.
export function setupPassword(variable: string, localDefault: string): string {
  const supplied = process.env[variable];
  if (supplied) {
    if (supplied.length < 12) throw new Error(`${variable} must be at least 12 characters`);
    return supplied;
  }
  if (!isLocalDatabase()) {
    throw new Error(`This database is not local. Set ${variable} to a strong password and run the script again.`);
  }
  return localDefault;
}
