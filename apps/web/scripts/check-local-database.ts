// `db:push` drops data to match the schema, so it only runs on a local database.
const { hostname, searchParams } = new URL(process.env.DATABASE_URL ?? "");
const hosts = [
  hostname,
  ...searchParams.getAll("host"),
  ...searchParams.getAll("hostaddr"),
];
if (hosts.some((host) => !["localhost", "127.0.0.1", "[::1]"].includes(host)))
  throw new Error("DATABASE_URL must be a loopback URL for local development.");
