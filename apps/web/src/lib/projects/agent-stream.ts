export async function* readAgentEvents<Event>(
  body: ReadableStream<Uint8Array>,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (
        buffer + decoder.decode(new Uint8Array(value), { stream: true })
      ).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data: ")) yield JSON.parse(line.slice(6)) as Event;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
