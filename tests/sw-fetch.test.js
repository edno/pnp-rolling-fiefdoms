import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const sw = readFileSync(fileURLToPath(new URL("../sw.js", import.meta.url)), "utf8");
const ORIGIN = "https://example.test";

/** Evaluate sw.js against a fake self/caches/fetch and expose a fetch dispatcher. */
function loadWorker(...statuses) {
  const store = new Map();
  const listeners = {};
  const cache = { put: vi.fn(async (request, resp) => void store.set(request.url, resp)) };
  const fetch = vi.fn();
  // Each entry is a status, or [status, content-type].
  const responses = statuses.map((entry) => {
    const [status, type = null] = [].concat(entry);
    const headers = { get: () => type };
    return { status, headers, clone: vi.fn(() => ({ status, headers })) };
  });
  responses.forEach((resp) => fetch.mockResolvedValueOnce(resp));

  vm.runInNewContext(sw, {
    URL,
    fetch,
    caches: {
      match: async (request) => store.get(request.url),
      open: async () => cache,
    },
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type, handler) => (listeners[type] = handler),
    },
  });

  async function request() {
    const pending = [];
    let response;
    listeners.fetch({
      request: { method: "GET", mode: "no-cors", url: `${ORIGIN}/assets/img/swap.svg` },
      respondWith: (promise) => (response = promise),
      waitUntil: (promise) => pending.push(promise),
    });
    const resp = await response;
    await Promise.all(pending);
    return resp;
  }

  return { request, store, cache, fetch, responses };
}

describe("service worker asset caching", () => {
  it("caches and returns a 200 response", async () => {
    const { request, store, cache, responses } = loadWorker(200);

    expect(await request()).toBe(responses[0]);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(1);
  });

  it.each([404, 500])("returns a %i response without caching it", async (status) => {
    const { request, store, fetch, responses } = loadWorker(status, 200);

    expect(await request()).toBe(responses[0]);
    expect(responses[0].clone).not.toHaveBeenCalled();
    expect(store.size).toBe(0);

    expect(await request()).toBe(responses[1]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("returns a 200 HTML fallback without caching it", async () => {
    const { request, store, fetch, responses } = loadWorker([200, "Text/HTML; charset=utf-8"], 200);

    expect(await request()).toBe(responses[0]);
    expect(responses[0].clone).not.toHaveBeenCalled();
    expect(store.size).toBe(0);

    expect(await request()).toBe(responses[1]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not cache a 206 partial response", async () => {
    const { request, cache, responses } = loadWorker(206);

    expect(await request()).toBe(responses[0]);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("serves a cached entry without the network", async () => {
    const { request, store, fetch } = loadWorker();
    const cached = { status: 200 };
    store.set(`${ORIGIN}/assets/img/swap.svg`, cached);

    expect(await request()).toBe(cached);
    expect(fetch).not.toHaveBeenCalled();
  });
});
