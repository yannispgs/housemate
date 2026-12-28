/**
 * A request body read as text, or `null` once it grows past `maxBytes` — the
 * stream is then cancelled, so an oversized body is never held in memory
 * whole. `Content-Length` alone is no guarantee: a chunked body has none. An
 * absent body reads as empty text.
 */
export async function readCappedText(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string | null> {
  if (body === null) {
    return "";
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    size += value.byteLength;

    if (size > maxBytes) {
      await reader.cancel();

      return null;
    }

    text += decoder.decode(value, { stream: true });
  }

  return text + decoder.decode();
}
