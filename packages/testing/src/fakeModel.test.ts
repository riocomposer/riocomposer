import { afterEach, describe, expect, it } from "vitest";
import { type FakeModel, startFakeModel } from "./fakeModel";

let fake: FakeModel | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

const post = (body: unknown) =>
  fetch(`${fake?.baseUrl}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("startFakeModel", () => {
  it("streams the scripted text and tool calls as Anthropic events", async () => {
    fake = await startFakeModel([
      {
        text: "On it.",
        tools: [{ name: "riocomposer_run_command", input: { id: "rio.play" } }],
      },
    ]);
    const response = await post({
      model: "m",
      stream: true,
      messages: [{ role: "user", content: "Play it" }],
    });
    const events = (await response.text())
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));
    expect(events.map((e) => e.type)).toEqual([
      "message_start",
      "content_block_start",
      "content_block_delta",
      "content_block_stop",
      "content_block_start",
      "content_block_delta",
      "content_block_stop",
      "message_delta",
      "message_stop",
    ]);
    expect(events[5].delta.partial_json).toBe('{"id":"rio.play"}');
    expect(events[7].delta.stop_reason).toBe("tool_use");
    expect(fake.requests[0]?.last).toBe("Play it");
  });

  it("keeps the last user message's tool results and says when the script ran out", async () => {
    fake = await startFakeModel();
    const response = await post({
      model: "m",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "t",
              content: [{ type: "text", text: "Ran rio.play." }],
            },
          ],
        },
        { role: "system", content: [] },
      ],
    });
    const message = (await response.json()) as {
      content: { text: string }[];
    };
    expect(message.content[0]?.text).toContain("no more scripted replies");
    expect(fake.requests[0]?.last).toBe("Ran rio.play.");
  });
});
