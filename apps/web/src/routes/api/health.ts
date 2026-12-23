import { createFileRoute } from "@tanstack/react-router";
import { sql } from "drizzle-orm";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async ({ context }) => {
        await context.db.execute(sql`select 1`);
        return Response.json({ ok: true, service: "texfolia-web" });
      },
    },
  },
});
