import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { createUpdateManager } from "../app/sw-update.js";

function emitter(props = {}) {
  const listeners = {};
  return {
    ...props,
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    emit(type, event) {
      (listeners[type] || []).forEach((fn) => fn(event));
    },
  };
}

const fakeWorker = (state = "installing") => emitter({ state, postMessage: vi.fn() });

function setup({ controller = {}, safe = true, waiting = null, installing = null } = {}) {
  const env = { safe };
  env.container = emitter({ controller });
  env.reg = emitter({ waiting, installing });
  env.reload = vi.fn();
  env.manager = createUpdateManager({ container: env.container, isSafe: () => env.safe, reload: env.reload });
  env.manager.track(env.reg);
  return env;
}

function install(env) {
  const worker = fakeWorker();
  env.reg.installing = worker;
  env.reg.emit("updatefound");
  worker.state = "installed";
  worker.emit("statechange");
  return worker;
}

describe("service worker update manager", () => {
  it("does not reload on the first install", () => {
    const env = setup({ controller: null });
    const worker = install(env);
    env.container.controller = worker;
    env.container.emit("controllerchange");
    env.manager.flush();

    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(env.reload).not.toHaveBeenCalled();

    // A later update in the same visit is a real one.
    env.container.emit("controllerchange");
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("applies a safe update at once and reloads only once", () => {
    const env = setup();
    const worker = install(env);
    env.manager.flush();
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });

    env.container.emit("controllerchange");
    env.container.emit("controllerchange");
    env.manager.flush();
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("holds an unsafe update until flush() finds it safe", () => {
    const env = setup({ safe: false });
    const worker = install(env);
    env.manager.flush();
    expect(worker.postMessage).not.toHaveBeenCalled();

    env.safe = true;
    env.manager.flush();
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
  });

  it("offers only the newest waiting worker", () => {
    const env = setup({ safe: false });
    const older = install(env);
    const newer = install(env);
    env.safe = true;
    env.manager.flush();

    expect(older.postMessage).not.toHaveBeenCalled();
    expect(newer.postMessage).toHaveBeenCalledTimes(1);
  });

  it("applies an update already waiting at load", () => {
    const waiting = fakeWorker("installed");
    setup({ waiting });
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });

  it("follows an install already in progress", () => {
    const installing = fakeWorker();
    setup({ installing });
    installing.state = "installed";
    installing.emit("statechange");
    expect(installing.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });

  it("defers the reload when another tab activates the update mid-turn", () => {
    const env = setup({ safe: false });
    env.container.emit("controllerchange");
    expect(env.reload).not.toHaveBeenCalled();

    env.safe = true;
    env.manager.flush();
    env.manager.flush();
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("tolerates missing objects", () => {
    const manager = createUpdateManager();
    expect(() => {
      manager.track(null);
      manager.flush();
    }).not.toThrow();
  });
});

describe("sw.js", () => {
  it("skips waiting only when the page asks for it", async () => {
    const self = emitter({ skipWaiting: vi.fn() });
    const caches = { open: () => Promise.resolve({ add: () => Promise.resolve() }) };
    runInNewContext(readFileSync(new URL("../sw.js", import.meta.url), "utf8"), { self, caches });
    let installed;
    self.emit("install", { waitUntil: (promise) => (installed = promise) });
    await installed;

    expect(self.skipWaiting).not.toHaveBeenCalled();
    self.emit("message", { data: { type: "SKIP_WAITING" } });
    expect(self.skipWaiting).toHaveBeenCalledTimes(1);
  });
});
