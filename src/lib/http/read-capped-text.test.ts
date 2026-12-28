import { describe, expect, it } from "vitest";

import { readCappedText } from "./read-capped-text";

/** A stream handing out `chunks` one by one, noting whether it was cancelled. */
function streamOf(chunks: string[]) {
  const encoder = new TextEncoder();
  const state = { cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.shift();

      if (next === undefined) {
        controller.close();
      } else {
        controller.enqueue(encoder.encode(next));
      }
    },
    cancel() {
      state.cancelled = true;
    },
  });

  return { stream, state };
}

describe("readCappedText", () => {
  it("reads a body within the cap, across chunks", async () => {
    // « é » split over two chunks: decoded as a stream, not chunk by chunk.
    const bytes = new TextEncoder().encode("café");
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 4));
        controller.enqueue(bytes.slice(4));
        controller.close();
      },
    });

    expect(await readCappedText(stream, 5)).toBe("café");
  });

  it("gives up past the cap and cancels the stream", async () => {
    const { stream, state } = streamOf(["abc", "def", "ghi"]);

    expect(await readCappedText(stream, 5)).toBeNull();
    expect(state.cancelled).toBe(true);
  });

  it("reads no body as empty text", async () => {
    expect(await readCappedText(null, 5)).toBe("");
  });
});
