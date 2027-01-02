import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FIVE_MINUTES = 5 * 60_000;

let page: EventTarget & { visibilityState: DocumentVisibilityState };
let network: { onLine: boolean };
let phone: EventTarget;
let server: ReturnType<typeof vi.fn>;
let app: typeof import("./app-version");

const answer = (version: unknown) => Response.json({ version });

/** Lets the request in flight, if any, be read to its end. */
const settle = () => vi.advanceTimersByTimeAsync(0);

const comeBack = () => page.dispatchEvent(new Event("visibilitychange"));

const reconnect = () => phone.dispatchEvent(new Event("online"));

beforeEach(async () => {
  page = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  phone = new EventTarget();
  network = { onLine: true };
  server = vi.fn(async () => answer("new"));
  vi.useFakeTimers();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", phone);
  vi.stubGlobal("navigator", network);
  vi.stubGlobal("fetch", server);
  vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "old");
  // The store is one per page: a fresh one per test.
  vi.resetModules();
  app = await import("./app-version");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("when the page asks which version is served", () => {
  it.each([
    ["on the return to the foreground", async () => void comeBack()],
    ["on the return of the network", async () => void reconnect()],
    [
      "every five minutes",
      async () => void (await vi.advanceTimersByTimeAsync(FIVE_MINUTES)),
    ],
  ])("asks %s", async (_when, happen) => {
    app.subscribeAppVersion(() => {});

    await happen();
    await settle();

    expect(server).toHaveBeenCalledExactlyOnceWith("/api/version", {
      cache: "no-store",
    });
  });

  it("asks nothing before one of those", async () => {
    app.subscribeAppVersion(() => {});

    await vi.advanceTimersByTimeAsync(FIVE_MINUTES - 1);

    expect(server).not.toHaveBeenCalled();
  });

  it.each([
    ["hidden", () => (page.visibilityState = "hidden")],
    ["offline", () => (network.onLine = false)],
    ["without a known commit", () => vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "")],
  ])("never asks while %s", async (_state, arrange) => {
    arrange();
    app.subscribeAppVersion(() => {});

    comeBack();
    reconnect();
    await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

    expect(server).not.toHaveBeenCalled();
  });

  it("asks once when two reasons come together", async () => {
    server.mockImplementation(async () => answer("old"));
    app.subscribeAppVersion(() => {});

    reconnect();
    comeBack();
    await settle();

    expect(server).toHaveBeenCalledTimes(1);

    // Answered: the next reason asks again.
    comeBack();
    await settle();

    expect(server).toHaveBeenCalledTimes(2);
  });
});

describe("isOutdated", () => {
  it("is false until the server says otherwise", () => {
    expect(app.isOutdated()).toBe(false);
  });

  it("turns true on another version, says so once and stops asking", async () => {
    const listener = vi.fn();
    app.subscribeAppVersion(listener);

    comeBack();
    await settle();

    expect(app.isOutdated()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    comeBack();
    reconnect();
    await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

    expect(server).toHaveBeenCalledTimes(1);
  });

  it("asks nothing more for a later subscriber", async () => {
    app.subscribeAppVersion(() => {})();
    const stop = app.subscribeAppVersion(() => {});

    comeBack();
    await settle();
    stop();
    app.subscribeAppVersion(() => {});
    await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

    expect(server).toHaveBeenCalledTimes(1);
    expect(app.isOutdated()).toBe(true);
  });

  it.each([
    ["the same version", async () => answer("old")],
    ["no version", async () => answer(null)],
    ["an empty version", async () => answer("")],
    ["a version that is not a text", async () => answer(12)],
    ["a body without one", async () => Response.json({})],
    ["a body that is not an object", async () => Response.json(null)],
    ["an HTML page", async () => new Response("<!DOCTYPE html>")],
    [
      "an error status",
      async () => Response.json({ version: "new" }, { status: 500 }),
    ],
    [
      "a redirect to the login page",
      async () => ({
        ok: true,
        redirected: true,
        json: async () => ({ version: "new" }),
      }),
    ],
    [
      "no answer at all",
      async () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("stays false on %s", async (_case, respond) => {
    server.mockImplementation(respond);
    const listener = vi.fn();
    app.subscribeAppVersion(listener);

    comeBack();
    await settle();

    expect(app.isOutdated()).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    // Nothing is given up on: the next reason asks again.
    comeBack();
    await settle();

    expect(server).toHaveBeenCalledTimes(2);
  });
});

describe("subscribeAppVersion", () => {
  it("watches only while somebody is subscribed", async () => {
    const first = app.subscribeAppVersion(() => {});
    const second = app.subscribeAppVersion(() => {});

    expect(vi.getTimerCount()).toBe(1);

    first();

    expect(vi.getTimerCount()).toBe(1);

    second();
    comeBack();
    reconnect();
    await settle();

    expect(vi.getTimerCount()).toBe(0);
    expect(server).not.toHaveBeenCalled();
  });
});
