import { createServer } from "node:http";
import { json } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

type ChatRequest = {
  messages: { role: string; content?: unknown }[];
};

const model = {
  model_id: "@cf/texfolia/fixture",
  name: "Fixture model",
  pinned: true,
  tags: ["Tool Calling"],
  context_length: 8000,
  max_output_tokens: 1000,
  request_formats: ["chat-completions"],
  model_providers: [
    {
      provider: "workers-ai",
      pricing: { input_tokens: 1, output_tokens: 2 },
    },
  ],
};

const usage = { prompt_tokens: 1000, completion_tokens: 500 };
/** Dollars per completion: $1 and $2 per million tokens plus the 20% markup. */
export const promptCharge = 0.0024;
export const slowChunks = 24;

/**
 * Serves the two Cloudflare API routes the agent calls. The Worker reaches it
 * through CLOUDFLARE_API_URL.
 */
export async function serveWorkersAi(port: number) {
  const requests: ChatRequest[] = [];
  const state = { requests, cancelled: 0 };
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (pathname.endsWith("/ai/models")) {
      response.setHeader("Content-Type", "application/json");
      response.end(
        JSON.stringify({
          success: true,
          result: [model],
          result_info: { total_count: 1 },
        }),
      );
      return;
    }
    if (!pathname.endsWith("/ai/v1/chat/completions")) {
      response.writeHead(404).end();
      return;
    }
    const body = (await json(request)) as ChatRequest;
    requests.push(body);
    response.setHeader("Content-Type", "text/event-stream");
    for await (const chunk of completion(body)) {
      if (response.destroyed) {
        state.cancelled++;
        return;
      }
      response.write(chunk);
    }
    response.end();
  });
  await new Promise<void>((resolve) =>
    server.listen(port, "localhost", resolve),
  );
  return Object.assign(state, {
    async [Symbol.asyncDispose]() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  });
}

async function* completion({ messages }: ChatRequest) {
  const chunk = (delta: object, finish: string | null = null) =>
    `data: ${JSON.stringify({
      id: "fixture",
      object: "chat.completion.chunk",
      created: 0,
      model: model.model_id,
      choices: [{ index: 0, delta, finish_reason: finish }],
    })}\n\n`;
  const call = (name: string, input: object) =>
    chunk({
      role: "assistant",
      tool_calls: [
        {
          index: 0,
          id: `call_${crypto.randomUUID()}`,
          type: "function",
          function: { name, arguments: JSON.stringify(input) },
        },
      ],
    });

  const asked = messages.findLastIndex(({ role }) => role === "user");
  const prompt = JSON.stringify(messages[asked]?.content);
  const results = messages.slice(asked).filter(({ role }) => role === "tool");
  let finish = "stop";
  if (prompt.includes("Git commit message")) {
    yield chunk({ content: "Revise the target sentence" });
  } else if (prompt.includes("slowly")) {
    for (let index = 1; index <= slowChunks; index++) {
      yield chunk({ content: `part ${index} ` });
      await sleep(400);
    }
  } else if (!results.length) {
    finish = "tool_calls";
    yield call("read_file", { path: "main.tex" });
  } else if (results.length === 1) {
    finish = "tool_calls";
    const { revision, text } = JSON.parse(String(results[0]?.content));
    yield call("replace_file", {
      path: "main.tex",
      revision,
      content: text.replace("Agent target.", "Agent revision."),
      summary: "Revise the target sentence",
    });
  } else {
    yield chunk({ content: "I handled the target sentence." });
  }
  yield chunk({}, finish);
  yield `data: ${JSON.stringify({
    id: "fixture",
    object: "chat.completion.chunk",
    created: 0,
    model: model.model_id,
    choices: [],
    usage: {
      ...usage,
      total_tokens: usage.prompt_tokens + usage.completion_tokens,
    },
  })}\n\ndata: [DONE]\n\n`;
}
