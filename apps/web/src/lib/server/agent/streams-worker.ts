export { StreamObject } from "@durable-streams/server-cloudflare";
import { createStreamsHandler } from "@durable-streams/server-cloudflare";

export default {
  fetch: createStreamsHandler({ cors: false }),
};
