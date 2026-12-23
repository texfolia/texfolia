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
export function serveWorkersAi(port: number) {
  const requests: ChatRequest[] = [];
  const server = Bun.serve({
    port,
    hostname: "localhost",
    idleTimeout: 60,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname.endsWith("/ai/models"))
        return Response.json({
          success: true,
          result: [model],
          result_info: { total_count: 1 },
        });
      if (!pathname.endsWith("/ai/v1/chat/completions"))
        return new Response("Not found", { status: 404 });
      const body: ChatRequest = await request.json();
      requests.push(body);
      const chunks = completion(body);
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const { done, value } = await chunks.next();
          if (done) controller.close();
          else controller.enqueue(value);
        },
        async cancel() {
          await chunks.return();
        },
      });
      return new Response(stream, {
        headers: { "Content-Type": "text/event-stream" },
      });
    },
  });
  return { requests, stop: () => server.stop(true) };
}

async function* completion({ messages }: ChatRequest) {
  const encoder = new TextEncoder();
  const chunk = (delta: object, finish: string | null = null) =>
    encoder.encode(
      `data: ${JSON.stringify({
        id: "fixture",
        object: "chat.completion.chunk",
        created: 0,
        model: model.model_id,
        choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`,
    );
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
      await Bun.sleep(400);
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
  yield encoder.encode(
    `data: ${JSON.stringify({
      id: "fixture",
      object: "chat.completion.chunk",
      created: 0,
      model: model.model_id,
      choices: [],
      usage: {
        ...usage,
        total_tokens: usage.prompt_tokens + usage.completion_tokens,
      },
    })}\n\ndata: [DONE]\n\n`,
  );
}
