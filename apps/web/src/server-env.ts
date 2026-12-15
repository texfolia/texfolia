// Bun, auth:schema and Miniflare run without Vite. The app resolves this
// import to solid-env.server.ts and validates the environment at boot.
export const env = process.env as typeof import("virtual:solid-env/server").env;
