import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isOnline, onNetworkReturn, subscribeNetwork } from "./network-status";

let page: EventTarget;

beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal("window", page);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const fire = (...types: string[]) => {
  for (const type of types) {
    page.dispatchEvent(new Event(type));
  }
};

describe("isOnline", () => {
  it.each([true, false])("reads what the browser says (%s)", onLine => {
    vi.stubGlobal("navigator", { onLine });

    expect(isOnline()).toBe(onLine);
  });
});

describe("subscribeNetwork", () => {
  it("hears both directions until it is unsubscribed", () => {
    const listener = vi.fn();
    const stop = subscribeNetwork(listener);

    fire("offline", "online");

    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    fire("offline", "online");

    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("onNetworkReturn", () => {
  it("hears the return only, until it is unsubscribed", () => {
    const listener = vi.fn();
    const stop = onNetworkReturn(listener);

    fire("offline");

    expect(listener).not.toHaveBeenCalled();

    fire("online");

    expect(listener).toHaveBeenCalledTimes(1);

    stop();
    fire("online");

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
