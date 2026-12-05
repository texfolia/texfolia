// Drops a database made by test-database.ts. It runs as its own process from
// an exit handler, where async work can't run. Usage:
//   bun test/drop-test-database.ts <server url> <texfolia_test_auto_* name>
import { createDb } from "@texfolia/db";
import { sql } from "drizzle-orm";

const [server, name] = process.argv.slice(2);
if (!server || !name?.match(/^texfolia_test_auto_[a-z0-9_]+$/)) {
  console.error("Usage: drop-test-database.ts <server url> <test database>");
  process.exit(2);
}
const admin = createDb(server);
try {
  // FORCE ends the test's own connections, which may still be open.
  await admin.execute(
    sql.raw(`drop database if exists "${name}" with (force)`),
  );
} finally {
  await admin.$client.end();
}
